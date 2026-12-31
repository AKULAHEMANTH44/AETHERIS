# Development Environment Detection (Phase 26)

The Desktop Bridge exposes a read-only endpoint `GET /v1/software/environment` that probes local installations of:

- Node.js (`--version`)
- npm (`--version`)
- Python (`python3`/`python`/`py` `--version`)
- Java JDK (`java -version`)
- Git (`git --version`)
- VS Code (`code --version`)

## Safety Guarantees
- Executed strictly via `spawn(..., { shell: false })` with fixed executable names and 3-second timeouts.
- Zero user input is ever interpolated into commands.
- Missing tools are reported honestly; **nothing is downloaded or installed automatically**.
- Template compatibility is computed deterministically from detected toolchains.
