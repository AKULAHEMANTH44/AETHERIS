# OAuth & Credential Security (Phase 49)

## Authentication Reuse
Phase 49 reuses Phase 48's `oauthAuthorizationManager` (PKCE, state validation, callback host checks) and `integrationAuthenticationManager` rather than implementing parallel OAuth logic.

## Credential Storage Disclosure
- **Browser Runtime (Default):** No OS-backed keychain is available. Access credentials are held in volatile memory only and are **never** written to `localStorage`, `sessionStorage`, source code, checkpoints, logs, or audit exports. Users must reconnect after a browser/process restart.
- **OS Credential Store Adapter:** Native/companion runtimes may register a verified `OsCredentialStoreAdapter` via `providerCredentialAccessManager.registerOsAdapter(...)`.

## Account & Token Controls
- **Cross-Account Isolation:** Every operation verifies `account.ownerPrincipalId === callerPrincipalId` and `account.providerId === req.providerId`.
- **Scope Matching:** Every operation verifies all required OAuth scopes are present in `account.grantedScopes`.
- **Expiry & Revocation:** Expired tokens automatically transition account status to `CONNECTION_EXPIRED` and clear `liveVerified`. Disconnecting/revoking immediately calls Phase 48 revocation and sets status to `REVOKED`.
- **Secret Redaction:** Audit entries and checkpoint summaries pass through `redactIntegrationSecrets(...)` before storage.
- **Network Safety:** Phase 48's HTTP client enforces HTTPS/loopback boundaries, provider host allowlists, SSRF rejection, and redirect blocking.
