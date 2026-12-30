package mods

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/rafal-zelek/motortown-mod-federation/client"
)

// operation is one install, update, removal or repair. Service.mu guards it.
type operation struct {
	view   operationView
	change client.Change // what is installed, also by a repair
	root   string
	// files are what the last blocker or error is about, as Federation names them.
	files []string
	// pending are the blockers that the player has to answer. The first is shown.
	pending  []client.Blocker
	accepted client.Decisions

	cancel   context.CancelFunc
	finished chan struct{} // closed at the end of the current run
	writing  bool          // the game folder is being changed
}

// The caller holds mu.
func (s *Service) findOperation(id string) *operation {
	for _, op := range s.ops {
		if op.view.ID == id {
			return op
		}
	}
	return nil
}

// openOperation is the one that runs or waits for the player. The caller holds
// mu.
func (s *Service) openOperation() *operation {
	if len(s.ops) == 0 {
		return nil
	}
	op := s.ops[len(s.ops)-1]
	if op.view.State != opRunning && op.view.State != opBlocked {
		return nil
	}
	return op
}

func (s *Service) writing() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	op := s.openOperation()
	return op != nil && op.writing
}

func (s *Service) startOperation(ctx context.Context, request operationRequest) (*operationView, error) {
	slices.Sort(request.ModIDs)
	ids := slices.Compact(request.ModIDs)
	single := request.Action == actionInstall || request.Action == actionUpdate || request.Action == actionRepair
	switch {
	case single && len(ids) == 1 && request.RemoveRepository == "":
	case request.Action == actionRemove && (len(ids) > 0 || request.RemoveRepository != ""):
	default:
		return nil, refuse(http.StatusBadRequest, "badRequest")
	}
	s.forgetStatus()
	status, err := s.gameStatus(ctx)
	if err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	open := s.openOperation()
	if open != nil && open.view.State == opRunning {
		return nil, refuse(http.StatusConflict, "busy")
	}
	offers := s.offers(status)
	op := &operation{view: operationView{ID: newID(), Action: request.Action, Mods: []operationMod{}}}
	for _, id := range ids {
		mod := s.summary(status, id, offers)
		view := operationMod{mod.ID, mod.Repo, mod.Name, mod.Icon, mod.Version, mod.InstalledVersion}
		offer, offered := offers[id]
		if request.Action == actionInstall || request.Action == actionUpdate {
			if !offered || offer.repo.Gone {
				return nil, refuse(http.StatusNotFound, "notFound")
			}
			op.change = s.install(offer)
		} else if mod.InstalledVersion != "" {
			view.Version = mod.InstalledVersion
		} else if status.Interrupted == nil || interruptedID(status) != id {
			return nil, refuse(http.StatusNotFound, "notFound")
		}
		op.view.Mods = append(op.view.Mods, view)
	}
	if request.RemoveRepository != "" {
		repo := s.list.find(request.RemoveRepository)
		if repo == nil {
			return nil, refuse(http.StatusNotFound, "notFound")
		}
		op.view.Repo = repo.Repo
	}
	if open != nil {
		open.view.State, open.view.Blocker = opCancelled, nil
	}
	s.ops = append(s.ops[max(0, len(s.ops)-7):], op)
	s.launch(op)
	view := op.view
	return &view, nil
}

func newID() string {
	var random [12]byte
	rand.Read(random[:])
	return hex.EncodeToString(random[:])
}

// install is the change to the current release of the catalog. The caller holds
// mu.
func (s *Service) install(offer offer) client.Change {
	change := offer.catalog.Install(offer.mod)
	change.RepositoryID = s.list.IDs[offer.repo.Repo]
	return change
}

func (op *operation) waitsForGame() bool {
	return op.view.State == opBlocked && op.view.Blocker.Kind == "gameRunning"
}

func (s *Service) operation(ctx context.Context, id string) (*operationView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	op := s.findOperation(id)
	if op == nil {
		return nil, refuse(http.StatusNotFound, "notFound")
	}
	if op.waitsForGame() {
		s.mu.Unlock()
		status, err := s.gameStatus(ctx)
		s.mu.Lock()
		if err != nil {
			return nil, err
		}
		if op.waitsForGame() {
			op.view.Blocker = &blockerView{Kind: "gameRunning", Running: &status.GameRunning}
		}
	}
	view := op.view
	return &view, nil
}

var (
	errNotAcceptable  = refuse(http.StatusConflict, "notAcceptable")
	errNotCancellable = refuse(http.StatusConflict, "notCancellable")
)

func (s *Service) answerOperation(ctx context.Context, id string, answer operationAnswer) (*operationView, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	op := s.findOperation(id)
	if op == nil {
		return nil, refuse(http.StatusNotFound, "notFound")
	}
	blocked := op.view.State == opBlocked
	switch answer.Answer {
	case "cancel":
		if !op.view.Cancellable || !blocked && op.view.State != opRunning {
			return nil, errNotCancellable
		}
		if blocked {
			op.view.State, op.view.Blocker = opCancelled, nil
			break
		}
		// Federation decides whether this was in time, so wait for its answer.
		op.cancel()
		finished := op.finished
		s.mu.Unlock()
		select {
		case <-finished:
		case <-ctx.Done():
		case <-time.After(5 * time.Second):
		}
		s.mu.Lock()
	case "accept":
		if !blocked || len(op.pending) == 0 || !op.pending[0].Waivable() || answer.Digest == "" || answer.Digest != op.view.Blocker.Digest {
			return nil, errNotAcceptable
		}
		blocker := op.pending[0]
		if blocker.Kind == client.KindUnknownBuild {
			consent := client.BuildDecision{Mod: blocker.Mod, Version: blocker.Version, GameSHA256: blocker.GameSHA256}
			if err := s.saveDecisions(func(d *decisions) { d.Builds = append(d.Builds, consent) }); err != nil {
				return nil, err
			}
		}
		if !op.accepted.Accept(blocker) {
			return nil, errNotAcceptable
		}
		if op.pending = op.pending[1:]; len(op.pending) == 0 {
			s.launch(op)
		} else if !s.showBlocker(op) {
			return nil, errors.New("a blocker that can be accepted has no view")
		}
	case "continue":
		if !blocked || !slices.Contains([]string{"gameRunning", "foreignLoader", "offline", "downloadFailed"}, op.view.Blocker.Kind) {
			return nil, errNotAcceptable
		}
		s.launch(op)
	default:
		return nil, refuse(http.StatusBadRequest, "badRequest")
	}
	view := op.view
	return &view, nil
}

// launch runs the operation from its first step. Downloads are not repeated.
// The caller holds mu.
func (s *Service) launch(op *operation) {
	ctx, cancel := context.WithCancel(context.Background())
	op.cancel, op.finished, op.pending, op.files = cancel, make(chan struct{}), nil, nil
	op.view.State, op.view.Step, op.view.Cancellable = opRunning, stepCheck, true
	op.view.Progress, op.view.Blocker, op.view.Error = nil, nil, nil
	go func() {
		defer cancel()
		err := s.perform(ctx, op)
		s.forgetStatus()
		s.mu.Lock()
		defer s.mu.Unlock()
		op.writing = false
		op.view.Cancellable, op.view.Progress = true, nil
		switch {
		case err == nil:
			op.view.State = opDone
		case ctx.Err() != nil && (client.KindOf(err) == client.KindCanceled || errors.Is(err, context.Canceled)):
			op.view.State = opCancelled
		default:
			log.Printf("mods: %s %s stopped at %s: %v", op.view.Action, op.names(), op.view.Step, err)
			s.stop(op, err)
		}
		close(op.finished)
	}()
}

func (op *operation) names() string {
	var ids []string
	for _, mod := range op.view.Mods {
		ids = append(ids, mod.ID)
	}
	return strings.Join(ids, ", ")
}

// perform does not hold mu. Only it writes to change, root and view.Mods, so it
// reads them, and what never changes, without mu.
func (s *Service) perform(ctx context.Context, op *operation) error {
	if op.view.Action == actionRemove && len(op.view.Mods) == 0 {
		return s.removeRepository(op.view.Repo)
	}
	root, err := s.FindGame()
	if err != nil {
		return &playerError{err.Error()}
	}
	s.mu.Lock()
	op.root = root
	s.mu.Unlock()
	switch op.view.Action {
	case actionRemove:
		return s.remove(ctx, op)
	case actionRepair:
		return s.repair(ctx, op)
	}
	return s.apply(ctx, op)
}

// enter reports the current step. Files of the game change only while writing.
func (s *Service) enter(op *operation, at step, writing bool, received *progress) {
	s.mu.Lock()
	defer s.mu.Unlock()
	op.view.Step, op.view.Cancellable, op.writing, op.view.Progress = at, !writing, writing, received
}

func (s *Service) apply(ctx context.Context, op *operation) error {
	plan, err := s.federation.Plan(ctx, op.root, op.change)
	if err != nil {
		return err
	}
	s.mu.Lock()
	decisions := op.accepted
	decisions.UnknownBuild = append(slices.Clone(decisions.UnknownBuild), s.decisions.Builds...)
	s.mu.Unlock()
	result, err := s.federation.Apply(ctx, plan, decisions, func(p client.Progress) {
		at := step(p.Step)
		if op.view.Action == actionRepair {
			// A repair has only this step, also when it downloads the mod.
			at = stepRepair
		}
		var received *progress
		if p.Step == client.StepDownload && p.Total > 0 {
			received = &progress{p.Done, p.Total}
		}
		s.enter(op, at, p.Step == client.StepInstall, received)
	})
	if err != nil {
		return err
	}
	logKept(op.change.Mod, result.KeptFiles)
	s.mu.Lock()
	defer s.mu.Unlock()
	op.view.Mods = slices.Clone(op.view.Mods)
	op.view.Mods[0].Version = result.Version
	// The mod is installed, whatever happens to these notes about it.
	if err := s.rememberRelease(op.change, result); err != nil {
		log.Print("mods: ", err)
	}
	return nil
}

func logKept(mod string, files []string) {
	if len(files) > 0 {
		log.Printf("mods: %s: files that the player changed stay in the game: %s", mod, strings.Join(files, ", "))
	}
}

// rememberRelease keeps what the release proved. The caller holds mu.
func (s *Service) rememberRelease(change client.Change, result *client.Result) error {
	list := s.list.clone()
	old, repo := strings.ToLower(change.Repository), strings.ToLower(result.Repository)
	if entry := list.find(old); entry != nil && repo != old && list.find(repo) == nil {
		// GitHub renamed the repository.
		entry.Repo = repo
		if catalog := s.catalogs[old]; catalog != nil {
			s.useCatalog(repo, catalog)
		}
	}
	list.IDs[repo] = result.RepositoryID
	return errors.Join(s.saveList(list), s.saveDecisions(func(d *decisions) {
		delete(d.Blocks, result.Mod)
		d.Releases[result.Mod] = result.Release
	}))
}

// folderReady is the check before a removal or a repair.
func (s *Service) folderReady(ctx context.Context, root string) error {
	status, err := s.federation.Status(ctx, root)
	switch {
	case err != nil:
		return err
	case status.Busy:
		return &client.Error{Kind: client.KindBusy}
	case status.GameRunning:
		return &client.Error{Kind: client.KindGameRunning}
	}
	return ctx.Err()
}

func (s *Service) remove(ctx context.Context, op *operation) error {
	if err := s.folderReady(ctx, op.root); err != nil {
		return err
	}
	s.enter(op, stepRemove, true, nil)
	var left []string
	for _, mod := range op.view.Mods {
		left = append(left, mod.ID)
	}
	// A mod that another one needs goes after it, so try again while it helps.
	for len(left) > 0 {
		var conflict error
		var kept []string
		for _, id := range left {
			result, err := s.federation.Remove(ctx, op.root, id)
			switch client.KindOf(err) {
			case "":
				logKept(id, result.KeptFiles)
			case client.KindNotInstalled: // it went with the mod that needed it
			case client.KindModConflict:
				conflict = err
				kept = append(kept, id)
			default:
				return err
			}
		}
		if len(kept) == len(left) {
			return conflict
		}
		left = kept
	}
	if op.view.Repo != "" {
		return s.removeRepository(op.view.Repo)
	}
	return nil
}

func (s *Service) repair(ctx context.Context, op *operation) error {
	if err := s.folderReady(ctx, op.root); err != nil {
		return err
	}
	s.enter(op, stepRepair, true, nil)
	repaired, err := s.federation.Repair(ctx, op.root)
	if err != nil {
		return err
	}
	s.enter(op, stepRepair, false, nil)
	s.forgetStatus()
	id := op.view.Mods[0].ID
	have, isInstalled := repaired.Status.Mod(id)
	if isInstalled && !broken(repaired.Status, id) {
		return nil
	}
	s.mu.Lock()
	offer, offered := s.offers(repaired.Status)[id]
	op.change = client.Change{}
	if have.Version != "" {
		op.change = have.Reinstall()
	} else if offered && !offer.repo.Gone {
		// The interrupted change was the first install, or its record is lost.
		op.change = s.install(offer)
	}
	s.mu.Unlock()
	switch {
	case op.change.Mod != "":
		return s.apply(ctx, op)
	case isInstalled:
		return &playerError{"Companion does not know which version this is, and no repository on your list offers the mod. Remove it, or add its repository."}
	}
	// The first install was undone and nobody offers the mod any more.
	return nil
}
