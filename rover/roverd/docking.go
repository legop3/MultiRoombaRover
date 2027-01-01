package roverd

import (
	"fmt"
	"math"
	"time"
)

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
	docked := sample.docked()
	// Movement is measured between telemetry samples, not inferred from commands.
	d.moving = hadSample && elapsed > 0 && elapsed <= telemetryTimeout.Milliseconds() && !dockingWheelsStopped(previous, sample)
	if d.operation != nil {
		c.checkDockingDeadline()
		if d.operation != nil {
			c.advanceUndock()
		}
		return
	}
	if !docked {
		d.contactDockPending = false
		if hadSample && previous.docked() {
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
	if !hadSample || !previous.docked() {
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
	if elapsed <= 0 || elapsed > telemetryTimeout.Milliseconds() {
		return false
	}
	// Match the server's rounded encoder-derived mm/s, including 16-bit wrap.
	// A requested speed of zero is not evidence that either wheel has stopped.
	left := float64(int16(sample.LeftEncoder-previous.LeftEncoder)) * wheelMMPerCount * 1000 / float64(elapsed)
	right := float64(int16(sample.RightEncoder-previous.RightEncoder)) * wheelMMPerCount * 1000 / float64(elapsed)
	return math.Floor(left+0.5) == 0 && math.Floor(right+0.5) == 0
}

func (c *WSClient) dockingCommand(msg *inboundMessage) error {
	defer func() { c.publishHardwareState(c.telemetryFresh()) }()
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
		if !c.runtime.sample.docked() {
			c.startSmartDock()
		}
		return c.adapter.SeekDock()
	}
	if !c.telemetryFresh() {
		return fmt.Errorf("waiting for Roomba telemetry")
	}
	switch msg.Type {
	case "dockAssist":
		// Assistance cannot improve an already-established dock contact.
		if c.runtime.sample.docked() || c.docking.assist {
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
		if err := c.setOIMode(oiStart); err != nil {
			return err
		}
		speed := c.cfg.MaxWheelMMs
		if msg.Speed != nil {
			speed = clamp(*msg.Speed, 1, c.cfg.MaxWheelMMs)
		}
		c.log.Printf("undock starting: speed=%d mode=%d sources=%d", speed, c.runtime.sample.Mode, c.runtime.sample.ChargeSources)
		c.docking.contactDockPending = false
		c.docking.operation = &undockOperation{speed: speed, next: time.Now().Add(100 * time.Millisecond)}
	}
	return nil
}

// The old raw mode-command path also restarted streaming. Local docking must
// preserve that side effect: its next step depends on fresh hardware samples.
func (c *WSClient) setOIMode(mode byte) error {
	if err := c.adapter.SendRaw([]byte{mode}); err != nil {
		return err
	}
	return c.adapter.StartSensorStream()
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
	case s.docked():
		phase = "docked"
		if isCharging(s.ChargingState) {
			phase = "charging"
		}
	case d.assist:
		phase = "assisting"
	case c.observedSeeking():
		phase = "seeking"
	}
	return dockingStatus{Phase: phase, MovementLocked: !valid || d.operation != nil || d.smart != nil || (s.docked() || (s.Mode != oiModeSafe && s.Mode != oiModeFull)), CameraLocked: d.assist, Error: d.error}
}

func (c *WSClient) observedSeeking() bool {
	s := c.runtime.sample
	return !s.docked() && (c.docking.smart != nil || (s.Mode == oiModePassive && c.docking.moving))
}
