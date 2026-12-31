package roverd

import (
	"log"
	"sync"
	"time"
)

// The Roomba sometimes sits on its dock without charging. Asking it to dock
// again after this long makes it notice.
const autoChargeTimeout = 10 * time.Second

type AutoChargeController struct {
	mu         sync.Mutex
	paused     bool
	adapter    *SerialAdapter
	events     chan<- RoverEvent
	logger     *log.Logger
	timerStart time.Time
}

func NewAutoChargeController(adapter *SerialAdapter, events chan<- RoverEvent, logger *log.Logger) *AutoChargeController {
	return &AutoChargeController{
		adapter: adapter,
		events:  events,
		logger:  logger,
	}
}

func (a *AutoChargeController) processSample(sample SensorSample) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.paused {
		return
	}
	now := time.Now()

	if !sample.docked() || isCharging(sample.ChargingState) {
		if !a.timerStart.IsZero() {
			offerEvent(a.events, "autoCharge.timerCleared", map[string]any{
				"durationMs": time.Since(a.timerStart).Milliseconds(),
			})
		}
		a.timerStart = time.Time{}
		return
	}

	// docked but not charging
	if a.timerStart.IsZero() {
		a.timerStart = now
		offerEvent(a.events, "autoCharge.timerStarted", map[string]any{
			"chargingState": sample.ChargingState,
		})
		return
	}

	if now.Sub(a.timerStart) >= autoChargeTimeout {
		if err := a.adapter.SeekDock(); err != nil {
			offerEvent(a.events, "autoCharge.seekDockError", map[string]any{"error": err.Error()})
		} else {
			offerEvent(a.events, "autoCharge.seekDockIssued", map[string]any{
				"waitingMs": autoChargeTimeout.Milliseconds(),
			})
		}
		a.timerStart = time.Time{}
	}
}

// Pausing waits for any current dock attempt to finish before management stops
// motion, preventing the automatic timer from issuing a later movement command.
func (a *AutoChargeController) SetPaused(paused bool) {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.paused = paused
	a.timerStart = time.Time{}
}
