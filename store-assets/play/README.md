# Google Play listing assets (Nine Lock)

Public name: **Nine Lock**  
Android app id: `com.yuvalpinchuk.ninelock`

These files are for the Play Console listing only. They are not published from this repo.

| File | Pixels | Format | Size | How it was produced |
| --- | --- | --- | --- | --- |
| `icon-512.png` | 512×512 | PNG, 8-bit/color RGBA (32-bit), under 1 MB | 165 KB | The approved launcher art (`android/app/src/main/ic_launcher-playstore.png`) converted to RGBA with ffmpeg (`-pix_fmt rgba`). Same 3×3 lock mark as the in-app icon. |
| `feature-graphic-1024x500.png` | 1024×500 | PNG | 358 KB | Headless Chrome screenshot of a 1024×500 layout: the approved `assets/logo.png` plus the in-app title **Nine Lock** and tagline **Crack the 3×3 code**, using the existing teal / cream / coral palette. |
| `phone-home.png` | 1080×1920 (portrait, 9:16) | PNG | 1003 KB | Headless Chrome (puppeteer-core, viewport 1080×1920, mobile) against the local Vite + Socket.IO build at `http://localhost:5173`. Home / “Enter a room” screen. |
| `phone-game.png` | 1080×1920 (portrait, 9:16) | PNG | 947 KB | Same local session: VS Computer → lock a code → deduction board / guess panel while waiting for the computer’s first turn. |

No copy-paste mockups. Screenshots are the running client. No secrets, internal notes, TODO text, or contact placeholders appear in the images.
