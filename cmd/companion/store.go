package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

// saveJSON replaces path in one step, so a crash leaves the old or the new file.
func saveJSON(path string, v any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(filepath.Dir(path), "."+filepath.Base(path)+"-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	err = json.NewEncoder(tmp).Encode(v)
	if err == nil {
		err = tmp.Sync()
	}
	if err = errors.Join(err, tmp.Close()); err != nil {
		return err
	}
	return os.Rename(tmp.Name(), path)
}

// loadSettings always returns usable settings. The notice tells the user when
// the saved ones were lost.
func loadSettings(path string, defaults Settings) (settings Settings, notice string) {
	data, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return defaults, ""
	}
	if err != nil {
		return defaults, fmt.Sprintf("Could not read the settings, so Companion uses the defaults.\n\n%v", err)
	}
	settings = defaults
	if err = json.Unmarshal(data, &settings); err == nil {
		return settings, ""
	}
	aside := path + ".corrupt"
	if moveErr := os.Rename(path, aside); moveErr != nil {
		return defaults, fmt.Sprintf("The settings file is damaged, so Companion uses the defaults.\n\n%v\n%v", err, moveErr)
	}
	return defaults, fmt.Sprintf("The settings file was damaged, so Companion uses the defaults. The old file is kept as\n%s\n\n%v", aside, err)
}
