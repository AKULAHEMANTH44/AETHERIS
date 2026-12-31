# Project Generation Security (Phase 26)

1. **Workspace Confinement**: All writes go strictly through the Phase 24 Desktop Bridge (`127.0.0.1:47821`) enforcing authorized root directories, symlink/reparse checks, and protected system directory denylists.
2. **Path Validation**: `assertSafeRelativePath` rejects `..`, absolute paths, drive prefixes, null bytes, and empty segments.
3. **No Silent Overwrites**: Existing files require explicit user approval (`approvalId`) before modification and trigger an automatic pre-edit backup.
4. **Resource Bounds**: Max 64 files/project, 256 KB/file, 2 MB total project size, and max 5 projects per batch.
5. **No Auto-Install / No Arbitrary Scripts**: Dependencies are previewed only; Aetheris never contacts registries or runs install scripts automatically.
6. **Emergency Stop & Policy Scan**: HULK emergency stop immediately locks generation; static validation flags prohibited AI/LLM dependency names (`ollama`, `openai`, `@anthropic-ai`, `@google/genai`).
