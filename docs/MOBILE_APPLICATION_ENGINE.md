# Mobile Application Engine

## Honest Toolchain & SDK Detection
`MobileApplicationEngine` probes host capabilities via `CrossPlatformTargetManager` before reporting native compilation readiness:
- **Android Requirements:** `java`, `javac`, `gradle`, `adb`, plus `ANDROID_HOME` or `ANDROID_SDK_ROOT`.
- **iOS Requirements:** Darwin (`darwin`) macOS host platform + `xcodebuild`.

## Strict Non-Fabrication & No Auto-Download Policy
- If any required SDK component is missing, `inspectMobileReadiness` lists every missing binary or environment variable explicitly in `missingAndroidTools` / `missingIosRequirements`.
- `autoSdkDownloadAllowed` is unconditionally `false`; Aetheris never downloads large SDKs or installs toolchain binaries silently without user action.
- On Linux or Windows hosts, `nativeIosCompileReady` always evaluates to `false`.
