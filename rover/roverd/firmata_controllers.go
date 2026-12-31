package roverd

import (
	"fmt"
	"log"
	"math"
)

// ESP32 boards receive ordinary Firmata servo and digital-pin messages, so these
// work the same from any rover host.
func newFirmataCameraServo(peripheral *managedPeripheral, declaration PeripheralCameraServo, logger *log.Logger) (*cameraServo, error) {
	cfg := CameraServoConfig{
		Enabled:             true,
		Pin:                 declaration.Pin,
		FreqHz:              50,
		CycleLen:            20000,
		MinPulseUs:          declaration.MinimumPulseMicroseconds,
		MaxPulseUs:          declaration.MaximumPulseMicroseconds,
		MinAngle:            declaration.MinimumAngleDegrees,
		MaxAngle:            declaration.MaximumAngleDegrees,
		HomeAngle:           declaration.HomeAngleDegrees,
		NudgeDegrees:        declaration.NudgeDegrees,
		MaxDegreesPerSecond: declaration.MaxDegreesPerSecond,
		Invert:              declaration.Inverted,
	}
	// Older or minimal sketches may omit the speed, so fall back to the shared default.
	if cfg.MaxDegreesPerSecond <= 0 {
		cfg.MaxDegreesPerSecond = defaultServoDegPerSec
	}
	client, pin := peripheral.client, byte(declaration.Pin)

	// SERVO_CONFIG establishes the peripheral-owned pulse calibration before
	// selecting servo mode. This is standard Firmata, not a rover extension.
	if err := client.ConfigureServo(pin, cfg.MinPulseUs, cfg.MaxPulseUs); err != nil {
		return nil, fmt.Errorf("configure Firmata servo: %w", err)
	}
	if err := client.SetPinMode(pin, FirmataPinModeServo); err != nil {
		return nil, fmt.Errorf("select Firmata servo mode: %w", err)
	}
	// Standard Firmata servo values are positions from 0 through 180.
	setPosition := func(position float64) error {
		return client.ExtendedAnalog(pin, int(math.Round(position*180)))
	}
	servo, err := startCameraServo(cfg, firmataBackend(peripheral), setPosition, nil)
	if err != nil {
		return nil, err
	}
	logger.Printf("camera servo using ESP32 %s pin %d (%.1f..%.1f deg)", peripheral.metadata.ID, declaration.Pin, cfg.MinAngle, cfg.MaxAngle)
	return servo, nil
}

func newFirmataToggle(name string, peripheral *managedPeripheral, declaration PeripheralDigitalRole, logger *log.Logger) (*pinToggle, error) {
	cfg := GPIOToggleConfig{Enabled: true, GPIOPin: declaration.Pin, InitialOn: declaration.InitiallyOn, ActiveLow: declaration.ActiveLow}
	client, pin := peripheral.client, byte(declaration.Pin)
	toggle := &pinToggle{
		cfg: cfg, name: name, backend: firmataBackend(peripheral), on: cfg.InitialOn,
		setLevel: func(level int) error { return client.SetDigitalPin(pin, level != 0) },
	}
	if err := client.SetPinMode(pin, FirmataPinModeOutput); err != nil {
		return nil, fmt.Errorf("select Firmata output mode: %w", err)
	}
	if err := toggle.setLocked(cfg.InitialOn); err != nil {
		return nil, fmt.Errorf("initialize Firmata output: %w", err)
	}
	logger.Printf("%s using ESP32 %s pin %d (initial=%v activeLow=%v)", name, peripheral.metadata.ID, declaration.Pin, cfg.InitialOn, cfg.ActiveLow)
	return toggle, nil
}

func firmataBackend(peripheral *managedPeripheral) string { return "ESP32 " + peripheral.metadata.ID }
