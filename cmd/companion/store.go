package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
)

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
