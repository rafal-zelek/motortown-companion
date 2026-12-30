# Update revocation

The launcher trusts the Ed25519 root embedded at build time. It accepts a release
only if an active key signs the version and checksum and the EXE hash is allowed.
No remote command can disable an installed copy or prevent manual downloads.

## Publish a policy

1. Start from the latest main. Remove a compromised key from `keys` or add
   a 64-character lowercase EXE digest to `revoked_sha256`. An empty key list
   freezes launcher updates. For rotation, add a unique `kid` and encode the
   raw 32-byte public key as unpadded base64url in `x`.
2. Run `python3 updates/sign.py` with OpenSSL 3 (override via `OPENSSL`).
   It increments the revision and sets a 90-day expiry. Renew before expiry.
3. Run `go test ./internal/release` (run for this page; `sign.py` was not, as it needs the private key). Publish `jwks.json` and `jwks.sig` together
   in one commit on main. For rotation, also update `mod/update.pub` (standard
   padded base64) and the Actions secret `COMPANION_UPDATE_KEY` before signing
   a new stable release. Revoke a leaked release key immediately.

## Automatic renewal

**Renew update policy** checks main daily at 04:37 UTC. With 60 days or less
remaining it verifies the current signature, increments the revision and sets
a fresh 90-day expiry. The owner can run it manually for immediate renewal.
Only the JSON and its detached signature are pushed together. A concurrent
change to main causes a normal push rejection. Retry on the latest main.

The repository secret `COMPANION_POLICY_KEY` holds the root private key.
Keep a secure local backup at `~/.config/motortown-companion/policy.pem`.
Protect workflow changes and the runner. Access to this secret grants full
policy signing authority, including key changes and revocations. A compromised
root requires a separately trusted new build. Monitor scheduled runs for failures.

## Limits

The launcher remembers the highest verified revision and its digest in
`%APPDATA%\MotorTownCompanion\policy.version`. It refuses older revisions or
changed bytes under the same revision. Publish corrections with a higher revision.
GitHub caches can delay revocation. A fresh client or one with a cleared cache
can accept an older signed policy until expiry. A mismatched JSON/signature pair
blocks the update until both files propagate. Keep the system clock accurate.
