# Google Play listing assets (Nine Lock)

Public name: **Nine Lock**  
Android app id: `com.yuvalpinchuk.ninelock`

These files are for the Play Console listing only. They are not published from this repo.

| File | Pixels | Format | Size | How it was produced |
| --- | --- | --- | --- | --- |
| `icon-512.png` | 512×512 | PNG, 8-bit/color RGBA (32-bit), under 1 MB | 165 KB | The approved launcher art (`android/app/src/main/ic_launcher-playstore.png`) converted to RGBA with ffmpeg (`-pix_fmt rgba`). Same 3×3 lock mark as the in-app icon. |
| `feature-graphic-1024x500.png` | 1024×500 | PNG 24-bit RGB | 358 KB | Headless Chrome screenshot of a 1024×500 layout: the approved `assets/logo.png` plus the in-app title **Nine Lock** and tagline **Crack the 3×3 code**, using the existing teal / cream / coral palette. |
| `phone-home.png` | 1080×1920 (portrait, 9:16) | PNG 24-bit RGB, no alpha | 537 KB | Headless Chrome, CSS viewport **360×640**, `deviceScaleFactor` **3**. Local Vite + Socket.IO. Home / “Enter a room”. Shorter 9:16 frame cuts leftover space under the form; the form itself is uncropped. |
| `phone-setup.png` | 1080×2160 (portrait, 2:1) | PNG 24-bit RGB, no alpha | 446 KB | Same local app, CSS **360×720** at 3×. VS Computer **Create your code** with grid, tray, and Lock code. Kept at 2:1 because 9:16 (360×640) slices the Lock code button. |
| `phone-game.png` | 1170×2409 (portrait, ~2.06:1) | PNG 24-bit RGB, no alpha | 611 KB | Same local app. CSS width **390px**, `deviceScaleFactor` **3**. ~50 CSS px of background above the status card; full deduction board through Reset notes; framed to the gap before the guess panel. 9:16 would slice this section. |

Home uses 360×640 at 3× (1080×1920). Setup stays 1080×2160 so Lock code stays in frame. Game stays ~2.06:1 (Play max 2.3:1) so the status card and board are complete. Not mockups. No secrets, internal notes, TODO text, or contact placeholders.
