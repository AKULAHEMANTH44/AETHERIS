# Provider Adapter Development

## Provider Contract Requirements
Every registered adapter (`IntegrationProviderContract`) must declare:
- `providerId` and `version`
- Official `apiBaseUrl` (HTTPS required except approved loopback dev)
- Explicit `allowedHosts` allowlist
- Supported `authMethods` (`oauth2_pkce`, `api_key`, `webhook_hmac`, `none`)
- `requestedOAuthScopes`, `readCapabilities`, `writeCapabilities`
- Documented `endpoints` with `documentedOfficial: true`
- `rateLimit` (`requestsPerMinute`, `maxConcurrent`, `retryAfterSupported`)
- `dataClassification`, `requiredPermissions`, `supportedWebhookEvents`, `revocationBehavior`
- Honest `implementationState`, `isMock`, and `liveVerified` flags

## Honest Status Rules
`integrationRegistry` refuses to mark any provider `CONNECTED` unless `liveVerified: true` (after a real user-authorized account connection and real API call succeed). Built-in adapters for Google Drive/Docs/Calendar/Gmail, Microsoft OneDrive/Outlook/Graph, GitHub, GitLab, Trello, and Notion ship as `CONFIGURATION_REQUIRED` (`liveVerified: false`).
