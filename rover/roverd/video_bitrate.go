package roverd

import (
	"encoding/json"
	"errors"
	"fmt"
	"log"
	"net"
	"os"
	"path/filepath"
	"strconv"
	"syscall"
	"time"
)

// Live video bitrate control.
//
// A video profile that supports live changes listens on a Unix datagram socket
// at ROVER_VIDEO_CONTROL and applies {"bitrate": N} to its running encoder.
// The chosen bitrate is also saved and handed to every profile start as
// ROVER_VIDEO_BITRATE, so a restarted streamer keeps the last setting.
const (
	videoSettingsPath   = "/var/lib/roverd/video.json"
	videoControlPath    = "/run/roverd/video-control.sock"
	defaultVideoBitrate = 2_000_000
	MinVideoBitrate     = 100_000
	MaxVideoBitrate     = 8_000_000
)

type VideoSettings struct {
	Bitrate int `json:"bitrate"`
}

type videoBitratePayload struct {
	Bitrate int `json:"bitrate"`
}

func validVideoBitrate(bitrate int) bool {
	return bitrate >= MinVideoBitrate && bitrate <= MaxVideoBitrate
}

func loadVideoSettings(logger *log.Logger) VideoSettings {
	settings := VideoSettings{Bitrate: defaultVideoBitrate}
	raw, err := os.ReadFile(videoSettingsPath)
	if err != nil {
		if !os.IsNotExist(err) {
			logger.Printf("load video settings: %v", err)
		}
		return settings
	}
	if err := json.Unmarshal(raw, &settings); err != nil || !validVideoBitrate(settings.Bitrate) {
		logger.Printf("invalid saved video settings: %v", err)
		return VideoSettings{Bitrate: defaultVideoBitrate}
	}
	return settings
}

func saveVideoSettings(settings VideoSettings) error {
	data, err := json.Marshal(settings)
	if err != nil {
		return err
	}
	temp := videoSettingsPath + ".tmp"
	defer os.Remove(temp)
	if err := os.WriteFile(temp, data, 0600); err != nil {
		return err
	}
	return os.Rename(temp, videoSettingsPath)
}

// videoEnvironment returns the variables a video profile needs for live
// bitrate control. It is read at every profile start so restarts pick up the
// saved bitrate.
func videoEnvironment(logger *log.Logger) []string {
	if err := os.MkdirAll(filepath.Dir(videoControlPath), 0755); err != nil {
		logger.Printf("create video control directory: %v", err)
	}
	return []string{
		"ROVER_VIDEO_BITRATE=" + strconv.Itoa(loadVideoSettings(logger).Bitrate),
		"ROVER_VIDEO_CONTROL=" + videoControlPath,
	}
}

var errNoLiveBitrate = errors.New("the active video profile does not support live bitrate changes")

// sendVideoBitrate hands a bitrate to the running video profile. Datagram
// sockets fail immediately when nothing is listening, and the short deadline
// keeps a stalled profile from holding the command lock that drive commands
// share.
func sendVideoBitrate(path string, bitrate int) error {
	conn, err := net.DialTimeout("unixgram", path, 200*time.Millisecond)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) || errors.Is(err, syscall.ECONNREFUSED) || errors.Is(err, syscall.ENOENT) {
			return errNoLiveBitrate
		}
		return fmt.Errorf("video control: %w", err)
	}
	defer conn.Close()
	if err := conn.SetWriteDeadline(time.Now().Add(200 * time.Millisecond)); err != nil {
		return err
	}
	data, _ := json.Marshal(videoBitratePayload{Bitrate: bitrate})
	if _, err := conn.Write(data); err != nil {
		if errors.Is(err, syscall.ECONNREFUSED) {
			return errNoLiveBitrate
		}
		return fmt.Errorf("video control: %w", err)
	}
	return nil
}

func (c *WSClient) videoSettings() VideoSettings {
	c.stateMu.Lock()
	defer c.stateMu.Unlock()
	return c.roverState.Video
}

func (c *WSClient) handleVideoBitrate(payload *videoBitratePayload) error {
	if !validVideoBitrate(payload.Bitrate) {
		return fmt.Errorf("video bitrate must be %d–%d bit/s", MinVideoBitrate, MaxVideoBitrate)
	}
	if c.videoSettings().Bitrate == payload.Bitrate {
		return nil
	}
	if err := sendVideoBitrate(videoControlPath, payload.Bitrate); err != nil {
		return err
	}
	next := VideoSettings{Bitrate: payload.Bitrate}
	if err := saveVideoSettings(next); err != nil {
		// The encoder already runs at the new rate; only persistence failed.
		c.log.Printf("save video settings: %v", err)
	}
	c.stateMu.Lock()
	c.roverState.Video = next
	c.stateMu.Unlock()
	select {
	case c.stateChanged <- struct{}{}:
	default:
	}
	return nil
}
