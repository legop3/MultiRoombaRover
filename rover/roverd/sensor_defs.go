package roverd

var (
	defaultStreamPackets = []byte{100}
	packetSizes          = map[byte]int{
		100: 80,
	}
	expectedPayloadLength = func() int {
		sum := 0
		for _, id := range defaultStreamPackets {
			sum += 1 + packetSizes[id]
		}
		return sum
	}()
)

type SensorSample struct {
	WheelDrop     bool
	CliffPattern  byte
	Timestamp     int64
	ChargingState byte
	ChargeSources byte
	Mode          byte
	Charge        uint16
	Capacity      uint16
	LeftEncoder   uint16
	RightEncoder  uint16
	// Used for self-docking.
	Bump, WheelOvercurrent          bool
	IROmni, IRLeft, IRRight         byte
	CliffFrontLeft, CliffFrontRight uint16
	LightBump                       [6]uint16 // left to right
}
