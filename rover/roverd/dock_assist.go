package roverd

import (
	"math"
)

// The fastest wheel speed (mm/s) while dock assist is on.
const assistSpeed = 60

func (c *WSClient) setDockAssist(enabled bool, quiet ...bool) {
	if c.docking.assist == enabled {
		return
	}
	c.docking.assist = enabled
	angle := 0.0
	if enabled && c.servo != nil {
		angle = c.servo.Configuration().MinAngle
	}
	c.dockCamera(angle)
	if len(quiet) == 0 || !quiet[0] {
		if enabled {
			c.dockBeep(0, 10, 76, 83)
		} else {
			c.dockBeep(0, 10, 83, 76)
		}
	}
}

func (c *WSClient) limitAssistDrive(left, right int) (int, int) {
	if !c.docking.assist {
		return left, right
	}
	maximum := math.Max(math.Abs(float64(left)), math.Abs(float64(right)))
	if maximum <= assistSpeed {
		return left, right
	}
	return int(math.Floor(float64(left)*assistSpeed/maximum + 0.5)), int(math.Floor(float64(right)*assistSpeed/maximum + 0.5))
}

func (c *WSClient) dockCamera(angle float64) {
	if c.servo != nil {
		if err := c.servo.SetAngle(angle); err != nil {
			c.log.Printf("dock assist camera: %v", err)
		}
	}
}

func (c *WSClient) dockBeep(slot, duration int, notes ...int) {
	song := make([]songNote, len(notes))
	for i, note := range notes {
		song[i] = songNote{Note: note, Duration: duration}
	}
	if err := c.adapter.PlaySong(slot, song); err != nil {
		c.log.Printf("dock beep: %v", err)
	}
}
