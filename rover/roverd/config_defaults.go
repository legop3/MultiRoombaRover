package roverd

import (
	"time"
)

// DefaultConfig supplies initial settings; persisted and remotely submitted
// configuration is always a complete object.
func DefaultConfig() Config {
	cfg := Config{
		Name: "rover", ServerURL: "ws://localhost:65037/rover", SmartDocking: true,
		Serial:  SerialConfig{Device: "/dev/ttyUSB0", Baud: 115200},
		Battery: BatteryConfig{Full: 2068, Warn: 1700, Urgent: 1650},
		PiGPIO: PiGPIOConfig{
			BRC: BRCConfig{
				Output:   "gpio",
				Enabled:  true,
				GPIOPin:  4,
				GPIOChip: "gpiochip0",
				PulseEvery: Duration{
					Duration: time.Minute,
				},
				PulseWidth: Duration{
					Duration: time.Second,
				},
			},
			CameraServo: CameraServoConfig{
				Pin:          12,
				FreqHz:       50,
				CycleLen:     20000,
				MinPulseUs:   900,
				MaxPulseUs:   2100,
				MinAngle:     -15,
				MaxAngle:     30,
				HomeAngle:    0,
				NudgeDegrees: 2,
			},
			Headlight: GPIOToggleConfig{
				Enabled:   true,
				GPIOPin:   22,
				GPIOChip:  "gpiochip0",
				InitialOn: false,
				ActiveLow: true,
			},
			Laser: GPIOToggleConfig{
				Enabled:   false,
				GPIOPin:   27,
				GPIOChip:  "gpiochip0",
				InitialOn: false,
				ActiveLow: false,
			},
		},
		MaxWheelMMs: 500,
		Media: MediaConfig{
			RTSPPort:      8554,
			Video:         VideoMediaConfig{Profile: "v4l2", Enabled: true},
			AudioCapture:  AudioCaptureConfig{Profile: "alsa", Enabled: true},
			AudioPlayback: AudioPlaybackConfig{Profile: "alsa", Enabled: true},
		},
		Audio: AudioConfig{
			InputDevice: "hw:0,0", OutputDevice: "hw:0,0", MixerCard: "0", OutputSampleRate: 48000, OutputChannels: 2,
		},
		AutoSideBrush: AutoSideBrushConfig{
			Enabled: true,
			Speed:   20,
		},
		Private: PrivateConfig{
			Enabled: false,
			Safety: PrivateSafetyConfig{
				SpeedLimitEnabled:       false,
				SpeedLimitMaxWheelMMs:   250,
				HardOvercurrentEnabled:  false,
				OvercurrentStopMs:       300,
				HardBumpEnabled:         false,
				BumpBackoffSpeed:        250,
				BumpBackoffMs:           350,
				CliffEnabled:            false,
				CliffBackoffSpeed:       250,
				CliffBackoffMs:          500,
				VirtualWallEnabled:      true,
				VirtualWallBackoffSpeed: 250,
				VirtualWallBackoffMs:    500,
				TriggerCooldownMs:       800,
			},
		},
	}
	return cfg
}
