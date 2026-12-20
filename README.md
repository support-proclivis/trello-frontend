# trello-frontend

## Boardly mobile builds

The iOS project bundles the React app and connects to `https://boardly.proclivis.in`. For a staging build, set `VITE_MOBILE_API_ORIGIN` to the staging HTTPS origin before building. The app identifier is `in.proclivis.boardly`.

The API host needs a TLS certificate valid for its hostname. Add this origin to the backend's existing `CORS_ALLOWED_ORIGINS` before connecting the iOS build.

```text
capacitor://mobile.boardly.proclivis.in
```

The app uses this origin locally, so it needs no separate DNS record.

### iOS

On macOS with Xcode 26 or later, sync the web bundle and open the Swift Package Manager project.

```sh
npm ci
npm run mobile:sync:ios
npx cap open ios
```

Select the organization's Apple Developer team under **Signing & Capabilities**. Archive the app and export it from Xcode Organizer using the distribution method for the intended devices.
