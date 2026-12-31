package roverd

import "time"

type RoverEvent struct {
	Type  string         `json:"type"`
	Event string         `json:"event"`
	Ts    int64          `json:"ts"`
	Data  map[string]any `json:"data,omitempty"`
}

// offerEvent never waits: a slow or disconnected server must not hold up the
// rover. Events are dropped when nobody listens or the queue is full.
func offerEvent(events chan<- RoverEvent, event string, data map[string]any) {
	select {
	case events <- RoverEvent{Type: "event", Event: event, Ts: time.Now().UnixMilli(), Data: data}:
	default:
	}
}
