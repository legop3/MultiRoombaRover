package roverd

import (
	"errors"
	"fmt"
	"net"
	"net/url"
	"regexp"
	"strconv"
	"strings"
)

func validateConfig(cfg *Config) error {
	if cfg.Name == "" {
		return errors.New("missing name")
	}
	background, err := normalizeHexColor(cfg.Colors.Background)
	if err != nil {
		return fmt.Errorf("colors.background: %w", err)
	}
	text, err := normalizeHexColor(cfg.Colors.Text)
	if err != nil {
		return fmt.Errorf("colors.text: %w", err)
	}
	cfg.Colors = RoverColors{Background: background, Text: text}
	server, err := url.Parse(cfg.ServerURL)
	if err != nil || server.Hostname() == "" || (server.Scheme != "ws" && server.Scheme != "wss") || server.Path != "/rover" || server.RawQuery != "" || server.Fragment != "" {
		return errors.New("serverUrl must be ws://host[:port]/rover or wss://host[:port]/rover")
	}
	// Keep existing rover configs pointed at their server when moving off the web port.
	server.Host = net.JoinHostPort(server.Hostname(), "65037")
	cfg.ServerURL = server.String()
	if cfg.Serial.Device == "" || cfg.Serial.Baud == 0 {
		return errors.New("serial device/baud required")
	}
	if cfg.Battery.Full == 0 {
		return errors.New("battery thresholds required")
	}
	if cfg.MaxWheelMMs <= 0 || cfg.MaxWheelMMs > 500 {
		return fmt.Errorf("maxWheelSpeed must be 1-500, got %d", cfg.MaxWheelMMs)
	}
	if cfg.PiGPIO.BRC.GPIOChip == "" {
		cfg.PiGPIO.BRC.GPIOChip = "gpiochip0"
	}
	if err := validateMediaConfig(&cfg.Media, cfg.ServerURL, cfg.Name); err != nil {
		return fmt.Errorf("media: %w", err)
	}
	brc := cfg.PiGPIO.BRC
	switch brc.Output {
	case "gpio":
		if cfg.PiGPIO.Enabled && brc.Enabled && brc.GPIOPin < 0 {
			return errors.New("piGpio.brc: GPIO pin must be nonnegative")
		}
	case "rts", "dtr":
	default:
		return fmt.Errorf("piGpio.brc: unknown output %q", brc.Output)
	}
	if brc.Enabled && (brc.Output != "gpio" || cfg.PiGPIO.Enabled) && (brc.PulseWidth.Duration <= 0 || brc.PulseWidth.Duration >= brc.PulseEvery.Duration) {
		return errors.New("piGpio.brc: pulse width must be positive and shorter than the interval")
	}
	if cfg.PiGPIO.Enabled {
		if err := validateServoConfig(&cfg.PiGPIO.CameraServo); err != nil {
			return fmt.Errorf("cameraServo: %w", err)
		}
		if err := validateGPIOToggleConfig(&cfg.PiGPIO.Headlight); err != nil {
			return fmt.Errorf("headlight: %w", err)
		}
		if err := validateGPIOToggleConfig(&cfg.PiGPIO.Laser); err != nil {
			return fmt.Errorf("laser: %w", err)
		}
	}
	cfg.AutoSideBrush.Speed = clamp(cfg.AutoSideBrush.Speed, -127, 127)
	return nil
}

func validateServoConfig(cfg *CameraServoConfig) error {
	if !cfg.Enabled {
		return nil
	}
	if cfg.Pin <= 0 {
		return errors.New("pin must be > 0")
	}
	if cfg.FreqHz <= 0 {
		return errors.New("freqHz must be > 0")
	}
	if cfg.CycleLen <= 0 {
		return errors.New("cycleLen must be > 0")
	}
	if cfg.MinPulseUs <= 0 || cfg.MaxPulseUs <= 0 {
		return errors.New("minPulseUs/maxPulseUs invalid")
	}
	if cfg.MinPulseUs == cfg.MaxPulseUs {
		return errors.New("minPulseUs/maxPulseUs cannot be equal")
	}
	if cfg.MinPulseUs > cfg.MaxPulseUs {
		cfg.MinPulseUs, cfg.MaxPulseUs = cfg.MaxPulseUs, cfg.MinPulseUs
		cfg.Invert = !cfg.Invert
	}
	if cfg.MinAngle >= cfg.MaxAngle {
		return errors.New("minAngle must be less than maxAngle")
	}
	cfg.HomeAngle = clamp(cfg.HomeAngle, cfg.MinAngle, cfg.MaxAngle)
	if cfg.NudgeDegrees <= 0 {
		cfg.NudgeDegrees = 2
	}
	if cfg.MaxDegreesPerSecond <= 0 {
		cfg.MaxDegreesPerSecond = defaultServoDegPerSec
	}
	return nil
}

func validateGPIOToggleConfig(cfg *GPIOToggleConfig) error {
	if !cfg.Enabled {
		return nil
	}
	if cfg.GPIOPin <= 0 {
		return errors.New("gpioPin must be > 0")
	}
	if cfg.GPIOChip == "" {
		cfg.GPIOChip = "gpiochip0"
	}
	return nil
}

func validateMediaConfig(cfg *MediaConfig, serverURL string, roverName string) error {
	if cfg.RTSPPort <= 0 {
		cfg.RTSPPort = 8554
	}
	// The server expects these exact names, so the URLs are always derived.
	for _, stream := range []struct {
		name string
		url  *string
	}{
		{roverName, &cfg.Video.PublishURL},
		{roverName + "-audio", &cfg.AudioCapture.PublishURL},
		{roverName + "-speaker", &cfg.AudioPlayback.StreamURL},
	} {
		derived, err := deriveRTSPURL(serverURL, stream.name, cfg.RTSPPort)
		if err != nil {
			return err
		}
		*stream.url = derived
	}
	return nil
}

func deriveRTSPURL(serverURL, streamName string, port int) (string, error) {
	if streamName == "" {
		return "", errors.New("missing stream name")
	}
	parsed, err := url.Parse(serverURL)
	if err != nil {
		return "", err
	}
	host := parsed.Hostname()
	if host == "" {
		return "", errors.New("serverUrl missing host")
	}
	/*
		JoinHostPort handles both ordinary hostnames and bracketed IPv6 addresses. The rover name
		is a MediaMTX path, so it is escaped independently instead of interpolated into the host.
		RTSP distinguishes publishing from reading through protocol methods, which is why both
		directions intentionally use the same URL shape.
	*/
	escaped := url.PathEscape(streamName)
	return fmt.Sprintf("rtsp://%s/%s", net.JoinHostPort(host, strconv.Itoa(port)), escaped), nil
}

var hexColorRe = regexp.MustCompile(`^#[0-9A-Fa-f]{6}$`)

func normalizeHexColor(raw string) (string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return "", nil
	}
	if !hexColorRe.MatchString(trimmed) {
		return "", fmt.Errorf("color must be #RRGGBB, got %q", raw)
	}
	return strings.ToUpper(trimmed), nil
}
