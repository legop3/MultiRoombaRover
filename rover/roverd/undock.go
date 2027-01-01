package roverd

import (
	"time"
)

type undockOperation struct {
	speed           int
	next, reversing time.Time
	stage           int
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
		err = c.setOIMode(oiFull)
		op.stage = 2
		op.next = time.Now().Add(300 * time.Millisecond)
	default:
		if c.telemetryFresh() && !c.runtime.sample.docked() {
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
	c.publishHardwareState(c.telemetryFresh())
}
