package roverd

import (
	"context"
	"encoding/json"
	"os"
	"time"
)

const needsChargePath = "/var/lib/roverd/battery-needs-charge.json"

type roverRuntime struct {
	help        helpMonitor
	sample      SensorSample
	seen        time.Time
	waiting     time.Time
	needsCharge bool
}

func (c *WSClient) telemetryFresh() bool { return time.Since(c.runtime.seen) <= telemetryTimeout }

// One hardware observer owns recovery history and docking progress even while
// the control connection is down. Access is serialized with incoming commands.
func (c *WSClient) ObserveHardware(ctx context.Context, samples <-chan SensorSample) {
	// Retain low-battery recovery across daemon restarts, not merely reconnects.
	c.commandMu.Lock()
	if data, err := os.ReadFile(needsChargePath); err == nil {
		_ = json.Unmarshal(data, &c.runtime.needsCharge)
	}
	c.commandMu.Unlock()
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case sample := <-samples:
			c.commandMu.Lock()
			if c.stopping.Load() {
				c.commandMu.Unlock()
				continue
			}
			c.runtime.sample, c.runtime.seen = sample, time.Now()
			c.observeDocking(sample)
			c.updateNeedsCharge(sample)
			c.publishHardwareState(true)
			// Do not let automatic charging interrupt a local docking or undock sequence.
			if c.docking.operation == nil && c.docking.smart == nil {
				c.autoCharge.processSample(sample)
			}
			c.commandMu.Unlock()
		case <-ticker.C:
			c.commandMu.Lock()
			if c.stopping.Load() {
				c.commandMu.Unlock()
				continue
			}
			c.checkDockingDeadline()
			// Preparation and the reverse deadline must progress even if sensor
			// samples stop. Only fresh samples can confirm leaving the dock.
			if c.docking.operation != nil {
				c.advanceUndock()
			}
			if !c.telemetryFresh() {
				c.runtime.waiting = time.Time{}
				c.publishHardwareState(false)
			}
			c.commandMu.Unlock()
		}
	}
}

// updateNeedsCharge remembers that the battery ran low until it has really
// recovered, so a rover does not go back out on a few minutes of charge.
func (c *WSClient) updateNeedsCharge(sample SensorSample) {
	docked := sample.docked()
	if sample.ChargingState == 4 && docked {
		if c.runtime.waiting.IsZero() {
			c.runtime.waiting = time.Now()
		}
	} else {
		c.runtime.waiting = time.Time{}
	}
	previousNeedsCharge := c.runtime.needsCharge
	charge := float64(sample.Charge)
	warn, full := float64(c.cfg.Battery.Warn), float64(c.cfg.Battery.Full)
	if charge <= warn {
		c.runtime.needsCharge = true
	}
	// Preserve the existing recovery criterion, not a displayed 100% test.
	if docked && !c.runtime.waiting.IsZero() && time.Since(c.runtime.waiting) >= 5*time.Minute && full > warn && (charge-warn)/(full-warn) >= .01 {
		c.runtime.needsCharge = false
	}
	if previousNeedsCharge != c.runtime.needsCharge {
		data, _ := json.Marshal(c.runtime.needsCharge)
		if err := replaceFile(needsChargePath, data); err != nil {
			c.log.Printf("save battery recovery: %v", err)
		}
	}
}
