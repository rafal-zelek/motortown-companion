package release

import (
	"context"
	"errors"

	"github.com/rafal-zelek/motortown-mod-federation/client"
)

// The only workflow whose attestation an update may have. GitHub's numbers
// survive a rename, and a new repository under the old name has others.
const (
	repositoryID = "1508953090"
	ownerID      = "39090390"
	workflow     = ".github/workflows/publish.yml"
)

// origin is the workflow run that must have attested a file. The ref binds the
// file to one version: publish.yml runs at the tag of the release.
type origin struct {
	RepositoryID, OwnerID, Workflow, Ref string
}

func originOf(version string) origin {
	return origin{repositoryID, ownerID, workflow, "refs/tags/" + version}
}

// verifier checks that GitHub attested the file with this SHA-256 for the
// origin. dir keeps the Sigstore trusted root between updates. Its errors are
// those of Federation's client package.
type verifier func(ctx context.Context, dir string, bundle []byte, sha256 string, from origin) error

// verifyAsset refuses every file, because the pinned Federation does not export
// its verifier for files that are not mods. An update is never installed
// unverified.
func verifyAsset(context.Context, string, []byte, string, origin) error {
	return &client.Error{Kind: client.KindFailed, Err: errors.New("this build cannot check attestations")}
}

// Problem is what the user reads when Download fails. No failure can be waived.
func Problem(err error) string {
	switch client.KindOf(err) {
	case client.KindDownloadFailed:
		return "Could not download the update. Try again later."
	case client.KindAttestationMissing:
		return "Could not verify the update: it has no GitHub attestation."
	case client.KindAttestationInvalid:
		return "Could not verify the update: its GitHub attestation is not valid for this file and version."
	case client.KindOffline, client.KindCanceled:
		return "Could not verify the update: Sigstore's current keys are not available. Try again later."
	}
	return "Could not verify the update."
}
