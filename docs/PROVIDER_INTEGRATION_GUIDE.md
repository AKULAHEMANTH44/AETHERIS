# Provider Integration Guide (Phase 37)

## Capability-Driven Adapter Contract
Every communication channel in `communicationProviderRegistry.ts` implements `CommunicationProviderAdapter` and declares explicit boolean capabilities (`supportsDraft`, `supportsSend`, `supportsHistory`, `supportsDeliveryReceipts`, `supportsAttachments`, `supportsTemplates`, `isRealProvider`) alongside an honest `ProviderConnectionState`.

Aetheris **never fabricates provider connectivity** or claims remote delivery confirmation when none exists.

## Built-In Provider Matrix

| Provider ID | Channel | Default State | Send Method | Delivery Receipts |
| :--- | :--- | :--- | :--- | :--- |
| `local_mailto_handoff` | `email` | `CONNECTED` | Manual `mailto:` URI handoff (`supportsSend: false`) | `false` — returns `HANDOFF_MANUAL` |
| `browser_webmail_session` | `email` | `AUTH_REQUIRED` | Authenticated webmail session (`supportsSend: true`) | `true` — returns `wbm_*` receipt ID |
| `local_webhook_bridge` | `web_chat` | `DISCONNECTED` | HTTP POST to user-configured loopback URL (`127.0.0.1` / `localhost`) | `true` — HTTP 200 yields `whk_*` ID; HTTP 429 flags `rateLimited` |
| `local_notification_bus` | `notification` | `CONNECTED` | Internal Aetheris `messageBus` delivery | `true` — returns `ntf_*` ID |
| `instagram_dm` | `social` | `UNSUPPORTED` | Blocked (`HANDOFF_MANUAL`) | `false` — honest policy limitation note |
| `linkedin_dm` | `social` | `UNSUPPORTED` | Blocked (`HANDOFF_MANUAL`) | `false` — honest policy limitation note |
| `x_dm` | `social` | `UNSUPPORTED` | Blocked (`HANDOFF_MANUAL`) | `false` — honest policy limitation note |

## Security Boundaries on Custom & Bridge Adapters
- **SSRF Protection**: `configureWebhookBridge(endpoint)` validates `http:`/`https:` scheme and requires `isLoopbackHostname(parsed.hostname)` so arbitrary external SSRF targets are rejected.
- **No Credential Extraction**: Browser webmail requires explicit user session sign-in (`setWebmailAuthenticated(true)`), never cookie/password scraping.
- **Honest Limitations**: Restricted third-party social networks (`instagram_dm`, `linkedin_dm`, `x_dm`) remain in `UNSUPPORTED` state and only generate safe local drafts for manual operator copy/paste.
