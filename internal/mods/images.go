package mods

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"image"
	"image/jpeg"
	"image/png"
	"log"
	"net/http"
	"sync"
	"time"

	"github.com/rafal-zelek/motortown-mod-federation/client"
	"golang.org/x/image/draw"
)

// Limits of what the page gets. Federation has checked the size and the
// dimensions of the original before it decoded it.
const (
	maxWidth, maxHeight = 1920, 1080
	maxImage            = 4 << 20
	maxPixels           = 3840 * 2160
)

// imageStore knows which files of which repository the image IDs stand for.
type imageStore struct {
	mu    sync.Mutex
	files map[string]imageFile
	// slots bounds the memory for decoded pictures.
	slots chan struct{}
}

type imageFile struct{ repo, path string }

// imageID changes with the version of the mod, so that a picture can be cached.
func imageID(repo, version, path string) string {
	sum := sha256.Sum256([]byte(repo + "\n" + version + "\n" + path))
	return fmt.Sprintf("%x", sum[:16])
}

func (s *imageStore) add(repo string, catalog *client.Catalog) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.files == nil {
		s.files = map[string]imageFile{}
	}
	for _, mod := range catalog.Mods {
		if mod.Icon != "" {
			s.files[imageID(repo, mod.Release.Version, mod.Icon)] = imageFile{repo, mod.Icon}
		}
		for _, shot := range mod.Screenshots {
			s.files[imageID(repo, mod.Release.Version, shot.File)] = imageFile{repo, shot.File}
		}
	}
}

// imagePath is where the page finds a picture, or nil without one.
func imagePath(repo string, mod client.Mod, file string) *string {
	if file == "" {
		return nil
	}
	path := "/api/mods/images/" + imageID(repo, mod.Release.Version, file)
	return &path
}

func (s *Service) serveImage(w http.ResponseWriter, r *http.Request) {
	http.NewResponseController(w).SetReadDeadline(time.Time{})
	s.images.mu.Lock()
	file, ok := s.images.files[r.PathValue("id")]
	s.images.mu.Unlock()
	if !ok {
		http.NotFound(w, r)
		return
	}
	s.images.slots <- struct{}{}
	defer func() { <-s.images.slots }()
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	original, err := s.federation.CatalogFile(ctx, file.repo, file.path)
	var data []byte
	var kind string
	if err == nil {
		data, kind, err = cleanImage(original.Data)
	}
	if err != nil {
		if r.Context().Err() == nil {
			log.Printf("mods: image %s of %s: %v", file.path, file.repo, err)
		}
		http.Error(w, "The picture is not available.", http.StatusBadGateway)
		return
	}
	header := w.Header()
	header.Set("Content-Type", kind)
	header.Set("Cache-Control", "private, max-age=604800")
	header.Set("ETag", fmt.Sprintf(`"%x"`, sha256.Sum256(data)))
	http.ServeContent(w, r, "", time.Time{}, bytes.NewReader(data))
}

// cleanImage decodes a PNG or JPEG and encodes it again, no larger than the
// launcher needs, so that the page never sees bytes that an author made.
func cleanImage(data []byte) ([]byte, string, error) {
	config, format, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return nil, "", err
	}
	if format != "png" && format != "jpeg" {
		return nil, "", errors.New("not a PNG or JPEG")
	}
	if config.Width < 1 || config.Height < 1 || config.Width > maxPixels/config.Height {
		return nil, "", fmt.Errorf("%dx%d is too large", config.Width, config.Height)
	}
	picture, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, "", err
	}
	width, height := config.Width, config.Height
	if width > maxWidth {
		width, height = maxWidth, max(1, height*maxWidth/width)
	}
	if height > maxHeight {
		width, height = max(1, width*maxHeight/height), maxHeight
	}
	if width != config.Width || height != config.Height {
		small := image.NewNRGBA(image.Rect(0, 0, width, height))
		draw.ApproxBiLinear.Scale(small, small.Bounds(), picture, picture.Bounds(), draw.Src, nil)
		picture = small
	}
	var out bytes.Buffer
	if format == "png" {
		if err := png.Encode(&out, picture); err != nil {
			return nil, "", err
		}
		if opaque, ok := picture.(interface{ Opaque() bool }); out.Len() <= maxImage || !ok || !opaque.Opaque() {
			return checked(out.Bytes(), "image/png")
		}
		out.Reset() // A photo saved as PNG.
	}
	if err := jpeg.Encode(&out, picture, &jpeg.Options{Quality: 88}); err != nil {
		return nil, "", err
	}
	return checked(out.Bytes(), "image/jpeg")
}

func checked(data []byte, kind string) ([]byte, string, error) {
	if len(data) > maxImage {
		return nil, "", fmt.Errorf("%d bytes after encoding is too large", len(data))
	}
	return data, kind, nil
}
