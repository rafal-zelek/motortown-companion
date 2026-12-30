package mods

import (
	"cmp"
	"context"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/Masterminds/semver/v3"
	"github.com/rafal-zelek/motortown-mod-federation/client"
)

// overview uses no network; the page asks for it every two seconds.
func (s *Service) overview(ctx context.Context) (*overview, error) {
	status, err := s.gameStatus(ctx)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	view := &overview{
		Game: gameInfo{Running: status.GameRunning}, Repositories: []repoView{}, Orphans: []modSummary{},
		Checking: s.checking, Offline: s.offline, NoticeAccepted: s.list.NoticeAccepted, GPSModID: gpsModID,
	}
	if op := s.openOperation(); op != nil {
		view.OperationID = &op.view.ID
	}
	offers := s.offers(status)
	shown := map[string]bool{}
	for _, repo := range s.list.Repositories {
		item := repoView{Repo: repo.Repo, Name: repo.Name, Gone: repo.Gone, Mods: []modSummary{}}
		if catalog := s.catalogs[repo.Repo]; catalog != nil {
			if catalog.Checked.After(orZero(view.CheckedAt)) {
				view.CheckedAt = &catalog.Checked
			}
			for _, mod := range catalog.Mods {
				if offer, ok := offers[mod.ID]; !ok || offer.repo.Repo != repo.Repo || shown[mod.ID] {
					continue
				}
				summary := s.summary(status, mod.ID, offers)
				if repo.Gone && summary.InstalledVersion == "" && summary.State != needsRepair {
					continue
				}
				shown[mod.ID] = true
				item.Mods = append(item.Mods, summary)
			}
		}
		// Installed mods that the author took out of the catalog.
		for _, mod := range status.Mods {
			if !shown[mod.ID] && !hiddenDependency(mod) && strings.EqualFold(mod.Repository, repo.Repo) {
				shown[mod.ID] = true
				item.Mods = append(item.Mods, s.summary(status, mod.ID, offers))
			}
		}
		view.Repositories = append(view.Repositories, item)
	}
	for _, mod := range status.Mods {
		if !shown[mod.ID] && !hiddenDependency(mod) {
			shown[mod.ID] = true
			view.Orphans = append(view.Orphans, s.summary(status, mod.ID, offers))
		}
	}
	if status.Interrupted != nil && !shown[status.Interrupted.Mod] {
		// Something has to offer the repair, whatever is known about the mod.
		view.Orphans = append(view.Orphans, s.summary(status, interruptedID(status), offers))
	}
	return view, nil
}

func orZero(t *time.Time) time.Time {
	if t == nil {
		return time.Time{}
	}
	return *t
}

// hiddenDependency reports whether a mod is there only for another one, which
// the player sees and which removes it.
func hiddenDependency(mod client.InstalledMod) bool {
	return mod.Dependency && len(mod.NeededBy) > 0 && mod.State == client.FilesOK
}

// unnamedChange stands for the mod of an interrupted change that is not known.
const unnamedChange = "Motor Town"

func interruptedID(status *client.Status) string {
	return cmp.Or(status.Interrupted.Mod, unnamedChange)
}

// unknownVersion stands for that of a mod whose record was lost.
const unknownVersion = "?"

// summary describes one mod, also one that no repository offers. The caller
// holds mu.
func (s *Service) summary(status *client.Status, id string, offers map[string]offer) modSummary {
	have, isInstalled := status.Mod(id)
	result := modSummary{ID: id, Repo: strings.ToLower(have.Repository), Name: id, Version: have.Version, State: notInstalled, GameChanged: have.GameChanged}
	mod, offered := offers[id]
	if !offered {
		mod = s.orphanEntry(have)
	}
	if mod.catalog != nil {
		result.Repo = mod.repo.Repo
		result.Name = mod.mod.Name
		result.Summary = localized{mod.mod.Summary, mod.mod.Translations["pl"].Summary}
		result.Version = mod.mod.Release.Version
		result.Icon = imagePath(mod.repo.Repo, mod.mod, mod.mod.Icon)
		if len(mod.mod.Screenshots) > 0 {
			result.Cover = imagePath(mod.repo.Repo, mod.mod, mod.mod.Screenshots[0].File)
		}
	}
	newest := offered && !mod.repo.Gone
	if known, ok := s.decisions.Blocks[id]; ok && offered && known.Version == mod.mod.Release.Version && known.Repo == mod.repo.Repo {
		result.Block = &blockView{Kind: known.Kind, Version: known.Version, ReleaseURL: releaseURL(known.Repo, known.Tag)}
	}
	if isInstalled {
		result.State = installed
		result.InstalledVersion = have.Version
		if have.Version == "" {
			result.InstalledVersion = unknownVersion
		}
		if !newest {
			result.Version = result.InstalledVersion
		} else if result.Block == nil && isNewer(result.Version, have.Version) {
			result.State = updateAvailable
		}
	} else if result.Block != nil {
		result.State = blockedMod
	}
	if broken(status, id) {
		result.State = needsRepair
		result.GameChanged = false
	}
	return result
}

// orphanEntry finds the saved catalog of the repository that a mod came from.
func (s *Service) orphanEntry(have client.InstalledMod) offer {
	repo := strings.ToLower(have.Repository)
	if repo == "" {
		return offer{}
	}
	catalog, known := s.catalogs[repo]
	if !known {
		// Remember a missing one too, so that the disk is read once.
		if catalog = s.loadSaved(repo); catalog == nil {
			s.catalogs[repo] = nil
		}
	}
	if catalog == nil {
		return offer{}
	}
	mod, ok := catalog.Find(have.ID)
	if !ok {
		return offer{}
	}
	return offer{repository{Repo: repo, Name: catalog.Name}, catalog, mod}
}

// broken reports whether a player has to repair the mod before the next game.
func broken(status *client.Status, id string) bool {
	if status.Interrupted != nil && interruptedID(status) == id {
		return true
	}
	have, ok := status.Mod(id)
	if !ok {
		return false
	}
	// Without the loader no mod runs. Repairing any of them restores it.
	loader := slices.ContainsFunc(status.Loader.Files, func(f client.FileChange) bool { return f.Kind != client.FileAdded })
	return loader || have.State != client.FilesOK
}

func isNewer(a, b string) bool {
	x, errX := semver.StrictNewVersion(a)
	y, errY := semver.StrictNewVersion(b)
	return errX == nil && errY == nil && x.GreaterThan(y)
}

func releaseURL(repo, tag string) string {
	return "https://github.com/" + repo + "/releases/tag/" + tag
}

// details may download the changelog.
func (s *Service) details(ctx context.Context, id string) (*modDetails, error) {
	status, err := s.gameStatus(ctx)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	offers := s.offers(status)
	entry, offered := offers[id]
	have, isInstalled := status.Mod(id)
	if !offered {
		if !isInstalled {
			s.mu.Unlock()
			return nil, refuse(http.StatusNotFound, "notFound")
		}
		entry = s.orphanEntry(have)
	}
	mod := entry.mod
	result := &modDetails{
		modSummary: s.summary(status, id, offers), Homepage: mod.Homepage,
		Description:  localized{mod.Description, mod.Translations["pl"].Description},
		Changes:      localizedList{list(mod.Changes), mod.Translations["pl"].Changes},
		Screenshots:  []screenshot{},
		TestedBuilds: newestFirst(mod.TestedBuilds),
	}
	if result.Homepage == "" && entry.catalog != nil {
		result.Homepage = entry.catalog.Homepage
	}
	captions := mod.Translations["pl"].Captions
	for i, shot := range mod.Screenshots {
		caption := localized{EN: shot.Caption}
		if i < len(captions) {
			caption.PL = captions[i]
		}
		result.Screenshots = append(result.Screenshots, screenshot{*imagePath(entry.repo.Repo, mod, shot.File), caption})
	}
	info := s.decisions.Releases[id]
	if info != nil && (info.Version != result.Version || !strings.EqualFold(info.Provenance.Repository, result.Repo)) {
		info = nil
	}
	result.Provenance = s.provenance(result, info, have)
	if info != nil {
		result.NativeCode = &info.HasDLL
		result.TestedBuilds = newestFirst(info.TestedBuilds)
	}
	s.mu.Unlock()
	if entry.catalog != nil {
		result.Versions = s.versions(ctx, entry)
	} else {
		result.Versions = []versionInfo{{Version: result.Version, Notes: []string{}}}
	}
	return result, nil
}

// provenance says only what was checked about the shown version. The caller
// holds mu.
func (s *Service) provenance(mod *modDetails, info *client.ReleaseInfo, have client.InstalledMod) provenance {
	result := provenance{Status: "notChecked"}
	if s.offline {
		result.Status = "offline"
	}
	if mod.Block != nil && (mod.Block.Kind == "attestationMissing" || mod.Block.Kind == "attestationInvalid") {
		result.Status = "rejected"
		return result
	}
	if info == nil || mod.Block != nil {
		return result
	}
	scan := &scanInfo{Status: string(info.Scan.State), Flagged: len(info.Scan.Findings), Total: info.Scan.Engines, URL: info.Scan.Link}
	if !info.Scan.ScannedAt.IsZero() {
		scan.Date = info.Scan.ScannedAt.UTC().Format(time.DateOnly)
	}
	return provenance{
		Status: "verified", VirusTotal: scan,
		Accepted:  info.Scan.State != client.ScanClean && have.Version == info.Version && have.SHA256 == info.SHA256,
		Technical: &technical{ID: info.Mod, Tag: info.Tag, SHA256: info.SHA256, Commit: info.Provenance.SourceCommit},
	}
}

func list(texts []string) []string {
	if texts == nil {
		return []string{}
	}
	return texts
}

// versions lists the releases, with the notes of the changelog if it is there.
func (s *Service) versions(ctx context.Context, entry offer) []versionInfo {
	mod := entry.mod
	plain := []versionInfo{{Version: mod.Release.Version, Notes: []string{}}}
	for _, old := range mod.Previous {
		plain = append(plain, versionInfo{Version: old.Version, Notes: []string{}})
	}
	if mod.Changelog == "" {
		return plain
	}
	key := imageID(entry.repo.Repo, mod.Release.Version, mod.Changelog)
	s.mu.Lock()
	notes, known := s.notes[key]
	s.mu.Unlock()
	if !known {
		// The page waits for this, so it does not wait long.
		ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
		defer cancel()
		file, err := s.federation.CatalogFile(ctx, entry.repo.Repo, mod.Changelog)
		if err != nil {
			return plain
		}
		notes = parseChangelog(string(file.Data), mod.Release.Version)
		s.mu.Lock()
		s.notes[key] = notes
		s.mu.Unlock()
	}
	for _, release := range plain {
		if !slices.ContainsFunc(notes, func(v versionInfo) bool { return v.Version == release.Version }) {
			notes = append(slices.Clone(notes), release)
		}
	}
	notes = slices.Clone(notes)
	slices.SortStableFunc(notes, func(a, b versionInfo) int {
		switch {
		case isNewer(a.Version, b.Version):
			return -1
		case isNewer(b.Version, a.Version):
			return 1
		}
		return 0
	})
	return notes
}

var changelogHeading = regexp.MustCompile(`^##\s+\[?v?(\d+\.\d+\.\d+[^\s\]]*)\]?(?:\s+-\s+(\d{4}-\d{2}-\d{2}))?\s*$`)

// parseChangelog reads the points below "## 1.4.0 - 2026-12-21" headings, up to
// the newest version that the catalog offers.
func parseChangelog(text, newest string) []versionInfo {
	var result []versionInfo
	open := false
	for line := range strings.Lines(text) {
		line = strings.TrimSpace(line)
		if strings.HasPrefix(line, "## ") || strings.HasPrefix(line, "# ") {
			match := changelogHeading.FindStringSubmatch(line)
			open = match != nil && !isNewer(match[1], newest) && len(result) < 50
			if open {
				result = append(result, versionInfo{Version: match[1], Date: match[2], Notes: []string{}})
			}
			continue
		}
		if note, ok := strings.CutPrefix(line, "- "); open && ok {
			last := &result[len(result)-1]
			last.Notes = append(last.Notes, note)
		}
	}
	return result
}
