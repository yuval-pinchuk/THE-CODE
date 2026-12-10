# Botimon intro clip

At launch the app plays a short (~4s) intro, then the home screen.

## Drop the finished video here

| File | Format |
|---|---|
| `client/public/intro/botimon-intro.mp4` | **Required name.** H.264 (silent OK) MP4, ~4 seconds, **1080×1920 portrait (9:16)**. Keep it small (a few MB). Shown full-screen with `object-fit: cover` and `object-position: center bottom` (may crop a sliver of cream background; BOTIMON and the cartoon stay on screen). |

Optional fallback the player will also try:

- `client/public/intro/botimon-intro.webm`

The app loads them as `/intro/botimon-intro.mp4` (Vite `public/` → site root). Capacitor copies the same folder into the Android/iOS bundle on `npm run mobile:sync:android`.

If the file is missing, 404, or fails to decode, launch is **not** blocked: a 4-second branded Botimon placeholder shows instead (tap to skip). Do not commit a huge placeholder clip; leave this folder with only this README until the real asset is ready.
