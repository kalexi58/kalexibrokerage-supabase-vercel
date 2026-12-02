# Kalexi native device unlock

## What this adds

- Capacitor Android and iOS wrapper configuration.
- Native Face ID, Touch ID, fingerprint, and device credential authentication.
- Refresh-token storage using iOS Keychain and Android Keystore-backed encrypted storage.
- Device unlock setup and removal APIs. Biometric templates and device PINs remain inside the operating system.
- iCloud Keychain synchronization is disabled for the stored Kalexi refresh token.

The native authentication plugin supports Android device PIN, pattern, or password fallback and iOS device passcode fallback. On Android 9 and 10, the platform may lower the accepted biometric strength when device-credential fallback is enabled. Android 11+ is recommended.

## Important security boundary

The biometric prompt is a native identity check. The secure-storage plugin encrypts data at rest with Keychain/Keystore, but it does not itself make each storage read require biometrics. The application must call native authentication before reading the refresh token. This is a practical first implementation, not equivalent to an OS-enforced biometric-protected vault. It is not tamper-proof against a compromised WebView or injected script.

The current Kalexi application is a server-rendered TanStack Start web application. The Capacitor configuration points the native wrapper at the trusted production origin while a self-contained static mobile bundle is unavailable. Before public App Store / Play Store release, the mobile build must be hardened to bundle the trusted application locally or use a tightly controlled authenticated origin, add a strict Content Security Policy, and undergo device security testing.

## Setup

1. Install dependencies with npm install.
2. Generate native projects with npx cap add android and npx cap add ios.
3. Sync plugins with npx cap sync.
4. Open Android Studio with npx cap open android and Xcode with npx cap open ios.
5. On iOS, ensure NSFaceIDUsageDescription is present in ios/App/App/Info.plist.
6. Test on physical devices. Simulators do not prove real biometric hardware behavior.

The app identifier is currently com.kalexi.system. Confirm the final bundle/package identifier before publishing. Android APK signing and Apple signing / Developer account setup are still required for distributable builds.

## Session lifecycle

- Users first sign in with their existing Kalexi password.
- They can then enable device unlock from My Account.
- The app stores only the Supabase refresh token in native secure storage, never the password.
- Unlock performs native device authentication and then calls Supabase refreshSession.
- Refresh-token rotation must be synchronized back to secure storage. Sign-out and device removal must clear stored credentials.
- A failed or revoked refresh token falls back to the normal password login.

## Not included

No native APK, AAB, IPA, TestFlight build, or App Store submission is produced by the source change alone. These require native project generation, physical-device testing, and platform signing.
