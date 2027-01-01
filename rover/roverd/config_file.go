package roverd

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
)

func LoadConfig(path string) (*Config, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	return DecodeConfig(data)
}

func DecodeConfig(data []byte) (*Config, error) {
	if trimmed := bytes.TrimSpace(data); len(trimmed) == 0 || trimmed[0] != '{' {
		return nil, errors.New("expected one JSON object")
	}
	// Defaults fill newly added settings; decoding into Config drops obsolete ones.
	cfg := DefaultConfig()
	decoder := json.NewDecoder(bytes.NewReader(data))
	if err := decoder.Decode(&cfg); err != nil {
		return nil, err
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return nil, errors.New("expected one JSON object")
	}
	// Validate the current shape after applying saved settings, so schema changes
	// do not prevent an otherwise valid installed rover from starting.
	current, err := json.Marshal(cfg)
	if err != nil {
		return nil, err
	}
	if err := ValidateConfigurationSchema(current); err != nil {
		return nil, err
	}
	if err := validateConfig(&cfg); err != nil {
		return nil, err
	}
	return &cfg, nil
}

// SaveConfig replaces one complete object, never merging or keeping revisions.
func SaveConfig(path string, cfg *Config) error {
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	if err := replaceFile(path, append(data, '\n')); err != nil {
		return fmt.Errorf("replace configuration: %w", err)
	}
	return nil
}
