# Provider Adapters and Capabilities (Phase 49)

## Supported Providers (11 Optional External Providers)
All 11 providers ship unconfigured (`CONFIGURATION_REQUIRED`, `liveVerified: false`) and require explicit user authorization before any remote operation runs.

| Provider ID | Documented Operations | ETag | Webhooks | Testing Level | Live Verified |
| --- | --- | --- | --- | --- | --- |
| `google_drive` | `files.list`, `files.create_folder`, `files.move`, `files.delete_trashed` | Yes | Yes | `local_fixture` | `false` |
| `google_docs` | `docs.get`, `docs.create`, `docs.batch_update` | No | No | `local_fixture` | `false` |
| `google_calendar` | `calendar.availability.read`, `calendar.event.prepare`, `calendar.event.create` | Yes | Yes | `local_fixture` | `false` |
| `gmail` | `mail.search`, `mail.draft.create`, `mail.send_approved` | No | Yes | `local_fixture` | `false` |
| `microsoft_onedrive` | `files.list`, `files.create_folder`, `files.move` | Yes | Yes | `local_fixture` | `false` |
| `microsoft_outlook_calendar` | `calendar.availability.read`, `calendar.event.prepare`, `calendar.event.create` | Yes | Yes | `local_fixture` | `false` |
| `microsoft_graph_mail` | `mail.search`, `mail.draft.create`, `mail.send_approved` | No | Yes | `local_fixture` | `false` |
| `github` | `repo.list`, `repo.create`, `issue.create`, `issue.list` | Yes | Yes | `local_fixture` | `false` |
| `gitlab` | `repo.list`, `repo.create`, `issue.create`, `issue.list` | No | Yes | `local_fixture` | `false` |
| `trello` | `board.list`, `card.create`, `card.update` | No | Yes | `local_fixture` | `false` |
| `notion` | `page.search`, `page.create`, `page.update` | No | No | `local_fixture` | `false` |

## Unsupported Operations
Operations outside a provider's documented list (such as `unsolicited_bulk_send`, `force_push_default_branch`, `board_permanent_purge`, `unscoped_drive_wipe`, or `workspace_ownership_transfer`) are explicitly rejected by `providerOperationRegistry`.

## Verification Honesty
Testing levels are strictly separated:
- `local_fixture`: Deterministic unit/adapter fixture
- `local_http_server`: Real local loopback HTTP server protocol test
- `provider_sandbox`: Provider-operated sandbox environment
- `live_authorized_account`: Verified against a live user-authorized account (required before `liveVerified: true` can ever be set)
