// Build a multi-platform image directly from the verified Linux archives.
package main

import (
	"fmt"
	"log"
	"os"
	"strings"

	"github.com/google/go-containerregistry/pkg/authn"
	"github.com/google/go-containerregistry/pkg/name"
	v1 "github.com/google/go-containerregistry/pkg/v1"
	"github.com/google/go-containerregistry/pkg/v1/empty"
	"github.com/google/go-containerregistry/pkg/v1/mutate"
	"github.com/google/go-containerregistry/pkg/v1/remote"
	"github.com/google/go-containerregistry/pkg/v1/tarball"
)

func check(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func main() {
	if len(os.Args) != 4 {
		log.Fatal("usage: image VERSION REVISION REGISTRY/IMAGE (use - for dry run)")
	}
	version, revision, repo := os.Args[1], os.Args[2], os.Args[3]
	base, _, rc := strings.Cut(version, "-rc.")
	channel := "latest"
	if rc {
		channel = "rc"
	}
	var index v1.ImageIndex = empty.Index
	for _, arch := range []string{"amd64", "arm64"} {
		layer, err := tarball.LayerFromFile(fmt.Sprintf("motortown-companion_%s_linux-%s.tar.gz", base, arch))
		check(err)
		img, err := mutate.AppendLayers(empty.Image, layer)
		check(err)
		cfg, err := img.ConfigFile()
		check(err)
		cfg.OS, cfg.Architecture = "linux", arch
		cfg.Config = v1.Config{
			User: "65532:65532", Env: []string{"HOME=/data"},
			Entrypoint: []string{"/motortown-companion"}, Cmd: []string{"-open=false"},
			ExposedPorts: map[string]struct{}{"33330/udp": {}, "33331/tcp": {}},
			Labels: map[string]string{
				"org.opencontainers.image.source":   "https://github.com/rafal-zelek/motortown-companion",
				"org.opencontainers.image.revision": revision,
				"org.opencontainers.image.version":  version,
			},
		}
		img, err = mutate.ConfigFile(img, cfg)
		check(err)
		index = mutate.AppendManifests(index, mutate.IndexAddendum{Add: img, Descriptor: v1.Descriptor{Platform: cfg.Platform()}})
	}
	digest, err := index.Digest()
	check(err)
	fmt.Println("Image index", digest)
	if repo == "-" {
		return
	}
	for _, tag := range []string{version, channel} {
		ref, err := name.NewTag(repo + ":" + tag)
		check(err)
		auth := remote.WithAuthFromKeychain(authn.DefaultKeychain)
		check(remote.WriteIndex(ref, index, auth))
		result, err := remote.Head(ref, auth)
		check(err)
		if result.Digest != digest {
			log.Fatal("registry digest mismatch")
		}
		fmt.Println(ref, digest)
	}
}
