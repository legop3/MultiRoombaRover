//go:build !dummy

package roverd

import (
	"log"

	gpiocdev "github.com/warthog618/go-gpiocdev"
)

func NewBRCPulser(cfg BRCConfig, logger *log.Logger) (*BRCPulser, error) {
	chip := cfg.GPIOChip
	if chip == "" {
		chip = "gpiochip0"
	}

	line, err := gpiocdev.RequestLine(
		chip,
		cfg.GPIOPin,
		gpiocdev.AsOutput(1),
		gpiocdev.WithConsumer("roverd-brc"),
	)
	if err != nil {
		return nil, err
	}

	setLow := func(low bool) error {
		if low {
			return line.SetValue(0)
		}
		return line.SetValue(1)
	}
	return &BRCPulser{cfg: cfg, logger: logger, setLow: setLow, release: func() { line.Close() }, done: make(chan struct{})}, nil
}
