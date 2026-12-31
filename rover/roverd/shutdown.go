package roverd

import (
	"fmt"
)

// PrepareShutdown blocks new control commands before stopping the hardware.
func (c *WSClient) PrepareShutdown() error {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	if c.docking.operation != nil {
		return fmt.Errorf("wait for undocking to finish")
	}
	c.stopSmartDock()
	c.stopping.Store(true)
	c.autoCharge.SetPaused(true)
	c.connMu.Lock()
	if c.disconnectT != nil {
		c.disconnectT.Stop()
	}
	if c.rebootT != nil {
		c.rebootT.Stop()
	}
	c.connMu.Unlock()
	return c.stopMotionForSystemCommand("management action")
}

func (c *WSClient) ResumeControl() {
	c.commandMu.Lock()
	c.autoCharge.SetPaused(false)
	c.stopping.Store(false)
	c.commandMu.Unlock()
	// A rejected management action must restore disconnect safety timers too.
	c.connMu.Lock()
	connected := c.connected
	c.connMu.Unlock()
	if !connected {
		c.markDisconnected()
	}
}

func (c *WSClient) stopMotionForSystemCommand(reason string) error {
	// System-level commands can restart the process or the whole Pi. Stopping
	// both wheel and auxiliary motors first leaves the Roomba in a predictable
	// state before roverd hands control to systemd or the update helper.
	if err := c.adapter.DriveDirect(0, 0); err != nil {
		return fmt.Errorf("stop drive before %s: %w", reason, err)
	}
	if err := c.adapter.MotorPWM(0, 0, 0); err != nil {
		return fmt.Errorf("stop aux motors before %s: %w", reason, err)
	}
	if err := c.adapter.StartOI(); err != nil {
		return fmt.Errorf("enter passive mode before %s: %w", reason, err)
	}
	return nil
}
