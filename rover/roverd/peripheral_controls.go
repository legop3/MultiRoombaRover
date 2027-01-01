package roverd

import (
	"encoding/json"
	"errors"
	"fmt"
	"unicode/utf8"
)

// SetControl validates the browser-shaped value against the ESP32 declaration,
// then uses the private output mapping selected during startup. Neither the
// server nor browser can choose a pin or switch a custom control into raw GPIO.
func (manager *PeripheralManager) SetControl(peripheralID, controlID string, rawValue json.RawMessage) error {
	if manager == nil {
		return errors.New("rover peripherals disabled")
	}
	manager.mu.RLock()
	peripheral := manager.byID[peripheralID]
	manager.mu.RUnlock()
	if peripheral == nil {
		return fmt.Errorf("unknown peripheral %q", peripheralID)
	}
	control, exists := peripheral.controls[controlID]
	if !exists {
		return fmt.Errorf("unknown control %q on peripheral %q", controlID, peripheralID)
	}

	value, err := decodePeripheralControlValue(control, rawValue)
	if err != nil {
		return fmt.Errorf("control %q: %w", controlID, err)
	}

	switch control.Output.Type {
	case "digital":
		enabled := value.(bool)
		if control.Output.ActiveLow {
			enabled = !enabled
		}
		return peripheral.client.SetDigitalPin(byte(*control.Output.Pin), enabled)
	case "pwm", "servo":
		return peripheral.client.ExtendedAnalog(byte(*control.Output.Pin), value.(int))
	case "custom":
		return peripheral.client.SendPeripheralControl(control.ID, value)
	default:
		return fmt.Errorf("control has unsupported output %q", control.Output.Type)
	}
}

func decodePeripheralControlValue(control PeripheralControl, rawValue json.RawMessage) (any, error) {
	if len(rawValue) == 0 {
		return nil, errors.New("value is required")
	}

	switch control.Type {
	case "slider", "number":
		var value int
		if err := json.Unmarshal(rawValue, &value); err != nil {
			return nil, errors.New("value must be a whole number")
		}
		if value < *control.Minimum || value > *control.Maximum {
			return nil, fmt.Errorf("value must be between %d and %d", *control.Minimum, *control.Maximum)
		}
		return value, nil
	case "button":
		var value bool
		if err := json.Unmarshal(rawValue, &value); err != nil {
			return nil, errors.New("value must be true or false")
		}
		return value, nil
	case "text":
		var value string
		if err := json.Unmarshal(rawValue, &value); err != nil {
			return nil, errors.New("value must be text")
		}
		if utf8.RuneCountInString(value) > *control.MaximumLength {
			return nil, fmt.Errorf("value must contain at most %d characters", *control.MaximumLength)
		}
		return value, nil
	default:
		return nil, fmt.Errorf("unsupported control type %q", control.Type)
	}
}
