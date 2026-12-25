# Android build notes

The Android CI runner uses `npm install --no-audit --no-fund` because the repository's current package-lock.json is missing entries for packages already listed in package.json. This resolves the dependency tree in the temporary CI workspace only; it does not rewrite or commit the repository lockfile.

The build workflow validates the Android shell. It does not yet create a production-signed release or claim full offline business functionality.
