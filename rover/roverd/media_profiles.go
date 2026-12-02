package roverd

import (
	"bytes"
	"fmt"
	"gopkg.in/yaml.v3"
	"os"
	"path/filepath"
	"regexp"
)

var mediaCategories = []string{"video", "audioCapture", "audioPlayback"}

const customProfilesDir = "/etc/roverd/profiles"

var profileID = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]*$`)

type SpeakerRoute struct {
	Device     string `yaml:"device" json:"device"`
	MixerCard  string `yaml:"mixerCard" json:"mixerCard"`
	SampleRate int    `yaml:"sampleRate" json:"sampleRate"`
	Channels   int    `yaml:"channels" json:"channels"`
}

type MediaProfile struct {
	SetupSteps  []string `yaml:"setupSteps,omitempty" json:"setupSteps,omitempty"`
	packageDir  string
	InputDevice string        `yaml:"inputDevice,omitempty" json:"inputDevice,omitempty"`
	Speaker     *SpeakerRoute `yaml:"speaker,omitempty" json:"speaker,omitempty"`
	ID          string        `yaml:"id" json:"id"`
	Name        string        `yaml:"name" json:"name"`
	Description string        `yaml:"description" json:"description"`
	Setup       string        `yaml:"setup" json:"setup"`
	Run         string        `yaml:"run" json:"run"`
}

func validateProfile(p MediaProfile, root string) error {
	if !profileID.MatchString(p.ID) || p.Name == "" || p.Run == "" {
		return fmt.Errorf("profile requires a lowercase identifier, name, and run command")
	}
	for _, step := range p.SetupSteps {
		if !profileID.MatchString(step) {
			return fmt.Errorf("profile %s: invalid setup step %q", p.ID, step)
		}
		info, err := os.Stat(filepath.Join(root, "shared", step, "setup.sh"))
		if err != nil || !info.Mode().IsRegular() {
			return fmt.Errorf("profile %s: setup step %q has no setup.sh", p.ID, step)
		}
	}
	return nil
}

func loadMediaProfile(dir, id, root string) (MediaProfile, error) {
	var profile MediaProfile
	path := filepath.Join(dir, "profile.yaml")
	data, err := os.ReadFile(path)
	if err != nil {
		return profile, err
	}
	decoder := yaml.NewDecoder(bytes.NewReader(data))
	decoder.KnownFields(true)
	if err := decoder.Decode(&profile); err != nil {
		return profile, fmt.Errorf("%s: %w", path, err)
	}
	if profile.ID != id {
		return profile, fmt.Errorf("%s: profile ID must be %s", path, id)
	}
	profile.packageDir = dir
	return profile, validateProfile(profile, root)
}

func LoadMediaProfiles(repo string) (map[string][]MediaProfile, error) {
	root := filepath.Join(repo, "rover", "profiles")
	catalogs := make(map[string][]MediaProfile)
	for _, category := range mediaCategories {
		dir := filepath.Join(root, category)
		entries, err := os.ReadDir(dir)
		if err != nil {
			return nil, err
		}
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			id := entry.Name()
			if id == "custom" {
				return nil, fmt.Errorf("%s: custom is a reserved profile ID", category)
			}
			profile, err := loadMediaProfile(filepath.Join(dir, id), id, root)
			if err != nil {
				return nil, err
			}
			catalogs[category] = append(catalogs[category], profile)
		}
		custom, err := loadMediaProfile(filepath.Join(customProfilesDir, category, "custom"), "custom", root)
		if err == nil {
			catalogs[category] = append(catalogs[category], custom)
		} else if !os.IsNotExist(err) {
			return nil, err
		}
	}
	return catalogs, nil
}

func SaveCustomProfile(repo, category string, profile MediaProfile) error {
	valid := false
	for _, name := range mediaCategories {
		if category == name {
			valid = true
		}
	}
	if !valid {
		return fmt.Errorf("unknown media category")
	}
	profile.ID = "custom"
	if err := validateProfile(profile, filepath.Join(repo, "rover", "profiles")); err != nil {
		return err
	}
	data, err := yaml.Marshal(profile)
	if err != nil {
		return err
	}
	dir := filepath.Join(customProfilesDir, category, "custom")
	if err = os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	file, err := os.CreateTemp(dir, ".profile-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	defer file.Close()
	if _, err = file.Write(data); err != nil {
		return err
	}
	if err = file.Sync(); err != nil {
		return err
	}
	if err = file.Close(); err != nil {
		return err
	}
	return os.Rename(file.Name(), filepath.Join(dir, "profile.yaml"))
}
