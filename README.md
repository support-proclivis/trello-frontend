# trello-frontend

## Boardly mobile builds

The Android and iOS projects bundle the React app and connect to `https://boardly.proclivis.in`. For a staging build, set `VITE_MOBILE_API_ORIGIN` to the staging HTTPS origin before building. Both apps use the identifier `in.proclivis.boardly`.

The API host needs a TLS certificate valid for its hostname. Add both app origins to the backend's existing `CORS_ALLOWED_ORIGINS`.

```text
https://mobile.boardly.proclivis.in,capacitor://mobile.boardly.proclivis.in
```

The apps use these origins locally, so they need no separate DNS records.

### Android

Use Node.js 22 or later, JDK 21, Android SDK platform 36, and Android SDK Build Tools 36.0.0. Set `JAVA_HOME` and `ANDROID_HOME` or configure the SDK in Android Studio.

```sh
npm ci
npm run mobile:sync:android
npx cap open android
```

Generate a signed release APK in Android Studio with the Boardly signing key. Use the same key for updates to installations of that APK.

### iOS

On macOS with Xcode 26 or later, sync the web bundle and open the Swift Package Manager project.

```sh
npm ci
npm run mobile:sync:ios
npx cap open ios
```

Select the organization's Apple Developer team under **Signing & Capabilities**. Archive the app and export it from Xcode Organizer using the distribution method for the intended devices.
