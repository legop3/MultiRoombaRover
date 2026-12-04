package roverd

import (
	"strings"
	"time"
)

type HelpState struct {
	Needed bool   `json:"needed"`
	Reason string `json:"reason"`
}

type helpMonitor struct {
	wheelSince, cliffSince, dockingSince time.Time
	cliffPattern                         byte
	staleSince                           time.Time
	lastState                            HelpState
}

func (h *helpMonitor) observe(s SensorSample, valid, seeking bool, now time.Time) HelpState {
	if !valid {
		if h.staleSince.IsZero() {
			h.staleSince = now
		}
		return h.lastState
	}
	if s.ChargeSources&sourceHomeBase != 0 {
		*h = helpMonitor{}
		return HelpState{}
	}
	// Missing readings cannot establish how long a physical fault persisted.
	// Pause its timer until the next sample confirms or clears the condition.
	if !h.staleSince.IsZero() {
		gap := now.Sub(h.staleSince)
		for _, since := range []*time.Time{&h.wheelSince, &h.cliffSince, &h.dockingSince} {
			if !since.IsZero() {
				*since = since.Add(gap)
			}
		}
		h.staleSince = time.Time{}
	}
	if !s.WheelDrop {
		h.wheelSince = time.Time{}
	} else if h.wheelSince.IsZero() {
		h.wheelSince = now
	}
	if s.CliffPattern == 0 {
		h.cliffPattern = 0
		h.cliffSince = time.Time{}
	} else if h.cliffPattern != s.CliffPattern {
		h.cliffPattern = s.CliffPattern
		h.cliffSince = now
	}
	if !seeking {
		h.dockingSince = time.Time{}
	} else if h.dockingSince.IsZero() {
		h.dockingSince = now
	}
	var reasons []string
	if !h.wheelSince.IsZero() && now.Sub(h.wheelSince) >= 15*time.Minute {
		reasons = append(reasons, "a wheel-drop sensor remained active for 15 minutes")
	}
	if !h.cliffSince.IsZero() && now.Sub(h.cliffSince) >= 10*time.Minute {
		reasons = append(reasons, "the same cliff-sensor pattern remained active for 10 minutes")
	}
	if !h.dockingSince.IsZero() && now.Sub(h.dockingSince) >= 15*time.Minute {
		reasons = append(reasons, "automatic docking remained active for 15 minutes")
	}
	h.lastState = HelpState{Needed: len(reasons) > 0, Reason: strings.Join(reasons, "; ")}
	return h.lastState
}
