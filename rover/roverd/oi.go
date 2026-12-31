package roverd

import (
	"math"
	"time"
)

// Roomba Open Interface commands used by roverd.
const (
	oiStart       byte = 128 // also leaves safe or full mode for passive
	oiSafe        byte = 131
	oiFull        byte = 132
	oiDrive       byte = 137
	oiMotors      byte = 138
	oiSong        byte = 140
	oiPlaySong    byte = 141
	oiSeekDock    byte = 143
	oiMotorPWM    byte = 144
	oiDriveDirect byte = 145
	oiDrivePWM    byte = 146
	oiStream      byte = 148
)

// Modes as the Roomba reports them. These are the values reported by the
// supported Roombas and the original server decoder. Shifting them down one
// leaves real Full (4) unrecognized.
const (
	oiModePassive byte = 2
	oiModeSafe    byte = 3
	oiModeFull    byte = 4
)

const sourceHomeBase = 1 << 1

// Without a sample for this long, the last one no longer describes the rover.
const telemetryTimeout = 1500 * time.Millisecond

// The wheels are 72 mm across and turn once every 508.8 encoder counts.
const wheelMMPerCount = math.Pi * 72 / 508.8

func isModeCommand(command byte) bool {
	return command == oiStart || command == oiSafe || command == oiFull
}

func isMotorCommand(command byte) bool {
	switch command {
	case oiDrive, oiMotors, oiMotorPWM, oiDriveDirect, oiDrivePWM:
		return true
	}
	return false
}

func (s SensorSample) docked() bool { return s.ChargeSources&sourceHomeBase != 0 }

func isCharging(state byte) bool {
	switch state {
	case 1, 2, 3, 4:
		return true
	default:
		return false
	}
}
