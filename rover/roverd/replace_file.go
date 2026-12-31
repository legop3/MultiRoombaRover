package roverd

import (
	"os"
	"path/filepath"
)

// replaceFile swaps in new contents in one step, so a crash or power cut leaves
// either the old file or the new one and never half of one.
func replaceFile(path string, data []byte) error {
	// The temporary file must be on the same filesystem for the rename to work.
	file, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+"-*")
	if err != nil {
		return err
	}
	defer os.Remove(file.Name())
	defer file.Close()
	if _, err := file.Write(data); err != nil {
		return err
	}
	if err := file.Sync(); err != nil {
		return err
	}
	if err := file.Close(); err != nil {
		return err
	}
	return os.Rename(file.Name(), path)
}
