# Session Security (Phase 33)

`src/core/identity/sessionManager.ts` manages local session lifecycles strictly in memory using Web Crypto CSPRNG (`crypto.getRandomValues`).

## Controls
- **No permanent persistence**: Session identifiers and bearer tokens are never saved to `localStorage` or `IndexedDB`.
- **Expiration & idle timeout**: Stale sessions auto-revoke on next validation.
- **Rotation**: `rotateSession` revokes the prior identifier and issues a fresh CSPRNG ID.
- **Replay protection**: Nonce reuse on an active session triggers `REPLAY_DETECTED` and records a security alert.
- **Policy-version invalidation**: Any change to `permissionRegistry.policyVersion` flags older sessions as `POLICY_STALE`.
- **Emergency revocation**: HULK emergency shutdown revokes every active local session immediately.
