package mods

import (
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
)

var (
	githubPage = regexp.MustCompile(`^/[A-Za-z0-9](?:[A-Za-z0-9-]{0,37}[A-Za-z0-9])?/[A-Za-z0-9_.-]{1,100}(?:/[^\\%\x00-\x20]*)?$`)
	reportPage = regexp.MustCompile(`^/gui/file/[0-9a-f]{64}(?:/[a-z-]{0,30})?$`)
)

// open shows a page in the browser, or the folder of the files that an
// operation reported.
func (s *Service) open(link, operationID string) error {
	if link != "" {
		page := allowedPage(link)
		if page == "" {
			return refuse(http.StatusBadRequest, "notAllowed")
		}
		return s.OpenURL(page)
	}
	s.mu.Lock()
	op := s.findOperation(operationID)
	var folder string
	if op != nil {
		folder = reportedFolder(op.root, op.files)
	}
	s.mu.Unlock()
	if op == nil {
		return refuse(http.StatusNotFound, "notFound")
	}
	if folder == "" {
		return refuse(http.StatusBadRequest, "noFiles")
	}
	return s.OpenFolder(folder)
}

// allowedPage returns the link if it is a page of a repository on GitHub or of a
// file on VirusTotal.
func allowedPage(link string) string {
	page, err := url.Parse(link)
	if err != nil || page.Scheme != "https" || page.User != nil || page.RawQuery != "" || page.ForceQuery || page.RawPath != "" {
		return ""
	}
	allowed := false
	switch page.Host {
	case "github.com":
		clean := path.Clean(page.Path)
		allowed = githubPage.MatchString(page.Path) && (page.Path == clean || page.Path == clean+"/")
	case "www.virustotal.com":
		allowed = reportPage.MatchString(page.Path)
	}
	if !allowed {
		return ""
	}
	return page.String()
}

// reportedFolder is the closest existing folder of the first file. It is never
// outside the game folder.
func reportedFolder(root string, files []string) string {
	if root == "" || len(files) == 0 {
		return ""
	}
	name := filepath.FromSlash(files[0])
	if !filepath.IsLocal(name) {
		return root
	}
	game, err := os.OpenRoot(root)
	if err != nil {
		return ""
	}
	defer game.Close()
	// Root refuses links that lead out of the game folder.
	for name = filepath.Dir(name); name != "."; name = filepath.Dir(name) {
		if info, err := game.Stat(name); err == nil && info.IsDir() {
			return filepath.Join(root, name)
		}
	}
	return root
}
