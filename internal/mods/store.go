package mods

import (
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"log"
	"maps"
	"os"
	"slices"
	"strings"

	"github.com/rafal-zelek/motortown-companion/internal/jsonfile"
	"github.com/rafal-zelek/motortown-mod-federation/client"
)

// repositoryList is repositories.json.
type repositoryList struct {
	NoticeAccepted bool         `json:"noticeAccepted"`
	Repositories   []repository `json:"repositories"`
	// IDs are GitHub's numbers of the repositories that mods were installed from.
	// They outlive the list: a repository that is added again must be the same.
	IDs map[string]string `json:"ids,omitempty"`
}

type repository struct {
	// Repo is "owner/name" in lower case.
	Repo string `json:"repo"`
	Name string `json:"name"`
	Gone bool   `json:"gone,omitempty"`
}

func (l repositoryList) clone() repositoryList {
	l.Repositories = slices.Clone(l.Repositories)
	l.IDs = orEmpty(maps.Clone(l.IDs))
	return l
}

func (l repositoryList) find(repo string) *repository {
	for i := range l.Repositories {
		if strings.EqualFold(l.Repositories[i].Repo, repo) {
			return &l.Repositories[i]
		}
	}
	return nil
}

// decisions is decisions.json. Accepted scan results are in Federation's
// motortown.toml.
type decisions struct {
	// Builds are accepted pairs of a mod version and an untested game program.
	Builds []client.BuildDecision `json:"builds,omitempty"`
	// Blocks are the releases that can never be installed, by mod ID.
	Blocks map[string]block `json:"blocks,omitempty"`
	// Releases describe what was verified last, by mod ID.
	Releases map[string]*client.ReleaseInfo `json:"releases,omitempty"`
}

type block struct {
	Repo    string `json:"repo"`
	Version string `json:"version"`
	Tag     string `json:"tag"`
	Kind    string `json:"kind"`
}

func (d decisions) clone() decisions {
	d.Builds = slices.Clone(d.Builds)
	d.Blocks = orEmpty(maps.Clone(d.Blocks))
	d.Releases = orEmpty(maps.Clone(d.Releases))
	return d
}

func orEmpty[M ~map[string]V, V any](m M) M {
	if m == nil {
		return M{}
	}
	return m
}

// load reads a file of the service. A damaged one is kept aside, because the
// launcher must still start.
func load[T any](path string, into *T, first T) error {
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		*into = first
		return nil
	}
	if err != nil {
		return fmt.Errorf("could not read %s: %w", path, err)
	}
	if err = json.Unmarshal(data, into); err == nil {
		return nil
	}
	log.Printf("mods: %s was damaged and is kept as %s.corrupt: %v", path, path, err)
	*into = first
	return os.Rename(path, path+".corrupt")
}

func save(path string, value any) error { return jsonfile.Save(path, value) }
