package roverd

import (
	"encoding/json"
	"math"
	"time"
)

// RoverState is a complete operational snapshot; nil means the role is absent.
type RoverState struct {
	Help          HelpState       `json:"help"`
	Speaker       SpeakerSettings `json:"speaker"`
	DockingStatus dockingStatus   `json:"dockingStatus"`
	DrivingMode   *bool           `json:"drivingMode"`
	DockAssist    *bool           `json:"dockAssist"`
	Docking       *bool           `json:"docking"`
	Docked        *bool           `json:"docked"`
	Battery       BatteryState    `json:"battery"`
	HeadlightOn   *bool           `json:"headlightOn"`
	LaserOn       *bool           `json:"laserOn"`
}

type BatteryState struct {
	Percent     *float64 `json:"percent"`
	Charging    *bool    `json:"charging"`
	Low         *bool    `json:"low"`
	Critical    *bool    `json:"critical"`
	NeedsCharge *bool    `json:"needsCharge"`
}

func boolValue(v bool) *bool { return &v }

// updateState changes the snapshot and sends it if that made a difference.
func (c *WSClient) updateState(change func(*RoverState)) {
	c.stateMu.Lock()
	old, _ := json.Marshal(c.roverState)
	change(&c.roverState)
	updated, _ := json.Marshal(c.roverState)
	c.stateMu.Unlock()
	if string(old) != string(updated) {
		select {
		case c.stateChanged <- struct{}{}:
		default:
		}
	}
}

func (c *WSClient) refreshState() {
	var headlight, laser *bool
	if c.headlight != nil {
		headlight = boolValue(c.headlight.On())
	}
	if c.laser != nil {
		laser = boolValue(c.laser.On())
	}
	c.updateState(func(s *RoverState) { s.HeadlightOn, s.LaserOn = headlight, laser })
}

func (c *WSClient) publishHardwareState(valid bool) {
	c.updateState(func(s *RoverState) {
		s.Help = c.runtime.help.observe(c.runtime.sample, valid, c.observedSeeking(), time.Now())
		s.DockingStatus = c.dockingSnapshot(valid)
		s.DockAssist = boolValue(c.docking.assist)
		if !valid {
			s.DrivingMode, s.Docked, s.Docking = nil, nil, nil
			s.Battery = BatteryState{}
		} else {
			sample := c.runtime.sample
			s.DrivingMode = boolValue(c.docking.smart == nil && (sample.Mode == oiModeSafe || sample.Mode == oiModeFull))
			s.Docked = boolValue(sample.docked())
			s.Docking = boolValue(c.observedSeeking())
			s.Battery = c.batteryState(sample)
		}
	})
}

func (c *WSClient) batteryState(sample SensorSample) BatteryState {
	charge, full, warn, urgent := float64(sample.Charge), float64(c.cfg.Battery.Full), float64(c.cfg.Battery.Warn), float64(c.cfg.Battery.Urgent)
	var percent *float64
	value := 0.0
	if full > warn && warn > urgent {
		if charge <= warn {
			value = 10 * (charge - urgent) / (warn - urgent)
		} else {
			value = 10 + 90*(charge-warn)/(full-warn)
		}
		value = math.Round(math.Max(0, math.Min(100, value)))
		percent = &value
	} else if sample.Capacity > 0 {
		value = math.Round(math.Min(100, charge/float64(sample.Capacity)*100))
		percent = &value
	}
	return BatteryState{Percent: percent, Charging: boolValue(isCharging(sample.ChargingState)), Low: boolValue(charge <= warn), Critical: boolValue(charge <= urgent), NeedsCharge: boolValue(c.runtime.needsCharge)}
}
