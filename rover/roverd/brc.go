package roverd

import (
	"context"
	"log"
	"time"

	gpiocdev "github.com/warthog618/go-gpiocdev"
)

type BRCPulser struct {
	cfg     BRCConfig
	logger  *log.Logger
	setLow  func(bool) error
	release func()
	done    chan struct{}
}

// ModemLines are the serial control lines that can be wired to the BRC pin.
type ModemLines interface {
	SetDTR(bool) error
	SetRTS(bool) error
}

func NewSerialBRCPulser(cfg BRCConfig, port ModemLines, logger *log.Logger) (*BRCPulser, error) {
	// Asserting an active-low TTL modem output pulls the physical BRC pin low.
	setLow := port.SetRTS
	if cfg.Output == "dtr" {
		setLow = port.SetDTR
	}
	if err := setLow(false); err != nil {
		return nil, err
	}
	return &BRCPulser{cfg: cfg, logger: logger, setLow: setLow, done: make(chan struct{})}, nil
}

func (b *BRCPulser) Close() {
	<-b.done
	if err := b.setLow(false); err != nil {
		b.logger.Printf("restore BRC idle level: %v", err)
	}
	if b.release != nil {
		b.release()
	}
}

func (b *BRCPulser) Start(ctx context.Context) {
	go func() {
		defer close(b.done)
		ticker := time.NewTicker(b.cfg.PulseEvery.Duration)
		defer ticker.Stop()

		for {
			if ctx.Err() != nil {
				return
			}
			b.pulseOnce(ctx)
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
			}
		}
	}()
}

func (b *BRCPulser) pulseOnce(ctx context.Context) {
	if err := b.setLow(true); err != nil {
		b.logger.Printf("brc pulse low: %v", err)
		return
	}
	// Cancellation ends a pulse promptly before peripheral shutdown releases
	// the line, even when a long pulse width was configured.
	timer := time.NewTimer(b.cfg.PulseWidth.Duration)
	defer timer.Stop()
	select {
	case <-ctx.Done():
	case <-timer.C:
	}
	if err := b.setLow(false); err != nil {
		b.logger.Printf("brc pulse high: %v", err)
	}
}

func NewBRCPulser(cfg BRCConfig, logger *log.Logger) (*BRCPulser, error) {
	line, err := gpiocdev.RequestLine(
		cfg.GPIOChip,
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
