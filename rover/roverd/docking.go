package roverd

import (
	"fmt"
	"math"
	"time"
)

type undockOperation struct {
	speed           int
	id              string
	next, reversing time.Time
	stage           int
}

// Docking state is separate from the roverState snapshot sent to the server.
// All controller entry points run under commandMu, alongside drive commands.
type dockingController struct {
	error              *dockingError
	sample             SensorSample
	seen               bool
	contactDockPending bool
	assist             bool
	moving             bool
	operation          *undockOperation
	smart              *smartDock
	knockedOff         bool // left the dock without being asked to
}

func (c *WSClient) observeDocking(sample SensorSample) {
	d := &c.docking
	if d.smart != nil {
		// Dropping one is harmless: encoders count on and the rest is repeated.
		select {
		case d.smart.samples <- sample:
		default:
		}
	}
	previous, hadSample := d.sample, d.seen
	elapsed := sample.Timestamp - previous.Timestamp
	// The old controller received the 50 ms network sensor stream. Preserve
	// that cadence locally instead of running successive actions on every
	// serial packet (or draining queued packets as though time had passed).
	if hadSample && elapsed < sensorThrottleMinimum.Milliseconds() {
		return
	}
	d.sample, d.seen = sample, true
	docked := sample.ChargeSources&sourceHomeBase != 0
	// Movement is measured between telemetry samples, not inferred from commands.
	d.moving = hadSample && elapsed > 0 && elapsed <= 1500 && !dockingWheelsStopped(previous, sample)
	if d.operation != nil {
		c.checkDockingDeadline()
		if d.operation != nil {
			c.advanceUndock()
		}
		return
	}
	if !docked {
		d.contactDockPending = false
		if hadSample && previous.ChargeSources&sourceHomeBase != 0 {
			d.knockedOff = true
			if d.assist {
				c.dockBeep(1, 6, 72)
			}
		}
		if sample.Mode != oiModePassive {
			d.knockedOff = false
		} else if d.knockedOff && d.moving && d.smart == nil {
			// Bumped off its dock, the Roomba already tries to get back by itself.
			d.knockedOff = false
			c.log.Printf("dock: knocked off the dock")
			c.startSmartDock()
		}
		return
	}
	d.knockedOff = false
	// Stop on each new contact before requesting charging.
	if !hadSample || previous.ChargeSources&sourceHomeBase == 0 {
		if err := c.stopAtDock(); err != nil {
			c.log.Printf("dock contact stop: %v", err)
			return
		}
		d.contactDockPending = true
	} else if d.contactDockPending && !isCharging(sample.ChargingState) && dockingWheelsStopped(previous, sample) {
		if err := c.adapter.SeekDock(); err != nil {
			c.log.Printf("dock charging request: %v", err)
		} else {
			d.contactDockPending = false
		}
	}
	if isCharging(sample.ChargingState) {
		d.contactDockPending = false
		c.setDockAssist(false, true)
	}
}

func dockingWheelsStopped(previous, sample SensorSample) bool {
	elapsed := sample.Timestamp - previous.Timestamp
	if elapsed <= 0 || elapsed > 1500 {
		return false
	}
	// Match the server's rounded encoder-derived mm/s, including 16-bit wrap.
	// A requested speed of zero is not evidence that either wheel has stopped.
	mmPerCount := math.Pi * 72 / 508.8
	left := float64(int16(sample.LeftEncoder-previous.LeftEncoder)) * mmPerCount * 1000 / float64(elapsed)
	right := float64(int16(sample.RightEncoder-previous.RightEncoder)) * mmPerCount * 1000 / float64(elapsed)
	return math.Floor(left+0.5) == 0 && math.Floor(right+0.5) == 0
}

func (c *WSClient) checkDockingDeadline() {
	op := c.docking.operation
	if op == nil {
		return
	}
	if !op.reversing.IsZero() && time.Since(op.reversing) >= 3*time.Second {
		c.finishUndock("error", "Undocking timed out after 3 seconds of reversing")
	}
}

func (c *WSClient) dockingCommand(msg *inboundMessage) error {
	defer func() { c.publishHardwareState(time.Since(c.runtime.seen) <= 1500*time.Millisecond) }()
	if c.docking.operation != nil {
		return nil
	}
	c.docking.error = nil
	// The server repeats this request while a rover is seeking; that must not
	// start docking over.
	if msg.Type == "autoDock" && c.docking.smart != nil {
		return nil
	}
	c.stopSmartDock()
	if msg.Type == "cancelDocking" {
		if err := c.adapter.DriveDirect(0, 0); err != nil {
			return err
		}
		c.setDockAssist(false)
		return nil
	}
	// An explicit dock request must reach the hardware even with stale telemetry.
	if msg.Type == "autoDock" {
		c.setDockAssist(false)
		if c.runtime.sample.ChargeSources&sourceHomeBase == 0 {
			c.startSmartDock()
		}
		return c.adapter.SeekDock()
	}
	if time.Since(c.runtime.seen) > 1500*time.Millisecond {
		return fmt.Errorf("waiting for Roomba telemetry")
	}
	switch msg.Type {
	case "dockAssist":
		// Assistance cannot improve an already-established dock contact.
		if c.runtime.sample.ChargeSources&sourceHomeBase != 0 || c.docking.assist {
			return nil
		}
		c.docking.contactDockPending = false
		if err := c.adapter.DriveDirect(0, 0); err != nil {
			return err
		}
		c.setDockAssist(true)
	case "undock":
		if err := c.adapter.DriveDirect(0, 0); err != nil {
			return err
		}
		c.setDockAssist(false)
		c.dockCamera(0)
		if err := c.setOIMode(128); err != nil {
			return err
		}
		speed := c.cfg.MaxWheelMMs
		if msg.Speed != nil {
			speed = clamp(*msg.Speed, 1, c.cfg.MaxWheelMMs)
		}
		c.log.Printf("undock starting: speed=%d mode=%d sources=%d", speed, c.runtime.sample.Mode, c.runtime.sample.ChargeSources)
		c.docking.contactDockPending = false
		c.docking.operation = &undockOperation{speed: speed, id: msg.ID, next: time.Now().Add(100 * time.Millisecond)}
	}
	return nil
}

func (c *WSClient) advanceUndock() {
	op := c.docking.operation
	if time.Now().Before(op.next) {
		return
	}
	var err error
	switch op.stage {
	case 0:
		err = c.adapter.SeekDock()
		op.stage = 1
		op.next = time.Now().Add(100 * time.Millisecond)
	case 1:
		err = c.setOIMode(132)
		op.stage = 2
		op.next = time.Now().Add(300 * time.Millisecond)
	default:
		if time.Since(c.runtime.seen) <= 1500*time.Millisecond && c.runtime.sample.ChargeSources&sourceHomeBase == 0 {
			c.finishUndock("ok", "")
			return
		}
		if op.reversing.IsZero() {
			op.reversing = time.Now()
			err = c.adapter.DriveDirect(-op.speed, -op.speed)
		}
	}
	if err != nil {
		c.finishUndock("error", err.Error())
	}
}

func (c *WSClient) finishUndock(status, message string) {
	op := c.docking.operation
	if op == nil {
		return
	}
	c.log.Printf("undock %s: %s (stage=%d mode=%d sources=%d)", status, message, op.stage, c.runtime.sample.Mode, c.runtime.sample.ChargeSources)
	c.docking.operation = nil
	if err := c.adapter.DriveDirect(0, 0); err != nil {
		status = "error"
		message = err.Error()
	}
	if status != "ok" {
		c.docking.error = &dockingError{Code: status, Message: message}
	}
	c.publishHardwareState(time.Since(c.runtime.seen) <= 1500*time.Millisecond)
	select {
	case c.results <- ackMessage{Type: "commandResult", ID: op.id, Status: status, Error: message}:
	default:
	}
}

// The old raw mode-command path also restarted streaming. Local docking must
// preserve that side effect: its next step depends on fresh hardware samples.
func (c *WSClient) setOIMode(mode byte) error {
	if err := c.adapter.SendRaw([]byte{mode}); err != nil {
		return err
	}
	return c.ensureSensorStream()
}

func (c *WSClient) setDockAssist(enabled bool, quiet ...bool) {
	if c.docking.assist == enabled {
		return
	}
	c.docking.assist = enabled
	angle := 0.0
	if enabled && c.servo != nil {
		angle = c.servo.Configuration().MinAngle
	}
	c.dockCamera(angle)
	if len(quiet) == 0 || !quiet[0] {
		if enabled {
			c.dockBeep(0, 10, 76, 83)
		} else {
			c.dockBeep(0, 10, 83, 76)
		}
	}
}

func (c *WSClient) dockCamera(angle float64) {
	if c.servo != nil {
		if err := c.servo.SetAngle(angle); err != nil {
			c.log.Printf("dock assist camera: %v", err)
		}
	}
}

func (c *WSClient) limitAssistDrive(left, right int) (int, int) {
	if !c.docking.assist {
		return left, right
	}
	maximum := math.Max(math.Abs(float64(left)), math.Abs(float64(right)))
	if maximum <= 60 {
		return left, right
	}
	return int(math.Floor(float64(left)*60/maximum + 0.5)), int(math.Floor(float64(right)*60/maximum + 0.5))
}

func (c *WSClient) dockBeep(slot, duration int, notes ...int) {
	song := make([]songNote, len(notes))
	for i, note := range notes {
		song[i] = songNote{Note: note, Duration: duration}
	}
	if err := c.adapter.PlaySong(slot, song); err != nil {
		c.log.Printf("dock beep: %v", err)
	}
}

func (c *WSClient) stopAtDock() error {
	if err := c.adapter.DriveDirect(0, 0); err != nil {
		return err
	}
	if err := c.adapter.MotorPWM(0, 0, 0); err != nil {
		return err
	}
	c.lastAux = motorPWMPayload{}
	c.autoSideOn = false
	if c.docking.assist || c.docking.smart != nil {
		c.dockBeep(1, 6, 84)
	}
	return nil
}

// The UI displays this snapshot without reconstructing physical locks or phases.
type dockingError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}
type dockingStatus struct {
	Phase          string        `json:"phase"`
	MovementLocked bool          `json:"movementLocked"`
	CameraLocked   bool          `json:"cameraLocked"`
	Error          *dockingError `json:"error"`
}

func (c *WSClient) dockingSnapshot(valid bool) dockingStatus {
	d := &c.docking
	s := c.runtime.sample
	phase := "idle"
	switch {
	case d.operation != nil:
		phase = "undocking"
	case !valid:
		phase = "unknown"
	case s.ChargeSources&sourceHomeBase != 0:
		phase = "docked"
		if isCharging(s.ChargingState) {
			phase = "charging"
		}
	case d.assist:
		phase = "assisting"
	case c.observedSeeking():
		phase = "seeking"
	}
	return dockingStatus{Phase: phase, MovementLocked: !valid || d.operation != nil || d.smart != nil || (s.ChargeSources&sourceHomeBase != 0 || (s.Mode != oiModeSafe && s.Mode != oiModeFull)), CameraLocked: d.assist, Error: d.error}
}

func (c *WSClient) observedSeeking() bool {
	s := c.runtime.sample
	return s.ChargeSources&sourceHomeBase == 0 && (c.docking.smart != nil || (s.Mode == oiModePassive && c.docking.moving))
}
