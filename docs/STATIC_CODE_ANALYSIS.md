# Static Code Analysis (Phase 31)

## Supported Languages
`src/core/quality/staticAnalyzer.ts` runs purely deterministic lexical and structural checks across:
- TypeScript (`.ts`, `.tsx`)
- JavaScript (`.js`, `.jsx`, `.mjs`, `.cjs`)
- Python (`.py`)
- HTML (`.html`, `.htm`)
- CSS (`.css`)
- JSON (`.json`)

## Implemented Rules
- Invalid JSON parsing and unsafe `package.json` script patterns (e.g., destructive shell commands or remote pipe-to-shell).
- Unresolved relative local imports inside the inspected file set.
- Duplicate top-level `const`/`let`/`function` declarations.
- Unbalanced curly braces in JS/TS and CSS.
- Potentially unsafe dynamic execution/sinks (`eval`, `new Function`, `innerHTML =`, Python `exec`/`shell=True`).
- Python compound statement missing-colon heuristic.
- Basic HTML structure and accessibility checks (`<!doctype html>`, `<html lang=...>`, non-empty `<title>`, `<img alt=...>`).
- Missing `README.md` documentation notice.

## Limitations
Lexical/structural checks do not replace full compiler type-checking (`tsc`, `pyright`). Source files are analyzed strictly as untrusted data and never executed.
