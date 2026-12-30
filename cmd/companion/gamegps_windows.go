package main

import (
	"os"
	"path/filepath"

	"golang.org/x/sys/windows/registry"
)

var steamLibraries fileCache[[]byte]

func init() {
	gameFolders = func() []string {
		key, err := registry.OpenKey(registry.CURRENT_USER, `Software\Valve\Steam`, registry.QUERY_VALUE)
		if err != nil {
			return nil
		}
		defer key.Close()
		root, _, err := key.GetStringValue("SteamPath")
		if err != nil {
			return nil
		}
		// Without the list, only the main library is searched.
		vdf, _ := steamLibraries.get(filepath.Join(root, "steamapps", "libraryfolders.vdf"), os.ReadFile)
		return steamGames(root, vdf)
	}
}
