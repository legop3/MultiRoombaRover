package roverd

import (
	"os/exec"
	"time"
)

const disconnectSeekDelay = time.Minute

const disconnectRebootDelay = 6 * time.Minute

func (c *WSClient) markConnected() {
	c.connMu.Lock()
	wasConnected := c.connected
	c.connected = true
	c.seekIssued = false
	c.rebootIssued = false
	if c.disconnectT != nil {
		c.disconnectT.Stop()
		c.disconnectT = nil
	}
	if c.rebootT != nil {
		c.rebootT.Stop()
		c.rebootT = nil
	}
	c.connMu.Unlock()

	// Only print on a state transition. Run is retried indefinitely, and a
	// message on every successful internal operation would quickly bury the
	// useful lifecycle history at the login prompt.
	if !wasConnected {
		c.console.Notify("Control server connected.")
	}
}

func (c *WSClient) markDisconnected() {
	c.commandMu.Lock()
	if c.docking.assist {
		c.setDockAssist(false)
		_ = c.adapter.DriveDirect(0, 0)
		c.publishHardwareState(c.telemetryFresh())
	}
	c.commandMu.Unlock()
	if c.stopping.Load() {
		return
	}
	c.connMu.Lock()
	wasConnected := c.connected
	c.connected = false
	if c.disconnectT == nil {
		c.disconnectT = time.AfterFunc(disconnectSeekDelay, c.handleDisconnectTimeout)
	}
	if c.rebootT == nil {
		c.rebootT = time.AfterFunc(disconnectRebootDelay, c.handleRebootTimeout)
	}
	c.connMu.Unlock()

	// Initial dial failures are already represented by the startup message and
	// journal retry logs. The prominent disconnect alert is reserved for losing
	// a connection that was actually established.
	if wasConnected {
		c.console.Notify("Control server connection lost. Automatic dock seek in 1 minute; rover reboot in 6 minutes if the connection is not restored.")
	}
}

func (c *WSClient) handleDisconnectTimeout() {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	if c.stopping.Load() {
		return
	}
	c.connMu.Lock()
	if c.connected || c.seekIssued {
		c.connMu.Unlock()
		return
	}
	c.seekIssued = true
	c.connMu.Unlock()

	c.console.Notify("Control server has been disconnected for 1 minute. Seeking the dock now.")
	if c.docking.operation == nil && !c.runtime.sample.docked() {
		c.startSmartDock()
	}
	if err := c.adapter.SeekDock(); err != nil {
		c.log.Printf("seek dock on disconnect failed: %v", err)
		return
	}
	c.log.Printf("seek dock issued after websocket disconnect")
}

func (c *WSClient) handleRebootTimeout() {
	if c.stopping.Load() {
		return
	}
	c.connMu.Lock()
	if c.connected || c.rebootIssued {
		c.connMu.Unlock()
		return
	}
	c.rebootIssued = true
	c.connMu.Unlock()

	c.console.Notify("Control server has been disconnected for 6 minutes. Rebooting the rover now.")
	c.log.Printf("rebooting rover after prolonged websocket disconnect")
	cmd := exec.Command("systemctl", "reboot")
	if err := cmd.Start(); err != nil {
		c.log.Printf("reboot command failed: %v", err)
	}
}
