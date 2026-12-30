//go:build !dummy

package roverd

import (
	"bufio"
	"context"
	"encoding/binary"
	"encoding/hex"
	"io"
	"log"
	"time"
)

const (
	sensorHeader          = 19
	sensorReadTimeout     = 150 * time.Millisecond
	sensorThrottleMinimum = 50 * time.Millisecond
)

type SensorStreamer struct {
	r      io.Reader
	rawOut chan<- []byte
	parsed chan<- SensorSample
	logger *log.Logger
}

func NewSensorStreamer(r io.Reader, rawOut chan<- []byte, parsed chan<- SensorSample, logger *log.Logger) *SensorStreamer {
	return &SensorStreamer{r: r, rawOut: rawOut, parsed: parsed, logger: logger}
}

func (s *SensorStreamer) Run(ctx context.Context) {
	reader := bufio.NewReader(s.r)
	var nextSend time.Time
	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		header, err := reader.ReadByte()
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			continue
		}
		if header != sensorHeader {
			continue
		}
		nBytes, err := reader.ReadByte()
		if err != nil {
			continue
		}
		frame := make([]byte, int(nBytes)+3)
		frame[0] = sensorHeader
		frame[1] = nBytes
		if _, err := io.ReadFull(reader, frame[2:]); err != nil {
			continue
		}

		if !validateChecksum(frame) {
			s.logger.Printf("sensor checksum failed: %s", hex.EncodeToString(frame))
			continue
		}

		// A slow hardware handler must not stall serial reading or network
		// telemetry. Offer every sample, dropping it if the queue is full.
		if s.parsed != nil {
			if sample, ok := decodeSensorSample(frame); ok {
				select {
				case s.parsed <- sample:
				default:
				}
			}
		}
		now := time.Now()
		if !nextSend.IsZero() && now.Before(nextSend) {
			continue
		}
		nextSend = now.Add(sensorThrottleMinimum)
		select {
		case s.rawOut <- frame:
		default:
		}
	}
}

func validateChecksum(buf []byte) bool {
	var sum int
	for _, b := range buf {
		sum += int(b)
	}
	return byte(sum&0xFF) == 0
}

func decodeSensorSample(frame []byte) (SensorSample, bool) {
	if len(frame) < 3 {
		return SensorSample{}, false
	}
	nBytes := int(frame[1])
	if nBytes+3 != len(frame) {
		return SensorSample{}, false
	}
	payload := frame[2 : 2+nBytes]

	idx := 0
	var sample SensorSample
	var seenGroup bool
	for idx < len(payload) {
		id := payload[idx]
		idx++
		size, ok := packetSizes[id]
		if !ok {
			return SensorSample{}, false
		}
		if idx+size > len(payload) {
			return SensorSample{}, false
		}
		segment := payload[idx : idx+size]
		switch id {
		case 100:
			// Match the original server decoder: use one coherent group-100
			// snapshot, not later duplicate reads of charging/contact.
			seenGroup = true
			sample.WheelDrop = segment[0]&0x0c != 0
			for i, active := range segment[2:6] {
				if active != 0 {
					sample.CliffPattern |= 1 << i
				}
			}
			sample.ChargingState = segment[16]
			sample.ChargeSources = segment[39]
			sample.Mode = segment[40]
			sample.Charge = binary.BigEndian.Uint16(segment[22:24])
			sample.Capacity = binary.BigEndian.Uint16(segment[24:26])
			sample.LeftEncoder = binary.BigEndian.Uint16(segment[52:54])
			sample.RightEncoder = binary.BigEndian.Uint16(segment[54:56])
			sample.Bump = segment[0]&0x03 != 0
			sample.WheelOvercurrent = segment[7]&0x18 != 0
			sample.IROmni, sample.IRLeft, sample.IRRight = segment[10], segment[69], segment[70]
			sample.CliffFrontLeft = binary.BigEndian.Uint16(segment[30:32])
			sample.CliffFrontRight = binary.BigEndian.Uint16(segment[32:34])
			for i := range sample.LightBump {
				sample.LightBump[i] = binary.BigEndian.Uint16(segment[57+2*i:])
			}
		}
		idx += size
	}
	sample.Timestamp = time.Now().UnixMilli()
	return sample, seenGroup
}
