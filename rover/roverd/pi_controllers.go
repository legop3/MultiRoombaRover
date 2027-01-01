package roverd

import (
	"fmt"
	"log"
	"math"

	rpio "github.com/stianeikeland/go-rpio/v4"
	gpiocdev "github.com/warthog618/go-gpiocdev"
)

const piBackend = "native GPIO"

func newPiCameraServo(cfg CameraServoConfig, logger *log.Logger) (*cameraServo, error) {
	if err := rpio.Open(); err != nil {
		return nil, fmt.Errorf("open gpio: %w", err)
	}
	pin := rpio.Pin(cfg.Pin)
	pin.Mode(rpio.Pwm)
	pin.Freq(cfg.FreqHz * cfg.CycleLen)

	setPosition := func(position float64) error {
		pulse := cfg.MinPulseUs + int(math.Round(position*float64(cfg.MaxPulseUs-cfg.MinPulseUs)))
		pin.DutyCycle(uint32(pulse), uint32(cfg.CycleLen))
		return nil
	}
	servo, err := startCameraServo(cfg, piBackend, setPosition, func() { rpio.Close() })
	if err != nil {
		rpio.Close()
		return nil, err
	}
	logger.Printf("camera servo initialized on GPIO %d (%.1f..%.1f deg, %d..%d us, invert=%v)", cfg.Pin, cfg.MinAngle, cfg.MaxAngle, cfg.MinPulseUs, cfg.MaxPulseUs, cfg.Invert)
	return servo, nil
}

func newPiToggle(name string, cfg GPIOToggleConfig, logger *log.Logger) (*pinToggle, error) {
	line, err := gpiocdev.RequestLine(
		cfg.GPIOChip,
		cfg.GPIOPin,
		gpiocdev.AsOutput(cfg.LogicalToGPIO(cfg.InitialOn)),
		gpiocdev.WithConsumer(fmt.Sprintf("roverd-%s", name)),
	)
	if err != nil {
		return nil, fmt.Errorf("gpio request: %w", err)
	}
	logger.Printf("%s on GPIO %d (initial=%v activeLow=%v)", name, cfg.GPIOPin, cfg.InitialOn, cfg.ActiveLow)
	return &pinToggle{
		cfg: cfg, name: name, backend: piBackend, on: cfg.InitialOn,
		setLevel: line.SetValue,
		release:  func() { line.Close() },
	}, nil
}
