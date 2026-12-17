# Botimon intro clip

At launch the app plays the Botimon clip, then the Nine Lock opening, then the home screen. There is no Skip control.

## Drop the finished video here

| File | Format |
|---|---|
| `client/public/intro/botimon-intro.mp4` | **Required name.** H.264 (silent OK) MP4, ~4 seconds, **1080×1920 portrait (9:16)**. Keep it small (a few MB). The splash stays up while the app loads, at most 0.5s after it is ready, and never past 1.5s from navigation start. At viewport widths of 390px and below the video uses `object-fit: contain` so the BOTIMON wordmark is not cropped; wider viewports use `object-fit: cover` and `object-position: center bottom`. |

Optional fallback the player will also try:

- `client/public/intro/botimon-intro.webm`

The app loads them as `/intro/botimon-intro.mp4` (Vite `public/` → site root). Capacitor copies the same folder into the Android/iOS bundle on `npm run mobile:sync:android`.

If the file is missing, 404, or fails to decode, launch is **not** blocked: the intro moves on to the Nine Lock opening and then home. Do not commit a huge placeholder clip; leave this folder with only this README until the real asset is ready.
