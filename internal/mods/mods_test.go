package mods

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"maps"
	"math/rand/v2"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/rafal-zelek/motortown-companion/internal/localweb"
	"github.com/rafal-zelek/motortown-mod-federation/client"
)

const (
	token   = "secret"
	author  = "author/mods"
	lights  = "author.lights"
	radio   = "author.radio"
	fileSum = "1111111111111111111111111111111111111111111111111111111111111111"
	gameSum = "2222222222222222222222222222222222222222222222222222222222222222"
	report  = "https://www.virustotal.com/gui/file/" + fileSum
)

// fake is a Federation without files and network.
type fake struct {
	mu       sync.Mutex
	catalogs map[string]*client.Catalog
	saved    map[string]*client.Catalog
	errs     map[string]error
	files    map[string][]byte
	status   client.Status
	planned  []client.Blocker
	// stops are what the next calls of Apply stop at.
	stops     []error
	decisions []client.Decisions
	changes   []client.Change
	conflict  map[string]string // a mod that has to be removed before
	calls     []string
	repaired  *client.Status
	// atDownload and atInstall hold Apply there until they are closed.
	atDownload, atInstall chan struct{}
}

func (f *fake) Catalog(ctx context.Context, repo string) (*client.Catalog, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, "catalog "+repo)
	if err := f.errs[repo]; err != nil {
		return nil, err
	}
	if c := f.catalogs[repo]; c != nil {
		f.saved[repo] = c
		return c, nil
	}
	return nil, &client.Error{Kind: client.KindNotFound}
}

func (f *fake) SavedCatalog(repo string) (*client.Catalog, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if c := f.saved[repo]; c != nil {
		return c, nil
	}
	return nil, &client.Error{Kind: client.KindNotFound}
}

func (f *fake) CatalogFile(_ context.Context, repo, path string) (*client.File, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if data := f.files[path]; data != nil {
		return &client.File{Data: data}, nil
	}
	return nil, &client.Error{Kind: client.KindNotFound}
}

func (f *fake) Status(context.Context, string) (*client.Status, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	status := f.status
	status.Mods = slices.Clone(f.status.Mods)
	return &status, nil
}

func (f *fake) Plan(_ context.Context, root string, change client.Change) (*client.Plan, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	return &client.Plan{Root: root, Change: change, Blockers: f.planned}, nil
}

func (f *fake) Apply(ctx context.Context, plan *client.Plan, d client.Decisions, progress func(client.Progress)) (*client.Result, error) {
	f.mu.Lock()
	f.decisions = append(f.decisions, d)
	f.changes = append(f.changes, plan.Change)
	var stop error
	if len(f.stops) > 0 {
		stop, f.stops = f.stops[0], f.stops[1:]
	}
	f.mu.Unlock()
	progress(client.Progress{Step: client.StepCheck})
	progress(client.Progress{Step: client.StepDownload, Done: 50, Total: 200})
	if f.atDownload != nil {
		select {
		case <-f.atDownload:
		case <-ctx.Done():
			return nil, &client.Error{Kind: client.KindCanceled, Err: ctx.Err()}
		}
	}
	if stop != nil {
		return nil, stop
	}
	progress(client.Progress{Step: client.StepVerify})
	progress(client.Progress{Step: client.StepInstall})
	if f.atInstall != nil {
		<-f.atInstall
	}
	f.mu.Lock()
	defer f.mu.Unlock()
	change := plan.Change
	f.put(client.InstalledMod{ID: change.Mod, Version: change.Version, Repository: change.Repository, RepositoryID: "42", Tag: change.Tag, SHA256: fileSum, State: client.FilesOK})
	return &client.Result{Mod: change.Mod, Version: change.Version, Repository: change.Repository, RepositoryID: "42", Release: &client.ReleaseInfo{
		Mod: change.Mod, Version: change.Version, Tag: change.Tag, SHA256: fileSum, HasDLL: true, TestedBuilds: []string{"0.7.9-B1", "0.7.21-B1194"},
		Provenance: client.Provenance{Repository: change.Repository, SourceCommit: "abc"},
		Scan:       client.Scan{State: client.ScanClean, Engines: 70, Link: report},
	}}, nil
}

func (f *fake) put(mod client.InstalledMod) {
	f.status.Mods = append(slices.DeleteFunc(f.status.Mods, func(m client.InstalledMod) bool { return m.ID == mod.ID }), mod)
}

func (f *fake) Repair(context.Context, string) (*client.RepairResult, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, "repair")
	if f.repaired != nil {
		f.status, f.repaired = *f.repaired, nil
	}
	f.status.Interrupted = nil
	status := f.status
	return &client.RepairResult{Status: &status}, nil
}

func (f *fake) Remove(_ context.Context, _, id string) (*client.RemoveResult, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if first := f.conflict[id]; first != "" {
		if _, there := f.status.Mod(first); there {
			return nil, &client.Error{Kind: client.KindModConflict, Blockers: []client.Blocker{{Kind: client.KindModConflict, Mod: id, Mods: []string{first}}}}
		}
	}
	if _, there := f.status.Mod(id); !there {
		return nil, &client.Error{Kind: client.KindNotInstalled}
	}
	f.status.Mods = slices.DeleteFunc(f.status.Mods, func(m client.InstalledMod) bool { return m.ID == id })
	return &client.RemoveResult{Removed: []string{id}}, nil
}

func (f *fake) with(change func()) {
	f.mu.Lock()
	defer f.mu.Unlock()
	change()
}

func catalogMod(id, version string) client.Mod {
	return client.Mod{
		ID: id, Name: "Name of " + id, Summary: "Short", Description: "Long", Changes: []string{"lights"}, TestedBuilds: []string{"0.7.9-B1", "0.7.21-B1194"},
		Icon: "icon.png", Screenshots: []client.Screenshot{{File: "shot.jpg", Caption: "Night"}}, Changelog: "CHANGELOG.md",
		Release:      client.Release{Version: version, Tag: "v" + version},
		Translations: map[string]client.Translation{"pl": {Summary: "Krótko", Captions: []string{"Noc"}}},
	}
}

type env struct {
	*fake
	t       *testing.T
	service *Service
	control *localweb.Control
	dir     string
	root    string
	noGame  bool
	opened  []string
}

func setup(t *testing.T) *env {
	t.Helper()
	e := &env{t: t, dir: t.TempDir(), root: filepath.Join(t.TempDir(), "Motor Town"), fake: &fake{
		saved: map[string]*client.Catalog{}, errs: map[string]error{}, files: map[string][]byte{}, conflict: map[string]string{},
		catalogs: map[string]*client.Catalog{author: {Repository: author, Name: "Author's mods", Checked: time.Now(), Mods: []client.Mod{catalogMod(lights, "1.2.0"), catalogMod(radio, "2.0.0")}}},
	}}
	if err := os.MkdirAll(filepath.Join(e.root, "MotorTown", "Binaries", "Win64"), 0o755); err != nil {
		t.Fatal(err)
	}
	e.restart()
	return e
}

func (e *env) restart() {
	e.t.Helper()
	service, err := newService(Options{Dir: e.dir,
		FindGame: func() (string, error) {
			if e.noGame {
				return "", errors.New("Motor Town was not found.")
			}
			return e.root, nil
		},
		OpenURL:    func(s string) error { e.opened = append(e.opened, "url "+s); return nil },
		OpenFolder: func(s string) error { e.opened = append(e.opened, "folder "+s); return nil },
	}, e.fake)
	if err != nil {
		e.t.Fatal(err)
	}
	e.use(service)
}

func (e *env) use(service *Service) {
	e.service = service
	e.control, _ = localweb.NewControl(token)
	service.Register(e.control)
}

func (e *env) request(method, path, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(method, path, strings.NewReader(body))
	r.Header.Set(localweb.TokenHeader, token)
	if method == "POST" {
		r.Header.Set("Content-Type", "application/json")
	}
	w := httptest.NewRecorder()
	e.control.ServeHTTP(w, r)
	return w
}

// ask sends a request, checks its status, and reads the answer.
func ask[T any](e *env, status int, method, path string, body any) T {
	e.t.Helper()
	text := ""
	if body != nil {
		raw, _ := json.Marshal(body)
		text = string(raw)
	}
	w := e.request(method, path, text)
	if w.Code != status {
		e.t.Fatalf("%s %s %s: %d %s, want %d", method, path, text, w.Code, w.Body, status)
	}
	var result T
	if w.Body.Len() > 0 {
		if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
			e.t.Fatalf("%s: %v", w.Body, err)
		}
	}
	return result
}

type object = map[string]any

func (e *env) overview() overview {
	e.t.Helper()
	e.service.forgetStatus()
	return ask[overview](e, 200, "GET", "/api/mods", nil)
}

func (e *env) add() {
	e.t.Helper()
	got := ask[map[string]string](e, 200, "POST", "/api/mods/repos", object{"url": "https://github.com/Author/Mods.git"})
	if got["repo"] != author || got["name"] != "Author's mods" {
		e.t.Fatal(got)
	}
}

func (e *env) mod(id string) modSummary {
	e.t.Helper()
	view := e.overview()
	all := view.Orphans
	for _, repo := range view.Repositories {
		all = append(all, repo.Mods...)
	}
	found := slices.IndexFunc(all, func(m modSummary) bool { return m.ID == id })
	if found < 0 {
		e.t.Fatalf("no %s in %+v", id, view)
	}
	return all[found]
}

func (e *env) start(do action, ids ...string) operationView {
	e.t.Helper()
	return ask[operationView](e, 201, "POST", "/api/mods/operations", object{"action": do, "modIds": ids})
}

func (e *env) answer(op operationView, answer, digest string) operationView {
	e.t.Helper()
	return ask[operationView](e, 200, "POST", "/api/mods/operations/"+op.ID+"/answer", object{"answer": answer, "digest": digest})
}

func (e *env) refused(op operationView, answer, digest string) {
	e.t.Helper()
	ask[apiError](e, 409, "POST", "/api/mods/operations/"+op.ID+"/answer", object{"answer": answer, "digest": digest})
}

func (e *env) wait(op operationView, until func(operationView) bool) operationView {
	e.t.Helper()
	for range 500 {
		if op = ask[operationView](e, 200, "GET", "/api/mods/operations/"+op.ID, nil); until(op) {
			return op
		}
		time.Sleep(5 * time.Millisecond)
	}
	e.t.Fatalf("operation stays at %+v", op)
	return op
}

func (e *env) finish(op operationView, want opState) operationView {
	e.t.Helper()
	op = e.wait(op, func(o operationView) bool { return o.State != opRunning })
	if op.State != want {
		e.t.Fatalf("%s %+v %+v, want %s", op.State, op.Blocker, op.Error, want)
	}
	return op
}

func stopAt(blockers ...client.Blocker) error {
	return &client.Error{Kind: blockers[0].Kind, Blockers: blockers}
}

func TestOverviewIsLocal(t *testing.T) {
	e := setup(t)
	view := e.overview()
	if len(view.Repositories) != 1 || view.Repositories[0].Repo != companionRepo || view.GPSModID != gpsModID || view.CheckedAt != nil || view.OperationID != nil || view.NoticeAccepted {
		t.Fatalf("%+v", view)
	}
	e.add()
	e.noGame = true
	view = e.overview()
	if len(view.Repositories) != 2 || len(view.Repositories[1].Mods) != 2 || view.CheckedAt == nil {
		t.Fatalf("%+v", view)
	}
	if mod := view.Repositories[1].Mods[0]; mod.State != notInstalled || mod.Version != "1.2.0" || mod.Summary.PL != "Krótko" || !strings.HasPrefix(*mod.Icon, "/api/mods/images/") {
		t.Fatalf("%+v", mod)
	}
	if want := []string{"catalog " + author}; !slices.Equal(e.calls, want) {
		t.Fatal(e.calls)
	}
	if raw := e.request("GET", "/api/mods", "").Body.String(); strings.Contains(raw, "null") && !strings.Contains(raw, `"operationId":null`) || !strings.Contains(raw, `"orphans":[]`) {
		t.Fatal(raw)
	}
}

func TestNoticeAndListSurviveRestart(t *testing.T) {
	e := setup(t)
	e.add()
	ask[any](e, 204, "POST", "/api/mods/notice", object{})
	e.restart()
	if view := e.overview(); !view.NoticeAccepted || len(view.Repositories) != 2 || len(view.Repositories[1].Mods) != 2 {
		t.Fatalf("%+v", view)
	}
	// A player who removed Companion's repository does not get it back.
	ask[overview](e, 200, "DELETE", "/api/mods/repos/"+companionRepo, nil)
	e.restart()
	if view := e.overview(); len(view.Repositories) != 1 {
		t.Fatalf("%+v", view)
	}
}

func TestDamagedListIsKeptAside(t *testing.T) {
	e := setup(t)
	path := filepath.Join(e.dir, "repositories.json")
	os.WriteFile(path, []byte("{"), 0o600)
	e.restart()
	if len(e.overview().Repositories) != 1 {
		t.Fatal("no default list")
	}
	if _, err := os.Stat(path + ".corrupt"); err != nil {
		t.Fatal(err)
	}
}

func TestAddRepositoryErrors(t *testing.T) {
	e := setup(t)
	e.add()
	for i, kind := range []client.Kind{client.KindServerOnly, client.KindInvalid, client.KindTooNew, client.KindOffline, client.KindNotFound} {
		e.errs["a/b"] = &client.Error{Kind: kind}
		want := []string{"serverOnly", "badCatalog", "newerCatalog", "offline", "notFound"}[i]
		if got := ask[apiError](e, 422, "POST", "/api/mods/repos", object{"url": "github.com/a/b"}); got.Code != want {
			t.Errorf("%s: %s", kind, got.Code)
		}
	}
	for link, want := range map[string]string{"https://example.com/a/b": "invalid", "": "invalid", "github.com/AUTHOR/mods/tree/main": "duplicate"} {
		if got := ask[apiError](e, 422, "POST", "/api/mods/repos", object{"url": link}); got.Code != want {
			t.Errorf("%q: %s", link, got.Code)
		}
	}
	e.errs["a/b"] = &client.Error{Kind: client.KindFailed, Err: errors.New("disk full")}
	if got := ask[apiError](e, 500, "POST", "/api/mods/repos", object{"url": "a/b"}); got.Message == "" {
		t.Error("an unknown failure has no text")
	}
	if len(e.overview().Repositories) != 2 {
		t.Error("a failed add was saved")
	}
}

func TestCancelledAddSavesNothing(t *testing.T) {
	e := setup(t)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, _, err := e.service.addRepository(ctx, author); err == nil {
		t.Fatal("added")
	}
	if len(e.overview().Repositories) != 1 {
		t.Fatal("saved")
	}
}

func TestCheck(t *testing.T) {
	e := setup(t)
	e.add()
	e.with(func() { e.errs[author] = &client.Error{Kind: client.KindOffline} })
	before := len(e.calls)
	ask[overview](e, 200, "POST", "/api/mods/check", object{"force": false})
	if slices.Contains(e.calls[before:], "catalog "+author) {
		t.Fatal("checked again within the hour")
	}
	view := ask[overview](e, 200, "POST", "/api/mods/check", object{"force": true})
	if !view.Offline || len(view.Repositories[1].Mods) != 2 || view.Repositories[1].Gone || !view.Repositories[0].Gone {
		t.Fatalf("%+v", view)
	}
	e.with(func() { e.errs[author] = &client.Error{Kind: client.KindNotFound} })
	view = ask[overview](e, 200, "POST", "/api/mods/check", object{"force": true})
	if view.Offline || !view.Repositories[1].Gone || len(view.Repositories[1].Mods) != 0 {
		t.Fatalf("%+v", view)
	}
	e.with(func() { delete(e.errs, author) })
	if view = ask[overview](e, 200, "POST", "/api/mods/check", object{"force": true}); view.Repositories[1].Gone {
		t.Fatal("still gone")
	}
}

func TestInstall(t *testing.T) {
	e := setup(t)
	e.add()
	e.atDownload, e.atInstall = make(chan struct{}), make(chan struct{})
	op := e.start(actionInstall, lights)
	if op.Action != actionInstall || op.Mods[0].Version != "1.2.0" || op.Mods[0].Name == "" || op.Mods[0].Repo != author {
		t.Fatalf("%+v", op)
	}
	got := e.wait(op, func(o operationView) bool { return o.Progress != nil })
	if got.Step != stepDownload || *got.Progress != (progress{50, 200}) || !got.Cancellable {
		t.Fatalf("%+v", got)
	}
	if view := e.overview(); view.OperationID == nil || *view.OperationID != op.ID {
		t.Fatal("a reloaded page would lose the operation")
	}
	if got := ask[apiError](e, 409, "POST", "/api/mods/operations", object{"action": "install", "modIds": []string{radio}}); got.Code != "busy" {
		t.Fatal(got)
	}
	close(e.atDownload)
	got = e.wait(op, func(o operationView) bool { return o.Step == stepInstall })
	if got.Cancellable || got.Progress != nil {
		t.Fatalf("%+v", got)
	}
	if got := ask[apiError](e, 409, "POST", "/api/mods/operations/"+op.ID+"/answer", object{"answer": "cancel"}); got.Code != "notCancellable" {
		t.Fatal(got)
	}
	close(e.atInstall)
	e.finish(op, opDone)
	if mod := e.mod(lights); mod.State != installed || mod.InstalledVersion != "1.2.0" {
		t.Fatalf("%+v", mod)
	}
	if e.overview().OperationID != nil {
		t.Fatal("finished operation is open")
	}

	e.files["CHANGELOG.md"] = []byte("# Changes\n\n## 1.3.0 - 2026-12-01\n- Later\n\n## 1.2.0 - 2026-11-01\n- Brighter\n- Faster\n\n## Notes\n- No\n\n## 1.1.0\n- Old\n")
	details := ask[modDetails](e, 200, "GET", "/api/mods/items/"+lights, nil)
	if details.NativeCode == nil || !*details.NativeCode || details.Provenance.Status != "verified" || details.Provenance.Technical.SHA256 != fileSum || details.Provenance.VirusTotal.Total != 70 ||
		details.TestedBuilds[0] != "0.7.21-B1194" || details.Screenshots[0].Caption != (localized{"Night", "Noc"}) {
		t.Fatalf("%+v", details)
	}
	if v := details.Versions; len(v) != 2 || v[0].Version != "1.2.0" || v[0].Date != "2026-11-01" || !slices.Equal(v[0].Notes, []string{"Brighter", "Faster"}) || v[1].Version != "1.1.0" {
		t.Fatalf("%+v", v)
	}
	// Later installs prove that it is still the same repository.
	e.atDownload, e.atInstall = nil, nil
	e.restart()
	e.finish(e.start(actionInstall, radio), opDone)
	if last := e.changes[len(e.changes)-1]; last.RepositoryID != "42" {
		t.Fatalf("%+v", last)
	}
	if ask[modDetails](e, 200, "GET", "/api/mods/items/"+lights, nil).Provenance.Status != "verified" {
		t.Fatal("the proof is lost after a restart")
	}
}

func TestDetailsBeforeInstall(t *testing.T) {
	e := setup(t)
	e.add()
	details := ask[modDetails](e, 200, "GET", "/api/mods/items/"+lights, nil)
	if details.NativeCode != nil || details.Provenance.Status != "notChecked" || details.Provenance.Technical != nil || len(details.Versions) != 1 {
		t.Fatalf("%+v", details)
	}
	ask[apiError](e, 404, "GET", "/api/mods/items/nobody.nothing", nil)
}

func TestCancelBeforeInstall(t *testing.T) {
	e := setup(t)
	e.add()
	e.atDownload = make(chan struct{})
	op := e.start(actionInstall, lights)
	e.wait(op, func(o operationView) bool { return o.Step == stepDownload })
	if got := e.answer(op, "cancel", ""); got.State != opCancelled {
		t.Fatalf("%+v", got)
	}
	if e.mod(lights).State != notInstalled {
		t.Fatal("installed")
	}
	e.refused(op, "cancel", "")
}

// TestHardBlockers: nothing the page sends installs a release that failed a check.
func TestHardBlockers(t *testing.T) {
	for kind, want := range hardKinds {
		t.Run(string(kind), func(t *testing.T) {
			e := setup(t)
			e.add()
			e.stops = []error{stopAt(client.Blocker{Kind: client.KindUnscanned, SHA256: fileSum}, client.Blocker{Kind: kind})}
			op := e.finish(e.start(actionInstall, lights), opBlocked)
			if op.Step != stepVerify || op.Blocker.Kind != want || op.Blocker.ReleaseURL != "https://github.com/author/mods/releases/tag/v1.2.0" || op.Blocker.Digest != "" {
				t.Fatalf("%+v", op.Blocker)
			}
			for _, digest := range []string{"", fileSum, gameSum} {
				if got := ask[apiError](e, 409, "POST", "/api/mods/operations/"+op.ID+"/answer", object{"answer": "accept", "digest": digest}); got.Code != "notAcceptable" {
					t.Fatal(got)
				}
			}
			e.refused(op, "continue", "")
			if len(e.changes) != 1 {
				t.Fatal("tried again")
			}
			e.answer(op, "cancel", "")
			e.restart()
			if mod := e.mod(lights); mod.State != blockedMod || mod.Block == nil || mod.Block.Kind != want {
				t.Fatalf("%+v", mod)
			}
			if status := ask[modDetails](e, 200, "GET", "/api/mods/items/"+lights, nil).Provenance.Status; (status == "rejected") != strings.HasPrefix(want, "attestation") {
				t.Fatal(status)
			}
			e.with(func() { e.catalogs[author].Mods[0].Release = client.Release{Version: "1.2.1", Tag: "v1.2.1"} })
			if mod := e.mod(lights); mod.State != notInstalled || mod.Block != nil {
				t.Fatalf("a new version is still blocked: %+v", mod)
			}
		})
	}
}

func TestBlockedUpdateLeavesTheOldVersion(t *testing.T) {
	e := setup(t)
	e.add()
	e.put(client.InstalledMod{ID: lights, Version: "1.1.0", Repository: "Author/Mods", State: client.FilesOK, GameChanged: true})
	if mod := e.mod(lights); mod.State != updateAvailable || !mod.GameChanged {
		t.Fatalf("%+v", mod)
	}
	e.stops = []error{stopAt(client.Blocker{Kind: client.KindAttestationMissing})}
	e.finish(e.start(actionUpdate, lights), opBlocked)
	if mod := e.mod(lights); mod.State != installed || mod.Block == nil {
		t.Fatalf("%+v", mod)
	}
}

func TestAcceptableBlockers(t *testing.T) {
	flagged := client.Blocker{Kind: client.KindFlagged, Mod: lights, Version: "1.2.0", SHA256: fileSum, Scan: &client.Scan{
		State: client.ScanFlagged, Engines: 70, Link: report, Fingerprint: "f", Findings: []client.Finding{{Engine: "Eng", Result: "Trojan"}, {Engine: "Two", Category: "suspicious"}},
	}}
	unscanned := client.Blocker{Kind: client.KindUnscanned, Mod: lights, Version: "1.2.0", SHA256: fileSum}
	build := client.Blocker{Kind: client.KindUnknownBuild, Mod: lights, Version: "1.2.0", GameSHA256: gameSum, TestedBuilds: []string{"0.7.9-B1", "0.7.21-B1194"}}

	for _, tc := range []struct {
		blocker      client.Blocker
		kind, digest string
		step         step
	}{{flagged, "flagged", fileSum, stepVerify}, {unscanned, "unscanned", fileSum, stepVerify}, {build, "unknownBuild", gameSum, stepCheck}} {
		t.Run(tc.kind, func(t *testing.T) {
			e := setup(t)
			e.add()
			e.stops = []error{stopAt(tc.blocker)}
			op := e.finish(e.start(actionInstall, lights), opBlocked)
			if op.Blocker.Kind != tc.kind || op.Blocker.Digest != tc.digest || op.Step != tc.step {
				t.Fatalf("%+v", op)
			}
			switch tc.kind {
			case "flagged":
				if b := op.Blocker; *b.Flagged != 2 || *b.Total != 70 || b.ReportURL != report || !slices.Equal(*b.Detections, []detection{{"Eng", "Trojan"}, {"Two", "suspicious"}}) {
					t.Fatalf("%+v", b)
				}
			case "unknownBuild":
				if (*op.Blocker.TestedBuilds)[0] != "0.7.21-B1194" {
					t.Fatal(*op.Blocker.TestedBuilds)
				}
			}
			e.refused(op, "accept", strings.Repeat("3", 64))
			e.refused(op, "accept", "")
			e.refused(op, "continue", "")
			e.answer(op, "accept", tc.digest)
			e.finish(op, opDone)
			last := e.decisions[len(e.decisions)-1]
			if len(last.Flagged)+len(last.Unscanned)+len(last.UnknownBuild) == 0 {
				t.Fatal("the decision did not reach Federation")
			}
		})
	}

	t.Run("two in a row", func(t *testing.T) {
		e := setup(t)
		e.add()
		e.stops = []error{stopAt(build, flagged)}
		op := e.finish(e.start(actionInstall, lights), opBlocked)
		op = e.answer(op, "accept", gameSum)
		if op.State != opBlocked || op.Blocker.Kind != "flagged" || len(e.changes) != 1 {
			t.Fatalf("%+v", op)
		}
		e.answer(op, "accept", fileSum)
		e.finish(op, opDone)
		// The consent for this version and this game is asked once.
		e.restart()
		e.finish(e.start(actionInstall, lights), opDone)
		if want := (client.BuildDecision{Mod: lights, Version: "1.2.0", GameSHA256: gameSum}); !slices.Contains(e.decisions[2].UnknownBuild, want) || len(e.decisions[2].Flagged) != 0 {
			t.Fatalf("%+v", e.decisions[2])
		}
	})
}

func TestBlockersToTryAgain(t *testing.T) {
	loader := "MotorTown/Binaries/Win64/dwmapi.dll"
	for _, tc := range []struct {
		err  error
		kind string
		step step
	}{
		{&client.Error{Kind: client.KindOffline, Host: "github.com"}, "offline", stepDownload},
		{&client.Error{Kind: client.KindDownloadFailed, HTTPStatus: 404}, "downloadFailed", stepDownload},
		{stopAt(client.Blocker{Kind: client.KindForeignLoader, Files: []string{loader}}), "foreignLoader", stepCheck},
	} {
		t.Run(tc.kind, func(t *testing.T) {
			e := setup(t)
			e.add()
			e.stops = []error{tc.err}
			op := e.finish(e.start(actionInstall, lights), opBlocked)
			if op.Blocker.Kind != tc.kind || op.Step != tc.step || !op.Cancellable {
				t.Fatalf("%+v", op)
			}
			if tc.kind == "foreignLoader" {
				if want := filepath.Join("…", "Motor Town", filepath.FromSlash(loader)); (*op.Blocker.Paths)[0] != want {
					t.Fatal(*op.Blocker.Paths)
				}
				ask[any](e, 204, "POST", "/api/mods/open", object{"operationId": op.ID})
				if want := "folder " + filepath.Join(e.root, "MotorTown", "Binaries", "Win64"); !slices.Equal(e.opened, []string{want}) {
					t.Fatal(e.opened)
				}
			}
			e.refused(op, "accept", "x")
			e.answer(op, "continue", "")
			e.finish(op, opDone)
		})
	}
}

// A catalog can name a release that is not published, which is no broken
// download.
func TestMissingRelease(t *testing.T) {
	for status, missing := range map[int]bool{404: true, 502: false} {
		e := setup(t)
		e.add()
		e.stops = []error{&client.Error{Kind: client.KindDownloadFailed, HTTPStatus: status}}
		op := e.finish(e.start(actionInstall, lights), opBlocked)
		if op.Blocker.Kind != "downloadFailed" || op.Blocker.Missing != missing {
			t.Fatalf("%d: %+v", status, op.Blocker)
		}
	}
}

func TestGameRunning(t *testing.T) {
	running := client.Blocker{Kind: client.KindGameRunning}
	for _, do := range []action{actionInstall, actionRemove, actionRepair} {
		t.Run(string(do), func(t *testing.T) {
			e := setup(t)
			e.add()
			if do != actionInstall {
				e.put(client.InstalledMod{ID: lights, Version: "1.2.0", Repository: author, State: client.FilesOK})
			}
			e.stops = []error{stopAt(running)}
			e.status.GameRunning = true
			if !e.overview().Game.Running {
				t.Fatal("the overview does not say that the game runs")
			}
			op := e.finish(e.start(do, lights), opBlocked)
			if op.Blocker.Kind != "gameRunning" || !*op.Blocker.Running || op.Step != stepCheck {
				t.Fatalf("%+v", op)
			}
			e.with(func() { e.status.GameRunning = false })
			op = e.wait(op, func(o operationView) bool { return !*o.Blocker.Running })
			if op.State != opBlocked {
				t.Fatal("went on by itself")
			}
			e.answer(op, "continue", "")
			e.finish(op, opDone)
		})
	}
}

func TestFailures(t *testing.T) {
	all := []client.Kind{
		client.KindModConflict, client.KindManagedElsewhere, client.KindNotGameFolder, client.KindIncompatible, client.KindInvalid, client.KindNotInstalled,
		client.KindDowngrade, client.KindStateChanged, client.KindBusy, client.KindFailed, client.KindCanceled, client.KindInvalidLink, client.KindNotFound, client.KindTooNew, client.KindServerOnly, "a kind of a later version",
	}
	for _, kind := range all {
		e := setup(t)
		e.add()
		e.stops = []error{&client.Error{Kind: kind, Files: []string{"MotorTown/x"}}}
		op := e.finish(e.start(actionInstall, lights), opFailed)
		if op.Error.Reason != "other" || op.Error.Message == "" || len(op.Error.Paths) != 1 || op.Blocker != nil {
			t.Errorf("%s: %+v", kind, op.Error)
		}
	}
	e := setup(t)
	e.add()
	e.stops = []error{stopAt(client.Blocker{Kind: client.KindChangedFiles, Files: []string{"mtmod/mods/x/a.lua"}}), errors.New("odd")}
	op := e.finish(e.start(actionInstall, lights), opFailed)
	if op.Error.Reason != "modifiedFiles" || op.Error.Paths[0] != filepath.Join("…", "Motor Town", "mtmod", "mods", "x", "a.lua") {
		t.Errorf("%+v", op.Error)
	}
	if op = e.finish(e.start(actionInstall, lights), opFailed); op.Error.Message != "odd" {
		t.Errorf("%+v", op.Error)
	}
	e.noGame = true
	if op = e.finish(e.start(actionInstall, lights), opFailed); op.Error.Message != "Motor Town was not found." {
		t.Errorf("%+v", op.Error)
	}
}

func TestInterruptedNeedsRepair(t *testing.T) {
	e := setup(t)
	e.add()
	e.status.Interrupted = &client.Interrupted{Mod: lights}
	e.stops = []error{stopAt(client.Blocker{Kind: client.KindInterrupted, Mod: lights})}
	if mod := e.mod(lights); mod.State != needsRepair {
		t.Fatalf("%+v", mod)
	}
	op := e.finish(e.start(actionInstall, radio), opBlocked)
	if op.Blocker.Kind != "interrupted" || op.Step != stepInstall || *op.Blocker.ModID != lights {
		t.Fatalf("%+v", op.Blocker)
	}
	e.refused(op, "continue", "")
	repair := e.start(actionRepair, lights)
	if old := e.wait(op, func(o operationView) bool { return true }); old.State != opCancelled {
		t.Fatal("the blocked operation is still open")
	}
	// The interrupted change was the first install, so it is made again.
	if repair = e.finish(repair, opDone); repair.Step != stepRepair {
		t.Fatalf("%+v", repair)
	}
	if mod := e.mod(lights); mod.State != installed {
		t.Fatalf("%+v", mod)
	}
}

func TestRepairWithoutAnyRepository(t *testing.T) {
	e := setup(t)
	e.status.Interrupted = &client.Interrupted{}
	id := e.overview().Orphans[0].ID
	if e.mod(id).State != needsRepair {
		t.Fatal("nothing offers the repair")
	}
	e.finish(e.start(actionRepair, id), opDone)
	if len(e.overview().Orphans) != 0 {
		t.Fatal("still there")
	}
}

func TestRepairFiles(t *testing.T) {
	e := setup(t)
	e.add()
	e.put(client.InstalledMod{ID: lights, Version: "1.1.0", Repository: author, Tag: "v1.1.0", State: client.FilesMissing})
	if e.mod(lights).State != needsRepair {
		t.Fatal("no repair offered")
	}
	op := e.start(actionRepair, lights)
	if op.Mods[0].Version != "1.1.0" {
		t.Fatalf("%+v", op)
	}
	e.finish(op, opDone)
	if e.changes[0].Version != "1.1.0" {
		t.Fatal("a repair is no update")
	}
	// Its record is lost, so the version is unknown.
	e.with(func() { e.put(client.InstalledMod{ID: lights, State: client.FilesUnrecorded}) })
	if mod := e.mod(lights); mod.State != needsRepair || mod.InstalledVersion != unknownVersion {
		t.Fatalf("%+v", mod)
	}
	e.finish(e.start(actionRepair, lights), opDone)
	if e.changes[1].Version != "1.2.0" {
		t.Fatalf("%+v", e.changes[1])
	}
	e.with(func() { e.put(client.InstalledMod{ID: "lost.mod", State: client.FilesUnrecorded}) })
	if op := e.finish(e.start(actionRepair, "lost.mod"), opFailed); op.Error.Message == "" {
		t.Fatal("silent")
	}
}

func TestRemove(t *testing.T) {
	e := setup(t)
	e.add()
	e.put(client.InstalledMod{ID: lights, Version: "1.2.0", Repository: author, State: client.FilesOK})
	e.put(client.InstalledMod{ID: radio, Version: "2.0.0", Repository: author, State: client.FilesOK})

	// Only the list changes; the mods stay and are found among the orphans.
	view := ask[overview](e, 200, "DELETE", "/api/mods/repos/"+author, nil)
	if len(view.Repositories) != 1 || len(view.Orphans) != 2 || view.Orphans[0].State != installed || view.Orphans[0].Name != "Name of "+lights {
		t.Fatalf("%+v", view)
	}
	e.add()
	e.conflict[lights] = radio // radio needs lights
	op := ask[operationView](e, 201, "POST", "/api/mods/operations", object{"action": "remove", "modIds": []string{lights, radio}, "removeRepository": author})
	if op = e.finish(op, opDone); op.Step != stepRemove || op.Repo != author {
		t.Fatalf("%+v", op)
	}
	if view = e.overview(); len(view.Repositories) != 1 || len(view.Orphans) != 0 {
		t.Fatalf("%+v", view)
	}

	e.add()
	e.put(client.InstalledMod{ID: lights, Version: "1.2.0", Repository: author, State: client.FilesOK})
	e.put(client.InstalledMod{ID: radio, Version: "2.0.0", Repository: author, State: client.FilesOK})
	if op := e.finish(e.start(actionRemove, lights), opFailed); !strings.Contains(op.Error.Message, radio) {
		t.Fatalf("%+v", op.Error)
	}
	// The game may be gone while the list stays editable.
	e.noGame = true
	op = ask[operationView](e, 201, "POST", "/api/mods/operations", object{"action": "remove", "modIds": []string{}, "removeRepository": author})
	e.finish(op, opDone)
}

func TestBadOperations(t *testing.T) {
	e := setup(t)
	e.add()
	for _, body := range []object{{}, {"action": "install"}, {"action": "install", "modIds": []string{lights, radio}}, {"action": "explode", "modIds": []string{lights}}, {"action": "remove"}, {"action": "install", "modIds": []string{lights}, "removeRepository": author}} {
		ask[apiError](e, 400, "POST", "/api/mods/operations", body)
	}
	ask[apiError](e, 404, "POST", "/api/mods/operations", object{"action": "install", "modIds": []string{"no.mod"}})
	ask[apiError](e, 404, "POST", "/api/mods/operations", object{"action": "remove", "modIds": []string{lights}})
	ask[apiError](e, 404, "GET", "/api/mods/operations/none", nil)
	ask[apiError](e, 404, "POST", "/api/mods/operations/none/answer", object{"answer": "cancel"})
}

// TestClaimedIDs: a catalog cannot take the place of a mod that came from
// elsewhere, nor of Companion's GPS mod.
func TestClaimedIDs(t *testing.T) {
	e := setup(t)
	e.catalogs["evil/mods"] = &client.Catalog{Name: "Evil", Mods: []client.Mod{catalogMod(lights, "9.0.0"), catalogMod(gpsModID, "9.0.0")}}
	ask[any](e, 200, "POST", "/api/mods/repos", object{"url": "evil/mods"})
	e.put(client.InstalledMod{ID: lights, Version: "1.2.0", Repository: author, State: client.FilesOK})
	view := e.overview()
	if len(view.Repositories[1].Mods) != 0 || len(view.Orphans) != 1 || view.Orphans[0].State != installed {
		t.Fatalf("%+v", view)
	}
	ask[apiError](e, 404, "POST", "/api/mods/operations", object{"action": "install", "modIds": []string{gpsModID}})
	ask[apiError](e, 404, "POST", "/api/mods/operations", object{"action": "update", "modIds": []string{lights}})
}

// picture is black, or noise as PNG.
func picture(t *testing.T, format string, width, height int, noise bool) []byte {
	t.Helper()
	img := image.NewGray(image.Rect(0, 0, width, height))
	if noise {
		img := image.NewNRGBA(img.Rect)
		for i := range img.Pix {
			img.Pix[i] = byte(rand.IntN(256)) | byte(i%4/3*255)
		}
		var out bytes.Buffer
		if err := png.Encode(&out, img); err != nil {
			t.Fatal(err)
		}
		return out.Bytes()
	}
	var out bytes.Buffer
	var err error
	if format == "png" {
		err = png.Encode(&out, img)
	} else {
		err = jpeg.Encode(&out, img, nil)
	}
	if err != nil {
		t.Fatal(err)
	}
	return out.Bytes()
}

func TestImages(t *testing.T) {
	e := setup(t)
	e.add()
	mod := e.mod(lights)
	e.files["icon.png"] = append(picture(t, "png", 64, 64, false), "<script>hidden</script>"...)
	w := e.request("GET", *mod.Icon, "")
	if w.Code != 200 || w.Header().Get("Content-Type") != "image/png" || strings.Contains(w.Body.String(), "script") || !strings.Contains(w.Header().Get("Cache-Control"), "max-age=604800") {
		t.Fatal(w.Code, w.Header())
	}
	r := httptest.NewRequest("GET", *mod.Icon, nil)
	r.Header.Set(localweb.TokenHeader, token)
	r.Header.Set("If-None-Match", w.Header().Get("ETag"))
	again := httptest.NewRecorder()
	e.control.ServeHTTP(again, r)
	if again.Code != 304 {
		t.Fatal(again.Code)
	}

	e.files["shot.jpg"] = picture(t, "jpeg", 3000, 1000, false)
	w = e.request("GET", *mod.Cover, "")
	if config, format, err := image.DecodeConfig(w.Body); err != nil || format != "jpeg" || config.Width != 1920 || config.Height != 640 {
		t.Fatal(config, format, err)
	}
	// Noise does not compress as PNG.
	e.files["shot.jpg"] = picture(t, "png", 1400, 1080, true)
	if w = e.request("GET", *mod.Cover, ""); w.Header().Get("Content-Type") != "image/jpeg" || w.Body.Len() > maxImage {
		t.Fatal(w.Code, w.Body.Len())
	}
	for name, data := range map[string][]byte{"text": []byte("<svg/>"), "gif": []byte("GIF89a\x01\x00\x01\x00\x00\x00\x00;"), "too large": picture(t, "png", 8300, 1000, false)} {
		e.files["shot.jpg"] = data
		if w = e.request("GET", *mod.Cover, ""); w.Code != 502 {
			t.Error(name, w.Code)
		}
	}
	if w = e.request("GET", "/api/mods/images/0123", ""); w.Code != 404 {
		t.Error(w.Code)
	}
}

func TestOpen(t *testing.T) {
	e := setup(t)
	good := []string{"https://github.com/author/mods", "https://github.com/author/mods/releases/tag/v1.2.0", report}
	for _, link := range good {
		ask[any](e, 204, "POST", "/api/mods/open", object{"url": link})
	}
	for _, link := range []string{
		"http://github.com/a/b", "https://github.com", "https://github.com/a", "https://github.com.evil.com/a/b", "https://evil.com/github.com/a/b", "https://user@github.com/a/b", "https://github.com:444/a/b",
		"https://github.com/a/b/../../login", "https://github.com/a/b?x=1", "https://github.com/a/b/%2e%2e/c", `https://github.com/a/b/\evil`, "https://github.com/a/b/ --flag", "file:///C:/Windows", "calc.exe", "-x",
		"https://www.virustotal.com/gui/home", "https://virustotal.com/gui/file/" + fileSum, "https://raw.githubusercontent.com/a/b/x",
	} {
		ask[apiError](e, 400, "POST", "/api/mods/open", object{"url": link})
	}
	ask[apiError](e, 404, "POST", "/api/mods/open", object{"operationId": "none"})
	if len(e.opened) != len(good) {
		t.Fatal(e.opened)
	}
	outside := t.TempDir()
	if err := os.Symlink(outside, filepath.Join(e.root, "link")); err == nil {
		if got := reportedFolder(e.root, []string{"link/file"}); got != e.root {
			t.Error(got)
		}
	}
	if got := reportedFolder(e.root, []string{"../../etc/passwd"}); got != e.root {
		t.Error(got)
	}
}

// TestProtection covers the token, type and size checks. Those of Host and Origin
// belong to the listener in cmd/companion and are tested there.
func TestProtection(t *testing.T) {
	e := setup(t)
	server := httptest.NewServer(e.control)
	defer server.Close()
	for name, tc := range map[string]struct {
		change func(*http.Request)
		want   int
	}{
		"good":        {func(*http.Request) {}, 204},
		"no token":    {func(r *http.Request) { r.Header.Del(localweb.TokenHeader) }, 403},
		"wrong token": {func(r *http.Request) { r.Header.Set(localweb.TokenHeader, "x") }, 403},
		"form":        {func(r *http.Request) { r.Header.Set("Content-Type", "text/plain") }, 415},
		"large": {func(r *http.Request) {
			r.Body = io.NopCloser(strings.NewReader(`{"url":"` + strings.Repeat("x", 20<<10)))
		}, 400},
	} {
		path := "/api/mods/notice"
		if name == "large" {
			path = "/api/mods/repos"
		}
		r, _ := http.NewRequest("POST", server.URL+path, strings.NewReader("{}"))
		r.Header.Set(localweb.TokenHeader, token)
		r.Header.Set("Content-Type", "application/json")
		tc.change(r)
		if name == "large" {
			r.ContentLength = -1
		}
		resp, err := http.DefaultClient.Do(r)
		if err != nil {
			t.Fatal(name, err)
		}
		resp.Body.Close()
		if resp.StatusCode != tc.want {
			t.Errorf("%s: %d, want %d", name, resp.StatusCode, tc.want)
		}
	}
	for _, path := range []string{"/api/mods", "/api/mods/images/x", "/api/mods/items/x"} {
		resp, err := http.Get(server.URL + path)
		if err != nil {
			t.Fatal(err)
		}
		resp.Body.Close()
		if resp.StatusCode != 403 {
			t.Errorf("%s without a token: %d", path, resp.StatusCode)
		}
	}
}

func TestEveryKindIsKnown(t *testing.T) {
	// A blocker kind must not be in both tables, or a hard one could turn into
	// a failure that is not remembered.
	for kind := range maps.Keys(hardKinds) {
		if failures[kind] != "" || (client.Blocker{Kind: kind}).Waivable() {
			t.Error(kind)
		}
	}
}
