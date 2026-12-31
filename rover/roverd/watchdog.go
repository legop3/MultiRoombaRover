package roverd

import (
	"fmt"
	"time"
)

func (c *WSClient) recoverSensorStream(idleFor time.Duration) {
	c.commandMu.Lock()
	defer c.commandMu.Unlock()
	if c.stopping.Load() || c.docking.operation != nil {
		return
	}
	c.recoverMu.Lock()
	if c.recovering {
		c.recoverMu.Unlock()
		return
	}
	c.recovering = true
	c.recoverMu.Unlock()

	defer func() {
		c.recoverMu.Lock()
		c.recovering = false
		c.recoverMu.Unlock()
	}()

	offerEvent(c.events, "sensorWatchdog.restart", map[string]any{
		"idleMs": idleFor.Milliseconds(),
	})
	if c.openSensorWatchdogEpisode() {
		c.console.Notify(fmt.Sprintf("Sensor watchdog is restarting the Roomba sensor stream after %.1f seconds without data.", idleFor.Seconds()))
	}

	// Restore the OI before requesting telemetry, as in the original recovery.
	if err := c.adapter.StartOI(); err != nil {
		c.log.Printf("watchdog start OI failed: %v", err)
		offerEvent(c.events, "sensorWatchdog.error", map[string]any{"error": err.Error()})
		c.console.Notify(fmt.Sprintf("Sensor watchdog recovery failed while starting the Roomba OI: %v", err))
		return
	}
	time.Sleep(50 * time.Millisecond)

	if err := c.adapter.StartSensorStream(); err != nil {
		c.log.Printf("watchdog start stream failed: %v", err)
		offerEvent(c.events, "sensorWatchdog.error", map[string]any{"error": err.Error()})
		c.console.Notify(fmt.Sprintf("Sensor watchdog recovery failed while starting the sensor stream: %v", err))
		return
	}

	offerEvent(c.events, "sensorWatchdog.ok", map[string]any{
		"idleMs": idleFor.Milliseconds(),
	})
	if c.markSensorWatchdogCommandsOK() {
		// Match the existing sensorWatchdog.ok contract precisely: this says
		// the recovery commands succeeded, not that a new frame has arrived.
		c.console.Notify("Sensor watchdog successfully sent the sensor-stream restart commands.")
	}
}

// openSensorWatchdogEpisode reports whether this is the first recovery attempt
// since sensor frames stopped. The watchdog can retry every few seconds, so
// tracking the outage as one episode keeps the login console readable.
func (c *WSClient) openSensorWatchdogEpisode() bool {
	c.watchdogMu.Lock()
	defer c.watchdogMu.Unlock()

	if c.watchdogOpen {
		return false
	}
	c.watchdogOpen = true
	c.watchdogOK = false
	return true
}

// markSensorWatchdogCommandsOK suppresses duplicate success notices while the
// rover is still waiting for a real frame to close the current outage.
func (c *WSClient) markSensorWatchdogCommandsOK() bool {
	c.watchdogMu.Lock()
	defer c.watchdogMu.Unlock()

	if c.watchdogOK {
		return false
	}
	c.watchdogOK = true
	return true
}

func (c *WSClient) closeSensorWatchdogEpisode() {
	c.watchdogMu.Lock()
	c.watchdogOpen = false
	c.watchdogOK = false
	c.watchdogMu.Unlock()
}
