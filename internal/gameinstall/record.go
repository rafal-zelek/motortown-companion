package gameinstall

import (
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

type Record struct {
	Version int               `json:"version"`
	Root    string            `json:"root"`
	Files   map[string]string `json:"files"`
}

func assetName(name string) bool {
	return name == "dwmapi.dll" || (strings.HasPrefix(name, "ue4ss/") && fs.ValidPath(name) && filepath.IsLocal(filepath.FromSlash(name)) && !strings.ContainsAny(name, `\:`))
}

func LoadRecord(store string) (Record, error) {
	var r Record
	path := filepath.Join(store, "managed.json")
	data, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return r, nil
	}
	if err != nil {
		return r, err
	}
	if err = json.Unmarshal(data, &r); err != nil || r.Version != 1 {
		r = Record{}
		if err = json.Unmarshal(data, &r.Files); err != nil {
			return Record{}, fmt.Errorf("%w: invalid installation record %s", ErrConflict, path)
		}
	} else if !filepath.IsAbs(r.Root) {
		return Record{}, errors.New("invalid installation directory in " + path)
	}
	if len(r.Files) == 0 {
		return Record{}, errors.New("empty installation record in " + path)
	}
	for name, digest := range r.Files {
		decoded, e := hex.DecodeString(digest)
		if !assetName(name) || e != nil || len(decoded) != 32 {
			return Record{}, errors.New("invalid installation record in " + path)
		}
	}
	return r, nil
}

type FileIssue struct {
	Path   string `json:"path"`
	Advice string `json:"advice"`
	Cause  error  `json:"-"`
}

func (e *FileIssue) Error() string { return e.Path + ": " + e.Advice }
func (e *FileIssue) Unwrap() error { return e.Cause }

var ErrUpdate = errors.New("An integration update is available.")
