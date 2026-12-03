# Kalexi System Android application

## Current implementation boundary

The Android shell loads the existing production workspace at https://kalexisystem-1.vercel.app. Supabase and the live website remain the single source of truth. No second database is created and no privileged Supabase credentials are packaged in the APK.

The Android build workflow is deliberately manual and produces a **debug/test APK artifact**. It is not yet a public production release.

## Online and offline behaviour

- Online: the shell opens the current live Kalexi workspace and uses its existing authentication, server functions, database and role permissions.
- Offline: the existing web service worker can display the connection-required offline page. This does not mean the full workspace, private records, or transaction workflows are available offline.
- Do not queue financial, approval, client, property, or other business mutations for later replay until each workflow has an explicit offline contract, conflict policy, idempotency protection and server-side validation.
- Do not cache authenticated HTML, API responses, Supabase data, documents, receipts, or other private records in a shared service-worker cache.

## Updates

- Web application releases are delivered by the existing Vercel deployment. The installed shell loads the live site, so web changes become available without publishing a new APK, after the app reloads while online.
- Native Android changes require a new APK signed with the same release key.
- Production distribution requires a persistent Android signing keystore and protected CI secrets. Never commit a keystore, passwords, signing keys, or Supabase service-role credentials to the repository.

## Build a test APK

1. Open the repository's Actions tab.
2. Select **Build Kalexi Android APK**.
3. Select **Run workflow** on the branch containing this configuration.
4. Download the **kalexi-system-android-debug** artifact from the completed run.
5. Install only on a test Android device first.

The debug artifact is for controlled testing. Its runner-generated debug signature is not a stable production signing identity and should not be used to distribute updates to staff devices.

## Required before a production APK release

1. Confirm the final Android application ID (com.kalexi.system is the initial proposed ID and must not be changed after release).
2. Create and securely retain the production signing keystore.
3. Configure protected GitHub Actions secrets for the signing process: ANDROID_KEYSTORE_BASE64, ANDROID_KEY_ALIAS, ANDROID_KEYSTORE_PASSWORD, and ANDROID_KEY_PASSWORD.
4. Implement and test a signed release workflow using those secrets.
5. Test installation, login, logout, permissions, deep links, file uploads, printing, downloads, app resume, network loss and recovery.
6. Implement offline read/write capability per business module only after security and synchronisation rules have been reviewed and tested.

## Important

This initial shell is online-first. It is not a fully offline copy of Kalexi System. A safe offline mode for real business records must be implemented module by module rather than by indiscriminately caching private application responses.
