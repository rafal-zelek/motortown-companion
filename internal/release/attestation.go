package release

import (
	"context"

	"github.com/rafal-zelek/motortown-mod-federation/client"
)

// The only workflow whose attestation an update may have. GitHub's numbers
// survive a rename, and a new repository under the old name has others.
const (
	repositoryID = "1508953090"
	ownerID      = "39090390"
	workflow     = ".github/workflows/publish.yml"
)

// originOf binds an update to one version: publish.yml runs at the tag of the
// release.
func originOf(version string) client.AssetOrigin {
	return client.AssetOrigin{RepositoryID: repositoryID, OwnerID: ownerID, Workflow: workflow, Ref: "refs/tags/" + version}
}

// verifier is client.VerifyAsset, replaced by tests.
type verifier func(ctx context.Context, dir string, bundle []byte, sha256 string, origin client.AssetOrigin) error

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
