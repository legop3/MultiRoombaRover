package roverd

import (
	"encoding/json"
	"time"
)

type SerialConfig struct {
	Device string `json:"device"`
	Baud   int    `json:"baud" jsonschema:"minimum=1"`
}

type Duration struct {
	time.Duration
}

func (d *Duration) UnmarshalJSON(data []byte) error {
	var raw string
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}
	parsed, err := time.ParseDuration(raw)
	if err != nil {
		return err
	}
	d.Duration = parsed
	return nil
}

func (d Duration) MarshalJSON() ([]byte, error) { return json.Marshal(d.Duration.String()) }

type BRCConfig struct {
	Output     string   `json:"output" jsonschema:"enum=gpio,enum=rts,enum=dtr"`
	Enabled    bool     `json:"enabled"`
	GPIOPin    int      `json:"gpioPin"`
	GPIOChip   string   `json:"gpioChip"`
	PulseEvery Duration `json:"pulseEvery"`
	PulseWidth Duration `json:"pulseWidth"`
}

type BatteryConfig struct {
	Full   int `json:"full"`
	Warn   int `json:"warn"`
	Urgent int `json:"urgent"`
}

type AudioConfig struct {
	InputDevice      string `json:"inputDevice" jsonschema:"minLength=1"`
	OutputDevice     string `json:"outputDevice" jsonschema:"minLength=1"`
	MixerCard        string `json:"mixerCard" jsonschema:"minLength=1"`
	OutputSampleRate int    `json:"outputSampleRate" jsonschema:"minimum=8000,maximum=192000"`
	OutputChannels   int    `json:"outputChannels" jsonschema:"minimum=1,maximum=8"`
}

type MediaConfig struct {
	// RTSPPort is shared by the derived video, microphone, and speaker
	// RTSP URLs. Keeping it at this level prevents each nested block from needing
	// to repeat the same server port when the common MediaMTX listener is used.
	RTSPPort      int                 `json:"rtspPort" jsonschema:"minimum=1,maximum=65535"`
	Video         VideoMediaConfig    `json:"video"`
	AudioCapture  AudioCaptureConfig  `json:"audioCapture"`
	AudioPlayback AudioPlaybackConfig `json:"audioPlayback"`
}

type VideoMediaConfig struct {
	Profile string `json:"profile" jsonschema:"minLength=1"`
	Enabled bool   `json:"enabled"`
	// PublishURL is derived during validation. It remains in rover metadata for server-side
	// consumers through MediaMetadata, but is never persisted in configuration.
	PublishURL string `json:"-"`
}

type AudioCaptureConfig struct {
	Profile string `json:"profile" jsonschema:"minLength=1"`
	// AudioCapture describes the rover microphone stream that browsers can
	// subscribe to as "<rover>-audio". A disabled capture block still has
	// normalized defaults so enabling it only requires flipping enabled: true.
	Enabled bool `json:"enabled"`
	// PublishURL follows the same derived-only contract as the video path.
	PublishURL string `json:"-"`
}

type AudioPlaybackConfig struct {
	Profile string `json:"profile" jsonschema:"minLength=1"`
	// AudioPlayback subscribes to the server-mixed speaker stream.
	Enabled bool `json:"enabled"`
	// StreamURL is derived because the server and rover must agree on the exact -speaker path.
	StreamURL string `json:"-"`
}

type CameraServoConfig struct {
	Enabled      bool    `json:"enabled"`
	Pin          int     `json:"pin"`
	FreqHz       int     `json:"freqHz"`
	CycleLen     int     `json:"cycleLen"`
	MinPulseUs   int     `json:"minPulseUs"`
	MaxPulseUs   int     `json:"maxPulseUs"`
	MinAngle     float64 `json:"minAngle"`
	MaxAngle     float64 `json:"maxAngle"`
	HomeAngle    float64 `json:"homeAngle"`
	NudgeDegrees float64 `json:"nudgeDegrees"`
	// MaxDegreesPerSecond limits tilt speed in logical degrees; 0 uses the default.
	MaxDegreesPerSecond float64 `json:"maxDegreesPerSecond"`
	Invert              bool    `json:"invert"`
}

type GPIOToggleConfig struct {
	Enabled   bool   `json:"enabled"`
	GPIOPin   int    `json:"gpioPin"`
	GPIOChip  string `json:"gpioChip"`
	InitialOn bool   `json:"initialOn"`
	ActiveLow bool   `json:"activeLow"`
}

func (g GPIOToggleConfig) LogicalToGPIO(on bool) int {
	// activeLow is the single hardware-inversion point for GPIO toggles. The
	// rest of the daemon, server, and web UI can use normal logical on/off
	// semantics without knowing whether the driver is active-high or active-low.
	if on == g.ActiveLow {
		return 0
	}
	return 1
}

type AutoSideBrushConfig struct {
	Enabled bool `json:"enabled"`
	Speed   int  `json:"speed"`
}

type PrivateConfig struct {
	Enabled bool                `json:"enabled"`
	Safety  PrivateSafetyConfig `json:"safety"`
}

type PrivateSafetyConfig struct {
	SpeedLimitEnabled       bool `json:"speedLimitEnabled"`
	SpeedLimitMaxWheelMMs   int  `json:"speedLimitMaxWheelSpeed"`
	HardOvercurrentEnabled  bool `json:"hardOvercurrentEnabled"`
	OvercurrentStopMs       int  `json:"overcurrentStopMs"`
	HardBumpEnabled         bool `json:"hardBumpEnabled"`
	BumpBackoffSpeed        int  `json:"bumpBackoffSpeed"`
	BumpBackoffMs           int  `json:"bumpBackoffMs"`
	CliffEnabled            bool `json:"cliffEnabled"`
	CliffBackoffSpeed       int  `json:"cliffBackoffSpeed"`
	CliffBackoffMs          int  `json:"cliffBackoffMs"`
	VirtualWallEnabled      bool `json:"virtualWallEnabled"`
	VirtualWallBackoffSpeed int  `json:"virtualWallBackoffSpeed"`
	VirtualWallBackoffMs    int  `json:"virtualWallBackoffMs"`
	TriggerCooldownMs       int  `json:"triggerCooldownMs"`
}

type PiGPIOConfig struct {
	Enabled     bool              `json:"enabled"`
	BRC         BRCConfig         `json:"brc"`
	CameraServo CameraServoConfig `json:"cameraServo"`
	Headlight   GPIOToggleConfig  `json:"headlight"`
	Laser       GPIOToggleConfig  `json:"laser"`
}

// RoverColors is how the rover's name is shown everywhere. Both are optional
// #RRGGBB values chosen by the rover's builder.
type RoverColors struct {
	Background string `json:"background" jsonschema:"title=Background color,description=Hex color such as #AA2233. Leave empty for none."`
	Text       string `json:"text" jsonschema:"title=Text color,description=Hex color such as #FFFFFF. Leave empty for white."`
}

type Config struct {
	PiGPIO        PiGPIOConfig        `json:"piGpio"`
	Name          string              `json:"name" jsonschema:"minLength=1"`
	Description   string              `json:"description"`
	Colors        RoverColors         `json:"colors"`
	ServerURL     string              `json:"serverUrl" jsonschema:"minLength=1"`
	Serial        SerialConfig        `json:"serial"`
	Battery       BatteryConfig       `json:"battery"`
	MaxWheelMMs   int                 `json:"maxWheelSpeed" jsonschema:"minimum=1,maximum=500"`
	Media         MediaConfig         `json:"media"`
	Audio         AudioConfig         `json:"audio"`
	AutoSideBrush AutoSideBrushConfig `json:"autoSideBrush"`
	Private       PrivateConfig       `json:"private"`
	SmartDocking  bool                `json:"smartDocking" jsonschema:"title=Smart docking,description=Measure the dock and line up with it when docking automatically. Off leaves docking to the Roomba itself."`
}

// MediaMetadata adds derived endpoints only to the control hello.
func (cfg *Config) MediaMetadata() map[string]any {
	data, _ := json.Marshal(cfg.Media)
	var media map[string]any
	json.Unmarshal(data, &media)
	media["video"].(map[string]any)["publishUrl"] = cfg.Media.Video.PublishURL
	media["audioCapture"].(map[string]any)["publishUrl"] = cfg.Media.AudioCapture.PublishURL
	media["audioPlayback"].(map[string]any)["streamUrl"] = cfg.Media.AudioPlayback.StreamURL
	return media
}
