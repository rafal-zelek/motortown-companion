package release

import (
	"crypto/ed25519"
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"
)

//go:embed root.pub
var rootText string

const policyURL = "https://raw.githubusercontent.com/rafal-zelek/motortown-companion/main/updates/jwks."

var policyLock sync.Mutex
var ErrPolicy = errors.New("update policy unavailable or invalid")
var ErrRevoked = errors.New("release blocked or signing key retired")

type policy struct {
	Revision uint64
	Expires  time.Time
	Keys     []struct{ Kid, Kty, Crv, Use, X string }
	Blocked  []string `json:"revoked_sha256"`
}

func verifyPolicy(root ed25519.PublicKey, raw, sig []byte, cache string) (policy, error) {
	var p policy
	s, e := base64.StdEncoding.DecodeString(strings.TrimSpace(string(sig)))
	if e != nil || len(root) != 32 || !ed25519.Verify(root, raw, s) || json.Unmarshal(raw, &p) != nil || p.Revision == 0 || !time.Now().Before(p.Expires) || p.Blocked == nil || p.Keys == nil || len(p.Keys) > 32 {
		return p, ErrPolicy
	}
	ids := map[string]bool{}
	for _, k := range p.Keys {
		key, e := base64.RawURLEncoding.DecodeString(k.X)
		if e != nil || len(key) != 32 || k.Kty != "OKP" || k.Crv != "Ed25519" || k.Use != "sig" || k.Kid == "" || ids[k.Kid] {
			return p, ErrPolicy
		}
		ids[k.Kid] = true
	}
	for _, h := range p.Blocked {
		if _, e := hex.DecodeString(h); e != nil || len(h) != 64 {
			return p, ErrPolicy
		}
	}
	policyLock.Lock()
	defer policyLock.Unlock()
	// Remember the newest verified policy even when it rejects the release.
	stamp := fmt.Sprintf("%020d %x", p.Revision, sha256.Sum256(raw))
	old, e := os.ReadFile(cache)
	if e == nil {
		if string(old) == stamp {
			return p, nil
		}
		if len(old) != len(stamp) || string(old[:20]) >= stamp[:20] {
			return p, ErrPolicy
		}
	} else if !os.IsNotExist(e) {
		return p, ErrPolicy
	}
	if os.MkdirAll(filepath.Dir(cache), 0700) != nil || os.WriteFile(cache+".tmp", []byte(stamp), 0600) != nil || os.Rename(cache+".tmp", cache) != nil {
		return p, ErrPolicy
	}
	return p, nil
}
func authorize(root ed25519.PublicKey, cache, version string, manifest, sig []byte) error {
	raw, e := fetch(policyURL+"json", 128<<10)
	if e != nil {
		return ErrPolicy
	}
	proof, e := fetch(policyURL+"sig", 128)
	if e != nil {
		return ErrPolicy
	}
	p, e := verifyPolicy(root, raw, proof, cache)
	if e != nil {
		return e
	}
	return p.allow(version, manifest, sig)
}

func (p policy) allow(version string, manifest, sig []byte) error {
	hash, rest, ok := strings.Cut(string(manifest), "  ")
	if !ok || len(hash) != 64 || rest != exe+"\n" {
		return ErrPolicy
	}
	if _, err := hex.DecodeString(hash); err != nil {
		return ErrPolicy
	}
	for _, h := range p.Blocked {
		if strings.EqualFold(hash, h) {
			return ErrRevoked
		}
	}
	payload := append([]byte(version+"\n"), manifest...)
	for _, k := range p.Keys {
		key, _ := base64.RawURLEncoding.DecodeString(k.X)
		if ed25519.Verify(key, payload, sig) {
			return nil
		}
	}
	return ErrRevoked
}
