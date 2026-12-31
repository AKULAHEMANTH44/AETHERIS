# OAuth 2.0 and Credential Security

## OAuth 2.0 Authorization-Code + PKCE (S256)
`oauthAuthorizationManager` enforces:
- Cryptographic random `state`, `nonce`, and 32-byte `code_verifier`.
- S256 `code_challenge` derived via Web Crypto SHA-256.
- Exact redirect URI match (`https:` or loopback `http:`).
- Single-use `state` and `nonce` consumption to block replay attacks.
- Strict OAuth scope validation via `integrationScopeManager` (wildcard/admin/undeclared scopes rejected).

## Credential Storage Disclosure
- **Zero credentials in source code, `localStorage`, `sessionStorage`, project files, or audit logs.**
- **OS-backed keychain:** Unavailable in the browser runtime (`osKeychainAvailable: false`), disclosed clearly in the Integration Centre HUD.
- Decrypted tokens are stored strictly in volatile JS memory inside `credentialVaultAdapter` (reusing Phase 22 encrypted vault metadata and Phase 23 key rotation references) and purged immediately on disconnect or HULK emergency stop.
- Never extracts browser cookies or passwords from installed applications. Never asks users for passwords.
- `redactIntegrationSecrets` strips tokens, API keys, secrets, bearer headers, and known token prefixes (`ya29.`, `ghp_`, `glpat-`, `sk-`, `ntn_`) from logs, errors, and audit records.
