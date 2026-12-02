//go:build dummy

package roverd

import (
	"log"
)

func NewBRCPulser(cfg BRCConfig, logger *log.Logger) (*BRCPulser, error) {
	logger.Printf("[dummy] BRC configured on pin %d", cfg.GPIOPin)
	return &BRCPulser{cfg: cfg, logger: logger, setLow: func(bool) error { return nil }, done: make(chan struct{})}, nil
}
