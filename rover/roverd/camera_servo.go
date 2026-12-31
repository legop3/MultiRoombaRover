package roverd

import (
	"fmt"
	"math"
	"sync"
	"time"
)

// The tilt speed comes from CameraServoConfig.MaxDegreesPerSecond; the first
// value here is only its fallback.
const (
	defaultServoDegPerSec = 60.0
	servoStepInterval     = 20 * time.Millisecond
	servoAngleEpsilon     = 0.01
)

// cameraServo moves the camera at a limited speed, whichever hardware holds the
// servo. That hardware is only a function that puts the servo at a position.
type cameraServo struct {
	cfg     CameraServoConfig
	backend string
	// setPosition moves the servo to 0..1 of its pulse range, inversion included.
	setPosition func(position float64) error
	release     func() // closes hardware this servo owns; may be nil

	mu           sync.Mutex
	currentAngle float64
	desiredAngle float64
	lastMove     time.Time
	moving       bool
	stopCh       chan struct{}
	closed       bool
}

// startCameraServo takes over an initialized servo and sends it home.
func startCameraServo(cfg CameraServoConfig, backend string, setPosition func(float64) error, release func()) (*cameraServo, error) {
	servo := &cameraServo{cfg: cfg, backend: backend, setPosition: setPosition, release: release, stopCh: make(chan struct{})}
	if err := servo.SetAngle(cfg.HomeAngle); err != nil {
		return nil, err
	}
	return servo, nil
}

func (s *cameraServo) Configuration() CameraServoConfig { return s.cfg }

func (s *cameraServo) BackendDescription() string { return s.backend }

func (s *cameraServo) Close() {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.closed {
		return
	}
	// A failure is ignored because the hardware may already be gone.
	_ = s.writeAngleLocked(s.cfg.HomeAngle)
	if s.release != nil {
		s.release()
	}
	close(s.stopCh)
	s.closed = true
}

func (s *cameraServo) SetAngle(angle float64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.setAngleLocked(angle)
}

func (s *cameraServo) Nudge(delta float64) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if delta == 0 {
		delta = s.cfg.NudgeDegrees
	}
	return s.setAngleLocked(s.currentAngle + delta)
}

func (s *cameraServo) setAngleLocked(angle float64) error {
	if s.closed {
		return fmt.Errorf("camera servo controller closed")
	}
	s.desiredAngle = clamp(angle, s.cfg.MinAngle, s.cfg.MaxAngle)
	if err := s.stepLocked(); err != nil {
		return err
	}
	if !s.arrivedLocked() {
		s.startMoveLoopLocked()
	}
	return nil
}

func (s *cameraServo) arrivedLocked() bool {
	return math.Abs(s.currentAngle-s.desiredAngle) <= servoAngleEpsilon
}

// stepLocked moves as far toward the desired angle as the speed limit allows now.
func (s *cameraServo) stepLocked() error {
	limited := s.rateLimitAngleLocked(s.desiredAngle)
	if err := s.writeAngleLocked(limited); err != nil {
		return err
	}
	s.currentAngle = limited
	return nil
}

func (s *cameraServo) startMoveLoopLocked() {
	if s.moving {
		return
	}
	s.moving = true
	go func() {
		ticker := time.NewTicker(servoStepInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ticker.C:
				s.mu.Lock()
				// A failed write makes further automatic steps pointless. The
				// next user command returns the hardware error normally.
				if s.closed || s.arrivedLocked() || s.stepLocked() != nil {
					s.moving = false
					s.mu.Unlock()
					return
				}
				s.mu.Unlock()
			case <-s.stopCh:
				return
			}
		}
	}()
}

func (s *cameraServo) rateLimitAngleLocked(target float64) float64 {
	now := time.Now()
	if s.lastMove.IsZero() {
		s.lastMove = now
	}
	// After a pause only one step's worth of movement is allowed, not a jump.
	elapsed := min(now.Sub(s.lastMove), servoStepInterval).Seconds()
	s.lastMove = now
	maxDelta := s.cfg.MaxDegreesPerSecond * elapsed
	return s.currentAngle + clamp(target-s.currentAngle, -maxDelta, maxDelta)
}

func (s *cameraServo) writeAngleLocked(angle float64) error {
	position := clamp((angle-s.cfg.MinAngle)/(s.cfg.MaxAngle-s.cfg.MinAngle), 0, 1)
	if s.cfg.Invert {
		position = 1 - position
	}
	return s.setPosition(position)
}
