package mods

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/rafal-zelek/motortown-mod-federation/client"
)

const (
	// companionRepo offers Companion's own mods. It is on the list of a new
	// installation, and only it can offer the GPS mod.
	companionRepo = "rafal-zelek/motortown-companion"
	gpsModID      = "rafal.gps-integration"

	checkEvery   = time.Hour
	checkTimeout = 45 * time.Second
)

// Federation is the part of *client.Client that the service uses.
type Federation interface {
	Catalog(ctx context.Context, repository string) (*client.Catalog, error)
	SavedCatalog(repository string) (*client.Catalog, error)
	CatalogFile(ctx context.Context, repository, path string) (*client.File, error)
	Status(ctx context.Context, root string) (*client.Status, error)
	Plan(ctx context.Context, root string, change client.Change) (*client.Plan, error)
	Apply(ctx context.Context, plan *client.Plan, decisions client.Decisions, progress func(client.Progress)) (*client.Result, error)
	Repair(ctx context.Context, root string) (*client.RepairResult, error)
	Remove(ctx context.Context, root, id string) (*client.RemoveResult, error)
}

type Options struct {
	// Dir keeps the player's choices and Federation's records.
	Dir string
	// FindGame returns the folder that contains MotorTown. Its error is shown
	// to the player.
	FindGame func() (string, error)
	// OpenURL opens a page in the browser, OpenFolder a folder of the game.
	OpenURL, OpenFolder func(string) error
	// Transport reaches GitHub. Nil means http.DefaultTransport.
	Transport http.RoundTripper
}

type Service struct {
	Options
	federation Federation

	// checks lets one check of the repositories run at a time.
	checks sync.Mutex
	images imageStore
	status statusCache

	mu        sync.Mutex
	list      repositoryList
	decisions decisions
	catalogs  map[string]*client.Catalog
	tried     map[string]time.Time // last definite answer about a repository
	checking  bool
	offline   bool
	notes     map[string][]versionInfo // changelogs by image ID
	ops       []*operation             // the last few, newest last
}

// New opens the player's choices. It uses no network.
func New(options Options) (*Service, error) {
	federation, err := client.New(client.Options{Dir: options.Dir, HTTPClient: &http.Client{Transport: options.Transport}})
	if err != nil {
		return nil, err
	}
	return newService(options, federation)
}

func newService(options Options, federation Federation) (*Service, error) {
	s := &Service{
		Options: options, federation: federation,
		catalogs: map[string]*client.Catalog{}, tried: map[string]time.Time{}, notes: map[string][]versionInfo{},
	}
	s.images.slots = make(chan struct{}, 4)
	first := repositoryList{Repositories: []repository{{Repo: companionRepo, Name: "MotorTown Companion"}}}
	if err := load(s.file("repositories.json"), &s.list, first); err != nil {
		return nil, err
	}
	if err := load(s.file("decisions.json"), &s.decisions, decisions{}); err != nil {
		return nil, err
	}
	for _, repo := range s.list.Repositories {
		s.loadSaved(repo.Repo)
	}
	return s, nil
}

func (s *Service) file(name string) string { return filepath.Join(s.Dir, name) }

// loadSaved reads the catalog that was downloaded last, if there is one.
func (s *Service) loadSaved(repo string) *client.Catalog {
	saved, err := s.federation.SavedCatalog(repo)
	if err != nil {
		if client.KindOf(err) != client.KindNotFound {
			log.Printf("mods: saved catalog of %s: %v", repo, err)
		}
		return nil
	}
	s.useCatalog(repo, saved)
	s.tried[repo] = saved.Checked
	return saved
}

func (s *Service) useCatalog(repo string, catalog *client.Catalog) {
	s.catalogs[repo] = catalog
	s.images.add(repo, catalog)
	for _, hidden := range catalog.Hidden {
		log.Printf("mods: %s: mod %d %q is hidden: %v", repo, hidden.Index, hidden.ID, hidden.Reason)
	}
}

// check downloads the catalogs. Unless forced, it leaves out repositories that
// answered within the last hour.
func (s *Service) check(force bool) {
	s.checks.Lock()
	defer s.checks.Unlock()
	s.mu.Lock()
	var due []string
	for _, repo := range s.list.Repositories {
		if age := time.Since(s.tried[repo.Repo]); force || age < 0 || age > checkEvery {
			due = append(due, repo.Repo)
		}
	}
	s.checking = len(due) > 0
	s.mu.Unlock()
	if len(due) == 0 {
		return
	}
	// It goes on when the page is reloaded.
	ctx, cancel := context.WithTimeout(context.Background(), checkTimeout)
	defer cancel()
	var mu sync.Mutex
	found := map[string]*client.Catalog{}
	failed := map[string]error{}
	var group sync.WaitGroup
	slots := make(chan struct{}, 8)
	for _, repo := range due {
		group.Go(func() {
			slots <- struct{}{}
			defer func() { <-slots }()
			catalog, err := s.federation.Catalog(ctx, repo)
			mu.Lock()
			defer mu.Unlock()
			if err != nil {
				failed[repo] = err
			} else {
				found[repo] = catalog
			}
		})
	}
	group.Wait()

	s.mu.Lock()
	defer s.mu.Unlock()
	s.checking, s.offline = false, false
	list := s.list.clone()
	for i := range list.Repositories {
		repo := &list.Repositories[i]
		if catalog := found[repo.Repo]; catalog != nil {
			repo.Gone, repo.Name = false, catalog.Name
			s.tried[repo.Repo] = time.Now()
			s.useCatalog(repo.Repo, catalog)
		}
		err := failed[repo.Repo]
		if err == nil {
			continue
		}
		log.Printf("mods: catalog of %s: %v", repo.Repo, err)
		switch client.KindOf(err) {
		case client.KindOffline, client.KindCanceled:
			s.offline = true
		case client.KindNotFound:
			repo.Gone = true
			s.tried[repo.Repo] = time.Now()
		default:
			// The saved catalog stays until the author repairs the new one.
			s.tried[repo.Repo] = time.Now()
		}
	}
	if err := s.saveList(list); err != nil {
		log.Print("mods: ", err)
	}
}

// Start looks for new versions in the background.
func (s *Service) Start() { go s.check(false) }

var addErrors = map[client.Kind]string{
	client.KindInvalidLink: "invalid",
	client.KindNotFound:    "notFound",
	client.KindServerOnly:  "serverOnly",
	client.KindInvalid:     "badCatalog",
	client.KindTooNew:      "newerCatalog",
	client.KindOffline:     "offline",
}

func (s *Service) addRepository(ctx context.Context, link string) (repo, name string, err error) {
	repo, err = client.ParseRepository(link)
	if err != nil {
		return "", "", refuse(http.StatusUnprocessableEntity, "invalid")
	}
	repo = strings.ToLower(repo)
	s.mu.Lock()
	duplicate := s.list.find(repo) != nil
	s.mu.Unlock()
	if duplicate {
		return "", "", refuse(http.StatusUnprocessableEntity, "duplicate")
	}
	catalog, err := s.federation.Catalog(ctx, repo)
	if err != nil {
		log.Printf("mods: add %s: %v", repo, err)
		if code := addErrors[client.KindOf(err)]; code != "" {
			return "", "", refuse(http.StatusUnprocessableEntity, code)
		}
		return "", "", err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	// The player may have cancelled, or added it in the meantime.
	if err := ctx.Err(); err != nil {
		return "", "", err
	}
	if s.list.find(repo) != nil {
		return "", "", refuse(http.StatusUnprocessableEntity, "duplicate")
	}
	list := s.list.clone()
	list.Repositories = append(list.Repositories, repository{Repo: repo, Name: catalog.Name})
	if err := s.saveList(list); err != nil {
		return "", "", err
	}
	s.useCatalog(repo, catalog)
	s.tried[repo] = time.Now()
	return repo, catalog.Name, nil
}

// removeRepository only takes it off the list.
func (s *Service) removeRepository(repo string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.list.clone()
	list.Repositories = slices.DeleteFunc(list.Repositories, func(r repository) bool { return strings.EqualFold(r.Repo, repo) })
	return s.saveList(list)
}

func (s *Service) acceptNotice() error {
	s.mu.Lock()
	defer s.mu.Unlock()
	list := s.list.clone()
	list.NoticeAccepted = true
	return s.saveList(list)
}

// The caller of saveList and saveDecisions holds mu. A change that cannot be
// saved is not made.
func (s *Service) saveList(list repositoryList) error {
	if err := save(s.file("repositories.json"), list); err != nil {
		return fmt.Errorf("could not save the list of repositories: %w", err)
	}
	s.list = list
	return nil
}

func (s *Service) saveDecisions(change func(*decisions)) error {
	next := s.decisions.clone()
	change(&next)
	if err := save(s.file("decisions.json"), next); err != nil {
		return fmt.Errorf("could not save the decision: %w", err)
	}
	s.decisions = next
	return nil
}

// statusCache keeps Federation's Status for a moment, as the page asks often
// and each one hashes the installed files.
type statusCache struct {
	sync.Mutex
	value *client.Status
	root  string
	err   error
	until time.Time
}

// gameStatus returns the state of the game folder. While files are written it is
// the state before. A game that cannot be found has no mods, and is no error.
func (s *Service) gameStatus(ctx context.Context) (*client.Status, error) {
	writing := s.writing()
	c := &s.status
	c.Lock()
	defer c.Unlock()
	if c.value != nil && (writing || time.Now().Before(c.until)) {
		return c.value, c.err
	}
	c.value, c.err = &client.Status{}, nil
	c.until = time.Now().Add(time.Second)
	root, err := s.FindGame()
	if err != nil {
		return c.value, nil
	}
	c.root = root
	// The answer is shared, so it does not depend on this request.
	status, err := s.federation.Status(context.WithoutCancel(ctx), root)
	switch {
	case client.KindOf(err) == client.KindNotGameFolder:
	case err != nil:
		c.err = fmt.Errorf("could not read the installed mods: %w", err)
	default:
		c.value = status
	}
	return c.value, c.err
}

func (s *Service) forgetStatus() {
	s.status.Lock()
	s.status.until = time.Time{}
	s.status.Unlock()
}

// offer is a mod that a repository on the list has.
type offer struct {
	repo    repository
	catalog *client.Catalog
	mod     client.Mod
}

// offers maps mod IDs to the one repository that may offer each: the one it was
// installed from, or else the first on the list. A catalog can claim any ID, so
// another repository must not take the place of either. The caller holds mu.
func (s *Service) offers(status *client.Status) map[string]offer {
	result := map[string]offer{}
	for _, repo := range s.list.Repositories {
		catalog := s.catalogs[repo.Repo]
		if catalog == nil {
			continue
		}
		for _, mod := range catalog.Mods {
			if mod.ID == gpsModID && repo.Repo != companionRepo {
				continue
			}
			if have, ok := status.Mod(mod.ID); ok && have.Repository != "" && !strings.EqualFold(have.Repository, repo.Repo) {
				continue
			}
			if _, taken := result[mod.ID]; !taken {
				result[mod.ID] = offer{repo, catalog, mod}
			}
		}
	}
	return result
}
