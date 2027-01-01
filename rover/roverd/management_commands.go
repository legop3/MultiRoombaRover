package roverd

import (
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"time"
)

type managementCommand struct {
	Type     string          `json:"type"`
	ID       string          `json:"id"`
	Config   json.RawMessage `json:"config"`
	Reboot   *rebootPayload  `json:"reboot"`
	Category string          `json:"category"`
	Profile  *MediaProfile   `json:"profile"`
}

// execute returns what to do once the server has its acknowledgement, if anything.
func (m *ManagementClient) execute(ctx context.Context, command managementCommand) (func(), error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.stopping {
		return nil, fmt.Errorf("management action already pending")
	}
	switch command.Type {
	case "profile.set":
		return m.setProfile(command)
	case "config.set":
		return m.setConfig(command)
	case "reboot":
		return m.runSystemCommand(ctx, command, "systemctl", "reboot")
	case "update":
		// The updater remains a fixed-purpose helper; browser input cannot select
		// executable paths or shell arguments. The separate systemd job survives restart.
		return m.runSystemCommand(ctx, command, "/usr/local/sbin/roverd-self-update")
	default:
		return nil, fmt.Errorf("unsupported management command: %s", command.Type)
	}
}

func (m *ManagementClient) setProfile(command managementCommand) (func(), error) {
	if command.Profile == nil {
		return nil, fmt.Errorf("profile required")
	}
	var config *Config
	if len(command.Config) > 0 {
		var err error
		config, err = DecodeConfig(command.Config)
		if err != nil {
			return nil, err
		}
	}
	if err := SaveCustomProfile(m.repo, command.Category, *command.Profile); err != nil {
		return nil, err
	}
	if config != nil {
		if err := SaveConfig(m.configPath, config); err != nil {
			return nil, err
		}
	}
	m.stopping = true
	if m.runtime != nil {
		_ = m.runtime.PrepareShutdown()
	}
	return m.restart, nil
}

func (m *ManagementClient) setConfig(command managementCommand) (func(), error) {
	config, err := DecodeConfig(command.Config)
	if err != nil {
		return nil, err
	}
	if err := m.stopRover(); err != nil {
		return nil, err
	}
	if err := SaveConfig(m.configPath, config); err != nil {
		m.resumeRover()
		return nil, err
	}
	m.stopping = true
	return m.restart, nil
}

func (m *ManagementClient) runSystemCommand(ctx context.Context, command managementCommand, path string, args ...string) (func(), error) {
	if err := m.stopRover(); err != nil {
		return nil, err
	}
	if _, err := exec.LookPath(path); err != nil {
		m.resumeRover()
		return nil, err
	}
	m.stopping = true
	delay := 300 * time.Millisecond
	if command.Reboot != nil && command.Reboot.DelayMs > 0 {
		delay = time.Duration(clamp(command.Reboot.DelayMs, 50, 5000)) * time.Millisecond
	}
	return func() {
		go func() {
			select {
			case <-ctx.Done():
			case <-time.After(delay):
			}
			offerEvent(m.events, "system."+command.Type+"Starting", nil)
			if err := exec.Command(path, args...).Run(); err != nil {
				m.log.Printf("management %s failed: %v", command.Type, err)
				offerEvent(m.events, "system."+command.Type+"Failed", map[string]any{"error": err.Error()})
				m.mu.Lock()
				m.stopping = false
				m.resumeRover()
				m.mu.Unlock()
			}
		}()
	}, nil
}

// stopRover leaves the rover standing still, or running as before on an error.
func (m *ManagementClient) stopRover() error {
	if m.runtime == nil {
		return nil
	}
	err := m.runtime.PrepareShutdown()
	if err != nil {
		m.runtime.ResumeControl()
	}
	return err
}

func (m *ManagementClient) resumeRover() {
	if m.runtime != nil {
		m.runtime.ResumeControl()
	}
}
