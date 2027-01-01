package roverd

import (
	"fmt"
	"strings"
	"sync"
)

// pinToggle is a headlight or laser switched by one pin, whichever hardware has
// that pin.
type pinToggle struct {
	cfg     GPIOToggleConfig
	name    string
	backend string
	// setLevel sets the electrical level, with activeLow already applied.
	setLevel func(level int) error
	release  func() // closes hardware this toggle owns; may be nil

	mu     sync.Mutex
	on     bool
	closed bool
}

func (t *pinToggle) Configuration() GPIOToggleConfig { return t.cfg }

func (t *pinToggle) BackendDescription() string { return t.backend }

func (t *pinToggle) On() bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	return t.on
}

func (t *pinToggle) Close() {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed {
		return
	}
	// The last state is kept: closing only lets go of the pin.
	if t.release != nil {
		t.release()
	}
	t.closed = true
}

func (t *pinToggle) HandleAction(action string) error {
	t.mu.Lock()
	defer t.mu.Unlock()
	if t.closed {
		return fmt.Errorf("%s controller closed", t.name)
	}
	switch strings.ToLower(strings.TrimSpace(action)) {
	case "", "toggle":
		return t.setLocked(!t.on)
	case "on":
		return t.setLocked(true)
	case "off":
		return t.setLocked(false)
	default:
		return fmt.Errorf("unknown action %q", action)
	}
}

func (t *pinToggle) setLocked(on bool) error {
	if err := t.setLevel(t.cfg.LogicalToGPIO(on)); err != nil {
		return err
	}
	t.on = on
	return nil
}
