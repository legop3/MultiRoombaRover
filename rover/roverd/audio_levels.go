package roverd

import (
	"encoding/json"
	"fmt"
	"log"
	"os"
	"os/exec"
)

const speakerSettingsPath = "/var/lib/roverd/speaker.json"

type SpeakerSettings struct {
	Volume int  `json:"volume"`
	Sync1  bool `json:"sync1"`
	Sync2  bool `json:"sync2"`
}

func loadSpeakerSettings(logger *log.Logger) SpeakerSettings {
	settings := SpeakerSettings{Volume: 100}
	if raw, err := os.ReadFile(speakerSettingsPath); err == nil {
		if err := json.Unmarshal(raw, &settings); err != nil || settings.Volume < 0 || settings.Volume > 100 {
			logger.Printf("invalid saved speaker settings: %v", err)
			return SpeakerSettings{Volume: 100}
		}
	} else if !os.IsNotExist(err) {
		logger.Printf("load speaker settings: %v", err)
	}
	return settings
}

func (c *WSClient) speakerSettings() SpeakerSettings {
	c.stateMu.Lock()
	defer c.stateMu.Unlock()
	return c.roverState.Speaker
}

func applySpeakerVolume(card string, volume int) error {
	output, err := exec.Command("amixer", "-q", "-D", "hw:"+card, "sset", "RoverSpeaker", fmt.Sprintf("%d%%", volume)).CombinedOutput()
	if err != nil {
		return fmt.Errorf("set speaker volume: %w (%s)", err, output)
	}
	return nil
}

func (c *WSClient) handleSpeaker(payload *speakerPayload) error {
	previous := c.speakerSettings()
	next := previous
	if payload.Volume != nil {
		next.Volume = *payload.Volume
	}
	if payload.Sync1 != nil {
		next.Sync1 = *payload.Sync1
	}
	if payload.Sync2 != nil {
		next.Sync2 = *payload.Sync2
	}
	if next.Volume < 0 || next.Volume > 100 {
		return fmt.Errorf("speaker volume must be 0–100")
	}
	if next == previous {
		return nil
	}
	data, err := json.Marshal(next)
	if err != nil {
		return err
	}
	temp := speakerSettingsPath + ".tmp"
	defer os.Remove(temp)
	if err := os.WriteFile(temp, data, 0600); err != nil {
		return err
	}
	card := c.cfg.Audio.MixerCard
	if c.media != nil {
		card = c.media.Audio().MixerCard
	}
	if next.Volume != previous.Volume {
		if err := applySpeakerVolume(card, next.Volume); err != nil {
			return err
		}
	}
	if err := os.Rename(temp, speakerSettingsPath); err != nil {
		if next.Volume != previous.Volume {
			if restoreErr := applySpeakerVolume(card, previous.Volume); restoreErr != nil {
				c.log.Printf("restore speaker volume: %v", restoreErr)
			}
		}
		return err
	}
	c.stateMu.Lock()
	c.roverState.Speaker = next
	c.stateMu.Unlock()
	select {
	case c.stateChanged <- struct{}{}:
	default:
	}
	return nil
}
