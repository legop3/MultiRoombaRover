package roverd

import (
	"errors"
	"fmt"
)

// Firmata command and mode constants are kept here instead of scattering raw
// bytes through the peripheral code. The values come directly from the Firmata
// protocol, so captures from a rover can be compared with the specification.
const (
	firmataReportVersion     byte = 0xF9
	firmataSetPinMode        byte = 0xF4
	firmataSetDigitalPin     byte = 0xF5
	firmataStartSysex        byte = 0xF0
	firmataEndSysex          byte = 0xF7
	firmataReportFirmware    byte = 0x79
	firmataCapabilityQuery   byte = 0x6B
	firmataCapabilityReply   byte = 0x6C
	firmataExtendedAnalog    byte = 0x6F
	firmataServoConfig       byte = 0x70
	firmataPeripheralFeature byte = 0x01

	firmataPeripheralDescribe    byte = 0x00
	firmataPeripheralDescription byte = 0x01
	firmataPeripheralControl     byte = 0x02
	firmataMaximumSysexDataBytes      = 252

	FirmataPinModeOutput byte = 0x01
	FirmataPinModePWM    byte = 0x03
	FirmataPinModeServo  byte = 0x04
)

// FirmataMessage is the transport-neutral result of parsing one complete
// Firmata message. For SysEx messages Command is the SysEx feature byte and
// Data is everything between that feature byte and END_SYSEX.
type FirmataMessage struct {
	Command byte
	Data    []byte
	Sysex   bool
}

// FirmataParser incrementally parses a byte stream. USB serial reads may split
// a message anywhere or combine several messages, so parsing whole Read calls
// as though they were packets would intermittently corrupt valid traffic.
type FirmataParser struct {
	inSysex  bool
	sysex    []byte
	command  byte
	data     []byte
	expected int
}

// Feed accepts any fragment of the serial stream and returns every complete
// message found in it, preserving wire order.
func (p *FirmataParser) Feed(fragment []byte) ([]FirmataMessage, error) {
	var messages []FirmataMessage

	for _, value := range fragment {
		if p.inSysex {
			switch {
			case value == firmataEndSysex:
				if len(p.sysex) == 0 {
					p.resetSysex()
					return messages, errors.New("Firmata SysEx message is missing a feature byte")
				}
				messages = append(messages, FirmataMessage{
					Command: p.sysex[0],
					Data:    append([]byte(nil), p.sysex[1:]...),
					Sysex:   true,
				})
				p.resetSysex()
			case value&0x80 != 0:
				// Bytes inside SysEx must be seven-bit clean. Reset immediately so
				// a damaged frame cannot consume every later message on the port.
				p.resetSysex()
				return messages, fmt.Errorf("invalid 8-bit value 0x%02x inside Firmata SysEx", value)
			default:
				p.sysex = append(p.sysex, value)
			}
			continue
		}

		if value == firmataStartSysex {
			p.inSysex = true
			p.sysex = p.sysex[:0]
			p.resetFixed()
			continue
		}

		if value&0x80 != 0 {
			p.command = value
			p.data = p.data[:0]
			p.expected = firmataDataLength(value)
			if p.expected == 0 {
				messages = append(messages, FirmataMessage{Command: value})
				p.resetFixed()
			}
			continue
		}

		// Stray data before a status byte is harmless serial noise. Firmata
		// has no framing information that could assign it to a command.
		if p.expected == 0 {
			continue
		}
		p.data = append(p.data, value)
		if len(p.data) == p.expected {
			messages = append(messages, FirmataMessage{
				Command: p.command,
				Data:    append([]byte(nil), p.data...),
			})
			p.resetFixed()
		}
	}

	return messages, nil
}

func (p *FirmataParser) resetSysex() {
	p.inSysex = false
	p.sysex = p.sysex[:0]
}

func (p *FirmataParser) resetFixed() {
	p.command = 0
	p.data = p.data[:0]
	p.expected = 0
}

// firmataDataLength returns the number of seven-bit data bytes used by the
// fixed-length messages relevant to normal Firmata traffic. Unknown system
// commands are treated as single-byte messages so they cannot stall parsing of
// the rover-peripheral SysEx frames that follow them.
func firmataDataLength(command byte) int {
	switch command {
	case firmataReportVersion, firmataSetPinMode, firmataSetDigitalPin:
		return 2
	}

	switch command & 0xF0 {
	case 0x80, 0x90, 0xA0, 0xE0:
		return 2
	case 0xC0, 0xD0:
		return 1
	default:
		return 0
	}
}

// EncodeFirmata7Bit converts arbitrary bytes into the two-byte representation
// required inside Firmata SysEx. Keeping this transform below the JSON layer
// means firmware authors and UI code never need to think about wire encoding.
func EncodeFirmata7Bit(raw []byte) []byte {
	encoded := make([]byte, 0, len(raw)*2)
	for _, value := range raw {
		encoded = append(encoded, value&0x7F, (value>>7)&0x01)
	}
	return encoded
}

// DecodeFirmata7Bit reverses EncodeFirmata7Bit and rejects malformed pairs.
func DecodeFirmata7Bit(encoded []byte) ([]byte, error) {
	if len(encoded)%2 != 0 {
		return nil, fmt.Errorf("Firmata 7-bit payload has odd length %d", len(encoded))
	}

	decoded := make([]byte, 0, len(encoded)/2)
	for index := 0; index < len(encoded); index += 2 {
		low, high := encoded[index], encoded[index+1]
		if low&0x80 != 0 || high > 1 {
			return nil, fmt.Errorf("invalid Firmata 7-bit pair at byte %d", index)
		}
		decoded = append(decoded, low|(high<<7))
	}
	return decoded, nil
}
