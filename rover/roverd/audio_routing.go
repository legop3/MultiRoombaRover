package roverd

import (
	"fmt"
	"strings"
)

// ResolveAudio applies the selected capture and playback routes independently.
func ResolveAudio(cfg *Config, profiles map[string][]MediaProfile) (AudioConfig, error) {
	audio := cfg.Audio
	for _, profile := range profiles["audioCapture"] {
		if profile.ID == cfg.Media.AudioCapture.Profile && profile.InputDevice != "" {
			audio.InputDevice = profile.InputDevice
		}
	}
	for _, profile := range profiles["audioPlayback"] {
		if profile.ID == cfg.Media.AudioPlayback.Profile && profile.Speaker != nil {
			audio.OutputDevice = profile.Speaker.Device
			audio.MixerCard = profile.Speaker.MixerCard
			audio.OutputSampleRate = profile.Speaker.SampleRate
			audio.OutputChannels = profile.Speaker.Channels
		}
	}
	return audio, validateAudioRouting(audio)
}

func validateAudioRouting(cfg AudioConfig) error {
	for name, value := range map[string]string{"inputDevice": cfg.InputDevice, "outputDevice": cfg.OutputDevice, "mixerCard": cfg.MixerCard} {
		if value == "" || strings.ContainsAny(value, "\x00\r\n") {
			return fmt.Errorf("audio.%s must be a nonempty single-line ALSA identifier", name)
		}
	}
	return nil
}
