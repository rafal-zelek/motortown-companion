package mods

import (
	"cmp"
	"errors"
	"log"
	"net/http"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"

	"github.com/rafal-zelek/motortown-mod-federation/client"
)

// playerError is a failure whose text is written for the player.
type playerError struct{ text string }

func (e *playerError) Error() string { return e.text }

// hardKinds are the releases that can never be installed. Another repository
// under a known name counts as a wrong attestation: it says that somebody else
// published the file.
var hardKinds = map[client.Kind]string{
	client.KindAttestationMissing: "attestationMissing",
	client.KindAttestationInvalid: "attestationInvalid",
	client.KindRepositoryChanged:  "attestationInvalid",
	client.KindCatalogMismatch:    "catalogMismatch",
	client.KindReleaseReplaced:    "releaseReplaced",
}

// failures are the reasons that end an operation. A kind that is neither here
// nor a blocker of the contract shows Federation's own text.
var failures = map[client.Kind]string{
	client.KindModConflict:      "This mod does not fit together with another one that is installed.",
	client.KindManagedElsewhere: "Another program manages the mods in the game folder. Remove them there first.",
	client.KindNotGameFolder:    "The game folder does not contain Motor Town. Check the installation in Steam.",
	client.KindIncompatible:     "This version of the mod does not run on your game. Wait for an update of the mod.",
	client.KindInvalid:          "The release has an error that only the author can fix.",
	client.KindNotInstalled:     "The mod is not installed.",
	client.KindDowngrade:        "A newer version of the mod is already installed.",
	client.KindStateChanged:     "The game or its mods changed during the check. Try again.",
	client.KindBusy:             "Another program is changing the mods right now. Try again in a moment.",
}

// stop shows why the operation cannot go on. The caller holds mu.
func (s *Service) stop(op *operation, err error) {
	var player *playerError
	if errors.As(err, &player) {
		op.fail("other", player.text, nil)
		return
	}
	var failed *client.Error
	if !errors.As(err, &failed) {
		op.fail("other", err.Error(), nil)
		return
	}
	op.pending = slices.Clone(failed.Blockers)
	if len(op.pending) == 0 {
		op.pending = []client.Blocker{{Kind: failed.Kind, Files: failed.Files}}
	}
	// Nobody is asked to accept something when the rest stops it anyway.
	slices.SortStableFunc(op.pending, func(a, b client.Blocker) int { return cmp.Compare(rank(a), rank(b)) })
	if s.showBlocker(op) {
		// GitHub has no such file: the release is not published, or gone.
		op.view.Blocker.Missing = failed.Kind == client.KindDownloadFailed && failed.HTTPStatus == http.StatusNotFound
		return
	}
	first := op.pending[0]
	if first.Kind == client.KindChangedFiles {
		op.fail("modifiedFiles", "", first.Files)
		return
	}
	text := failures[first.Kind]
	if text == "" {
		text = failed.Error()
	}
	if len(first.Mods) > 0 {
		text += " (" + strings.Join(append([]string{first.Mod}, first.Mods...), ", ") + ")"
	}
	if first.Owner != "" {
		text += " (" + first.Owner + ")"
	}
	op.fail("other", text, first.Files)
}

func rank(b client.Blocker) int {
	if b.Waivable() {
		return 1
	}
	return 0
}

func (op *operation) fail(reason, message string, files []string) {
	op.pending, op.files = nil, files
	op.view.State, op.view.Blocker = opFailed, nil
	op.view.Error = &operationError{Reason: reason, Message: message, Paths: op.shown(files)}
}

// shown are the files as the player finds them.
func (op *operation) shown(files []string) []string {
	result := []string{}
	for _, file := range files {
		if name := filepath.FromSlash(file); filepath.IsLocal(name) {
			file = filepath.Join("…", filepath.Base(op.root), name)
		}
		result = append(result, file)
	}
	return result
}

// showBlocker shows the first pending blocker at the step of the contract. It
// returns false if the contract has none for it. The caller holds mu.
func (s *Service) showBlocker(op *operation) bool {
	blocker := op.pending[0]
	view := &blockerView{}
	at := stepCheck
	switch blocker.Kind {
	case client.KindGameRunning:
		running := true
		view.Kind, view.Running = "gameRunning", &running
	case client.KindForeignLoader:
		paths := op.shown(blocker.Files)
		view.Kind, view.Paths = "foreignLoader", &paths
	case client.KindUnknownBuild:
		build, tested := "", newestFirst(blocker.TestedBuilds)
		view.Kind, view.Build, view.TestedBuilds, view.Digest = "unknownBuild", &build, &tested, blocker.GameSHA256
	case client.KindOffline:
		at, view.Kind = stepDownload, "offline"
	case client.KindDownloadFailed:
		at, view.Kind = stepDownload, "downloadFailed"
	case client.KindFlagged:
		scan := blocker.Scan
		if scan == nil {
			return false
		}
		at, view.Kind, view.Digest, view.ReportURL = stepVerify, "flagged", blocker.SHA256, scan.Link
		count, found := len(scan.Findings), []detection{}
		for _, finding := range scan.Findings {
			found = append(found, detection{finding.Engine, cmp.Or(finding.Result, finding.Category)})
		}
		view.Flagged, view.Total, view.Detections = &count, &scan.Engines, &found
	case client.KindUnscanned:
		at, view.Kind, view.Digest = stepVerify, "unscanned", blocker.SHA256
	case client.KindInterrupted:
		id := cmp.Or(blocker.Mod, unnamedChange)
		at, view.Kind, view.ModID = stepInstall, "interrupted", &id
	default:
		hard, ok := hardKinds[blocker.Kind]
		if !ok {
			return false
		}
		at, view.Kind, view.ReleaseURL = stepVerify, hard, releaseURL(op.change.Repository, op.change.Tag)
		s.blockRelease(op.change, hard)
	}
	if op.view.Action == actionRepair && at != stepCheck {
		at = stepRepair
	}
	op.files = blocker.Files
	op.view.State, op.view.Step, op.view.Blocker, op.view.Cancellable = opBlocked, at, view, true
	return true
}

// blockRelease remembers that this version can never be installed. The caller
// holds mu.
func (s *Service) blockRelease(change client.Change, kind string) {
	known := block{Repo: strings.ToLower(change.Repository), Version: change.Version, Tag: change.Tag, Kind: kind}
	if err := s.saveDecisions(func(d *decisions) { d.Blocks[change.Mod] = known }); err != nil {
		log.Print("mods: ", err)
	}
}

var digits = regexp.MustCompile(`\d+`)

// newestFirst sorts builds such as 0.7.21-B1194.
func newestFirst(builds []string) []string {
	numbers := func(build string) (result []int) {
		for _, text := range digits.FindAllString(build, -1) {
			n, _ := strconv.Atoi(text)
			result = append(result, n)
		}
		return result
	}
	sorted := append([]string{}, builds...)
	slices.SortStableFunc(sorted, func(a, b string) int { return slices.Compare(numbers(b), numbers(a)) })
	return sorted
}
