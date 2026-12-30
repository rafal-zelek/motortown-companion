// Package mods is the backend of the launcher's Mods screens. It serves the
// HTTP contract of docs/mods-api.md on top of Motor Town Mod Federation, which
// checks and installs the mods. Nothing is installed unless the player asks.
package mods

import (
	"encoding/json"
	"errors"
	"log"
	"net/http"
	"time"

	"github.com/rafal-zelek/motortown-companion/internal/localweb"
)

// The JSON types of the contract. frontend/src/mods/api.ts mirrors them.

type localized struct {
	EN string `json:"en"`
	PL string `json:"pl,omitempty"`
}

type localizedList struct {
	EN []string `json:"en"`
	PL []string `json:"pl,omitempty"`
}

type gameInfo struct {
	Running bool `json:"running"`
	// Build is empty: nothing in the game folder tells its version, and mods are
	// matched with the game by the digest of its program.
	Build string `json:"build"`
}

type overview struct {
	Game           gameInfo     `json:"game"`
	Repositories   []repoView   `json:"repositories"`
	Orphans        []modSummary `json:"orphans"`
	CheckedAt      *time.Time   `json:"checkedAt"`
	Checking       bool         `json:"checking"`
	Offline        bool         `json:"offline"`
	NoticeAccepted bool         `json:"noticeAccepted"`
	GPSModID       string       `json:"gpsModId"`
	OperationID    *string      `json:"operationId"`
}

type repoView struct {
	Repo string       `json:"repo"`
	Name string       `json:"name"`
	Gone bool         `json:"gone"`
	Mods []modSummary `json:"mods"`
}

type modState string

const (
	notInstalled    modState = "notInstalled"
	installed       modState = "installed"
	updateAvailable modState = "updateAvailable"
	needsRepair     modState = "needsRepair"
	blockedMod      modState = "blocked"
)

type modSummary struct {
	ID               string     `json:"id"`
	Repo             string     `json:"repo"`
	Name             string     `json:"name"`
	Summary          localized  `json:"summary"`
	Icon             *string    `json:"icon"`
	Cover            *string    `json:"cover"`
	State            modState   `json:"state"`
	Version          string     `json:"version"`
	InstalledVersion string     `json:"installedVersion,omitempty"`
	GameChanged      bool       `json:"gameChanged,omitempty"`
	Block            *blockView `json:"block,omitempty"`
}

type blockView struct {
	Kind       string `json:"kind"`
	Version    string `json:"version"`
	ReleaseURL string `json:"releaseUrl"`
}

type modDetails struct {
	modSummary
	Homepage     string        `json:"homepage,omitempty"`
	Description  localized     `json:"description"`
	Changes      localizedList `json:"changes"`
	Screenshots  []screenshot  `json:"screenshots"`
	Versions     []versionInfo `json:"versions"`
	TestedBuilds []string      `json:"testedBuilds"`
	NativeCode   *bool         `json:"nativeCode"`
	Provenance   provenance    `json:"provenance"`
}

type screenshot struct {
	Image   string    `json:"image"`
	Caption localized `json:"caption"`
}

type versionInfo struct {
	Version string   `json:"version"`
	Date    string   `json:"date,omitempty"`
	Notes   []string `json:"notes"`
}

type provenance struct {
	Status     string     `json:"status"`
	VirusTotal *scanInfo  `json:"virusTotal,omitempty"`
	Accepted   bool       `json:"accepted"`
	Technical  *technical `json:"technical,omitempty"`
}

type scanInfo struct {
	Status  string `json:"status"`
	Flagged int    `json:"flagged"`
	Total   int    `json:"total"`
	Date    string `json:"date,omitempty"`
	URL     string `json:"url,omitempty"`
}

type technical struct {
	ID     string `json:"id"`
	Tag    string `json:"tag"`
	SHA256 string `json:"sha256"`
	Commit string `json:"commit"`
}

type action string

const (
	actionInstall action = "install"
	actionUpdate  action = "update"
	actionRemove  action = "remove"
	actionRepair  action = "repair"
)

type step string

const (
	stepCheck    step = "check"
	stepDownload step = "download"
	stepVerify   step = "verify"
	stepInstall  step = "install"
	stepRemove   step = "remove"
	stepRepair   step = "repair"
)

type opState string

const (
	opRunning   opState = "running"
	opBlocked   opState = "blocked"
	opDone      opState = "done"
	opFailed    opState = "failed"
	opCancelled opState = "cancelled"
)

type operationRequest struct {
	Action           action   `json:"action"`
	ModIDs           []string `json:"modIds"`
	RemoveRepository string   `json:"removeRepository"`
}

type operationAnswer struct {
	Answer string `json:"answer"`
	Digest string `json:"digest"`
}

type operationView struct {
	ID          string          `json:"id"`
	Action      action          `json:"action"`
	Mods        []operationMod  `json:"mods"`
	Repo        string          `json:"repo,omitempty"`
	State       opState         `json:"state"`
	Step        step            `json:"step"`
	Cancellable bool            `json:"cancellable"`
	Progress    *progress       `json:"progress,omitempty"`
	Blocker     *blockerView    `json:"blocker,omitempty"`
	Error       *operationError `json:"error,omitempty"`
}

type operationMod struct {
	ID               string  `json:"id"`
	Repo             string  `json:"repo"`
	Name             string  `json:"name"`
	Icon             *string `json:"icon"`
	Version          string  `json:"version"`
	InstalledVersion string  `json:"installedVersion,omitempty"`
}

type progress struct {
	Received int64 `json:"received"`
	Total    int64 `json:"total"`
}

type operationError struct {
	Reason  string   `json:"reason"`
	Message string   `json:"message,omitempty"`
	Paths   []string `json:"paths"`
}

type detection struct {
	Engine string `json:"engine"`
	Name   string `json:"name"`
}

// blockerView holds the fields of every kind; only those of Kind are set.
type blockerView struct {
	Kind         string       `json:"kind"`
	Running      *bool        `json:"running,omitempty"`
	Paths        *[]string    `json:"paths,omitempty"`
	Build        *string      `json:"build,omitempty"`
	TestedBuilds *[]string    `json:"testedBuilds,omitempty"`
	Digest       string       `json:"digest,omitempty"`
	ReleaseURL   string       `json:"releaseUrl,omitempty"`
	Flagged      *int         `json:"flagged,omitempty"`
	Total        *int         `json:"total,omitempty"`
	Detections   *[]detection `json:"detections,omitempty"`
	ReportURL    string       `json:"reportUrl,omitempty"`
	Missing      bool         `json:"missing,omitempty"`
	ModID        *string      `json:"modId,omitempty"`
}

// apiError is an answer other than 2xx.
type apiError struct {
	Status  int    `json:"-"`
	Code    string `json:"error"`
	Message string `json:"message,omitempty"`
}

func (e *apiError) Error() string { return e.Code }

func refuse(status int, code string) error { return &apiError{Status: status, Code: code} }

// Register adds the endpoints to the launcher API.
func (s *Service) Register(control *localweb.Control) {
	const maxBody = 16 << 10
	handle := func(pattern string, success int, answer func(r *http.Request) (any, error)) {
		control.HandleBody(pattern, maxBody, func(w http.ResponseWriter, r *http.Request) {
			// These may wait for GitHub longer than the server's read timeout,
			// which would cancel the request.
			http.NewResponseController(w).SetReadDeadline(time.Time{})
			status := success
			result, err := answer(r)
			if err != nil {
				var refused *apiError
				if !errors.As(err, &refused) {
					log.Printf("mods: %s: %v", pattern, err)
					refused = &apiError{Status: http.StatusInternalServerError, Code: "failed", Message: err.Error()}
				}
				status, result = refused.Status, refused
			}
			if result == nil {
				w.WriteHeader(status)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(status)
			json.NewEncoder(w).Encode(result)
		})
	}
	handle("GET /api/mods", 200, func(r *http.Request) (any, error) { return s.overview(r.Context()) })
	handle("POST /api/mods/check", 200, func(r *http.Request) (any, error) {
		var body struct{ Force bool }
		if err := decode(r, &body); err != nil {
			return nil, err
		}
		s.check(body.Force)
		return s.overview(r.Context())
	})
	handle("POST /api/mods/repos", 200, func(r *http.Request) (any, error) {
		var body struct{ URL string }
		if err := decode(r, &body); err != nil {
			return nil, err
		}
		repo, name, err := s.addRepository(r.Context(), body.URL)
		return map[string]string{"repo": repo, "name": name}, err
	})
	handle("DELETE /api/mods/repos/{owner}/{name}", 200, func(r *http.Request) (any, error) {
		if err := s.removeRepository(r.PathValue("owner") + "/" + r.PathValue("name")); err != nil {
			return nil, err
		}
		return s.overview(r.Context())
	})
	handle("GET /api/mods/items/{modId}", 200, func(r *http.Request) (any, error) { return s.details(r.Context(), r.PathValue("modId")) })
	handle("POST /api/mods/notice", 204, func(*http.Request) (any, error) { return nil, s.acceptNotice() })
	handle("POST /api/mods/operations", 201, func(r *http.Request) (any, error) {
		var body operationRequest
		if err := decode(r, &body); err != nil {
			return nil, err
		}
		return s.startOperation(r.Context(), body)
	})
	handle("GET /api/mods/operations/{id}", 200, func(r *http.Request) (any, error) { return s.operation(r.Context(), r.PathValue("id")) })
	handle("POST /api/mods/operations/{id}/answer", 200, func(r *http.Request) (any, error) {
		var body operationAnswer
		if err := decode(r, &body); err != nil {
			return nil, err
		}
		return s.answerOperation(r.Context(), r.PathValue("id"), body)
	})
	handle("POST /api/mods/open", 204, func(r *http.Request) (any, error) {
		var body struct{ URL, OperationID string }
		if err := decode(r, &body); err != nil {
			return nil, err
		}
		return nil, s.open(body.URL, body.OperationID)
	})
	control.HandleFunc("GET /api/mods/images/{id}", s.serveImage)
}

func decode(r *http.Request, into any) error {
	if err := json.NewDecoder(r.Body).Decode(into); err != nil {
		return &apiError{Status: http.StatusBadRequest, Code: "badRequest", Message: err.Error()}
	}
	return nil
}
