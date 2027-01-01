package roverd

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"sync"
)

// FirmataFirmware identifies the implementation answering the standard
// REPORT_FIRMWARE query. It is diagnostic metadata, not a protocol gate.
type FirmataFirmware struct {
	Major int
	Minor int
	Name  string
}

// FirmataPinCapability is one mode/resolution pair from CAPABILITY_RESPONSE.
type FirmataPinCapability struct {
	Mode       byte
	Resolution byte
}

// FirmataClient owns one already-open serial connection. Its reader goroutine
// separates arbitrary USB read boundaries from request/response handling while
// writeMu prevents two commands from interleaving on the byte stream.
type FirmataClient struct {
	connection  io.ReadWriteCloser
	parser      FirmataParser
	messages    chan FirmataMessage
	errors      chan error
	writeMu     sync.Mutex
	requestMu   sync.Mutex
	stateMu     sync.RWMutex
	terminalErr error
	// terminalErrorHandler is invoked only for the first non-timeout read
	// failure while the client context remains active. PeripheralManager uses it
	// to turn an unexpected USB loss into one operator-facing broadcast.
	terminalErrorHandler func(error)
}

func NewFirmataClient(connection io.ReadWriteCloser) *FirmataClient {
	return &FirmataClient{
		connection: connection,
		messages:   make(chan FirmataMessage, 16),
		errors:     make(chan error, 1),
	}
}

// Start begins consuming the serial stream. The caller still owns the port and
// closes it during shutdown; this makes the client usable with both real serial
// ports and deterministic in-memory test connections.
func (client *FirmataClient) Start(ctx context.Context) {
	go client.readLoop(ctx)
}

func (client *FirmataClient) readLoop(ctx context.Context) {
	buffer := make([]byte, 256)
	for {
		count, err := client.connection.Read(buffer)
		if count > 0 {
			messages, parseErr := client.parser.Feed(buffer[:count])
			if parseErr != nil {
				client.publishError(ctx, parseErr)
				return
			}
			for _, message := range messages {
				select {
				case client.messages <- message:
				case <-ctx.Done():
					return
				}
			}
		}
		if err != nil {
			if errors.Is(err, io.EOF) {
				// tarm/serial represents an ordinary ReadTimeout with io.EOF. A
				// Firmata connection is expected to be quiet between commands, so
				// treating that timeout as a closed device kills the reader before
				// the next request can receive its reply. A real USB removal is
				// reported by the serial driver as a non-EOF error.
				select {
				case <-ctx.Done():
					return
				default:
					continue
				}
			}
			client.publishError(ctx, err)
			return
		}

		select {
		case <-ctx.Done():
			return
		default:
		}
	}
}

func (client *FirmataClient) publishError(ctx context.Context, err error) {
	client.fail(err, ctx.Err() == nil)

	select {
	case client.errors <- err:
	case <-ctx.Done():
	default:
	}
}

// fail makes every later write return err. The handler hears about the first
// failure only, and not about one that is just the daemon shutting down.
func (client *FirmataClient) fail(err error, notify bool) {
	client.stateMu.Lock()
	first := client.terminalErr == nil
	if first {
		client.terminalErr = err
	}
	handler := client.terminalErrorHandler
	client.stateMu.Unlock()
	if first && notify && handler != nil {
		handler(err)
	}
}

// SetTerminalErrorHandler registers the one-shot observer used after a device
// has completed discovery. If the connection already failed, the observer is
// called immediately so a narrow handshake-to-registration race is not lost.
func (client *FirmataClient) SetTerminalErrorHandler(handler func(error)) {
	client.stateMu.Lock()
	client.terminalErrorHandler = handler
	terminalErr := client.terminalErr
	client.stateMu.Unlock()
	if terminalErr != nil && handler != nil {
		handler(terminalErr)
	}
}

func (client *FirmataClient) write(message []byte) error {
	client.writeMu.Lock()
	defer client.writeMu.Unlock()
	client.stateMu.RLock()
	terminalErr := client.terminalErr
	client.stateMu.RUnlock()
	if terminalErr != nil {
		return fmt.Errorf("Firmata connection unavailable: %w", terminalErr)
	}

	written, err := client.connection.Write(message)
	if err == nil && written != len(message) {
		err = fmt.Errorf("short Firmata write %d/%d", written, len(message))
	}
	if err != nil {
		client.fail(err, true)
	}
	return err
}

func (client *FirmataClient) writeSysex(command byte, data []byte) error {
	message := make([]byte, 0, len(data)+3)
	message = append(message, firmataStartSysex, command)
	message = append(message, data...)
	message = append(message, firmataEndSysex)
	return client.write(message)
}

func (client *FirmataClient) waitFor(ctx context.Context, match func(FirmataMessage) bool) (FirmataMessage, error) {
	for {
		select {
		case message := <-client.messages:
			if match(message) {
				return message, nil
			}
		case err := <-client.errors:
			return FirmataMessage{}, err
		case <-ctx.Done():
			return FirmataMessage{}, ctx.Err()
		}
	}
}

// request sends one query and waits for its reply. One runs at a time, because
// replies carry nothing that ties them to a particular query.
func (client *FirmataClient) request(ctx context.Context, command byte, data []byte, isReply func(FirmataMessage) bool) (FirmataMessage, error) {
	client.requestMu.Lock()
	defer client.requestMu.Unlock()
	if err := client.writeSysex(command, data); err != nil {
		return FirmataMessage{}, err
	}
	return client.waitFor(ctx, func(message FirmataMessage) bool { return message.Sysex && isReply(message) })
}

func (client *FirmataClient) QueryFirmware(ctx context.Context) (FirmataFirmware, error) {
	message, err := client.request(ctx, firmataReportFirmware, nil, func(message FirmataMessage) bool {
		return message.Command == firmataReportFirmware
	})
	if err != nil {
		return FirmataFirmware{}, err
	}
	if len(message.Data) < 2 {
		return FirmataFirmware{}, errors.New("Firmata firmware response is missing version bytes")
	}
	name, err := DecodeFirmata7Bit(message.Data[2:])
	if err != nil {
		return FirmataFirmware{}, fmt.Errorf("decode Firmata firmware name: %w", err)
	}
	return FirmataFirmware{Major: int(message.Data[0]), Minor: int(message.Data[1]), Name: string(name)}, nil
}

func (client *FirmataClient) QueryCapabilities(ctx context.Context) ([][]FirmataPinCapability, error) {
	message, err := client.request(ctx, firmataCapabilityQuery, nil, func(message FirmataMessage) bool {
		return message.Command == firmataCapabilityReply
	})
	if err != nil {
		return nil, err
	}
	return parseFirmataCapabilities(message.Data)
}

func parseFirmataCapabilities(data []byte) ([][]FirmataPinCapability, error) {
	var pins [][]FirmataPinCapability
	var pin []FirmataPinCapability
	for index := 0; index < len(data); {
		if data[index] == 0x7F {
			pins = append(pins, pin)
			pin = nil
			index++
			continue
		}
		if index+1 >= len(data) {
			return nil, errors.New("Firmata capability response ends inside a mode pair")
		}
		pin = append(pin, FirmataPinCapability{Mode: data[index], Resolution: data[index+1]})
		index += 2
	}
	if pin != nil {
		return nil, errors.New("Firmata capability response is missing its final pin separator")
	}
	return pins, nil
}

func (client *FirmataClient) Describe(ctx context.Context) (PeripheralDescription, error) {
	message, err := client.request(ctx, firmataPeripheralFeature, []byte{firmataPeripheralDescribe}, func(message FirmataMessage) bool {
		return message.Command == firmataPeripheralFeature && len(message.Data) > 0 && message.Data[0] == firmataPeripheralDescription
	})
	if err != nil {
		return PeripheralDescription{}, err
	}

	raw, err := DecodeFirmata7Bit(message.Data[1:])
	if err != nil {
		return PeripheralDescription{}, fmt.Errorf("decode peripheral description: %w", err)
	}
	var description PeripheralDescription
	if err := json.Unmarshal(raw, &description); err != nil {
		return PeripheralDescription{}, fmt.Errorf("parse peripheral description: %w", err)
	}
	if err := description.Validate(); err != nil {
		return PeripheralDescription{}, fmt.Errorf("validate peripheral description: %w", err)
	}
	return description, nil
}

func (client *FirmataClient) SetPinMode(pin, mode byte) error {
	return client.write([]byte{firmataSetPinMode, pin & 0x7F, mode & 0x7F})
}

func (client *FirmataClient) SetDigitalPin(pin byte, enabled bool) error {
	value := byte(0)
	if enabled {
		value = 1
	}
	return client.write([]byte{firmataSetDigitalPin, pin & 0x7F, value})
}

func (client *FirmataClient) ExtendedAnalog(pin byte, value int) error {
	if value < 0 {
		return fmt.Errorf("Firmata analog value cannot be negative: %d", value)
	}

	payload := []byte{pin & 0x7F}
	// Firmata encodes integers as many seven-bit chunks as necessary. Zero
	// still needs one value byte so the receiver can distinguish it from a
	// message that contains only the pin.
	for {
		payload = append(payload, byte(value&0x7F))
		value >>= 7
		if value == 0 {
			break
		}
	}
	return client.writeSysex(firmataExtendedAnalog, payload)
}

func (client *FirmataClient) ConfigureServo(pin byte, minimumPulseMicroseconds, maximumPulseMicroseconds int) error {
	if minimumPulseMicroseconds <= 0 || maximumPulseMicroseconds <= minimumPulseMicroseconds {
		return errors.New("servo pulse range must be positive and increasing")
	}
	payload := []byte{
		pin & 0x7F,
		byte(minimumPulseMicroseconds & 0x7F), byte((minimumPulseMicroseconds >> 7) & 0x7F),
		byte(maximumPulseMicroseconds & 0x7F), byte((maximumPulseMicroseconds >> 7) & 0x7F),
	}
	return client.writeSysex(firmataServoConfig, payload)
}

func (client *FirmataClient) SendPeripheralControl(controlID string, value any) error {
	payload, err := json.Marshal(struct {
		Control string `json:"control"`
		Value   any    `json:"value"`
	}{Control: controlID, Value: value})
	if err != nil {
		return fmt.Errorf("encode peripheral control: %w", err)
	}
	data := append([]byte{firmataPeripheralControl}, EncodeFirmata7Bit(payload)...)
	// ConfigurableFirmata on ESP32 stores at most 252 bytes including the SysEx
	// feature byte. Refuse a value that the board would otherwise discard as an
	// incomplete frame; this is a transport constraint, not an application-level
	// text policy.
	if len(data)+1 > firmataMaximumSysexDataBytes {
		return fmt.Errorf("peripheral control needs %d SysEx data bytes; Firmata accepts at most %d", len(data)+1, firmataMaximumSysexDataBytes)
	}
	return client.writeSysex(firmataPeripheralFeature, data)
}
