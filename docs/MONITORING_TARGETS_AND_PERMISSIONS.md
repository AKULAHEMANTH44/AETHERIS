# Monitoring Targets and Permissions

## Default-Deny Target Registration
`monitoringTargetRegistry` refuses to register any target without:
1. Valid IAM authorization (`monitor.target.register`).
2. A registered `MonitoringProfile` with valid bounded intervals.
3. A non-empty explicit `authorizedScope`.

## Target Category Controls
- **`local_file_or_dir` & `project`:** Validated via `validateAuthorizedPath`, blocking `..` traversal, out-of-scope paths, and symlink escapes.
- **`public_website`:** Validated via Phase 38 `webSecurityEngine.validateTargetUrl(..., { allowLoopback: false })` to reject SSRF, private IPs, and `file://` URLs. Redirect URLs are revalidated with `changeDetectionEngine.validateRedirectUrl`.
- **`local_service` & `application_probe`:** Restricted strictly to loopback addresses (`127.0.0.1` / `localhost`).

## Permission & Expiration Enforcement
- All target permissions include `permissionExpiresAt`; expired permissions halt observation and set target health to `PERMISSION_REQUIRED`.
- Unknown monitoring operations are rejected (default-deny).
- `agent:spectre` is strictly restricted to authorized read-only monitoring and blocked from `monitor.response.execute`.
- Companion auth (`monitor.companion.auth`) requires verified local Desktop Bridge authentication (`companionTokenVerified: true`).
