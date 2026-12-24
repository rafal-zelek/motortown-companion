package main

import (
	"golang.org/x/sys/windows/registry"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

func init() {
	discoverGPS = func() []string {
		key, err := registry.OpenKey(registry.CURRENT_USER, `Software\Valve\Steam`, registry.QUERY_VALUE)
		if err != nil {
			return nil
		}
		defer key.Close()
		root, _, err := key.GetStringValue("SteamPath")
		if err != nil {
			return nil
		}
		vdf, _ := os.ReadFile(filepath.Join(root, "steamapps", "libraryfolders.vdf"))
		paths := []string{root}
		for _, m := range regexp.MustCompile(`"path"\s+"([^"]+)"`).FindAllStringSubmatch(string(vdf), -1) {
			path := strings.ReplaceAll(m[1], `\\`, `\`)
			if !strings.EqualFold(filepath.Clean(path), filepath.Clean(root)) {
				paths = append(paths, path)
			}
		}
		var dirs []string
		for _, path := range paths {
			if !filepath.IsAbs(path) || strings.HasPrefix(path, `\\`) {
				continue
			}
			dirs = append(dirs, filepath.Join(path, "steamapps", "common", "Motor Town", "MotorTown", "Binaries", "Win64", "ue4ss", "Mods", "MTGPS"))
		}
		return dirs
	}
}
