# Google Play listing assets (Nine Lock)

Public name: **Nine Lock**  
Android app id: `com.yuvalpinchuk.ninelock`

These files are for the Play Console listing only. They are not published from this repo.

| File | Pixels | Format | Size | How it was produced |
| --- | --- | --- | --- | --- |
| `icon-512.png` | 512×512 | PNG, 8-bit/color RGBA (32-bit), under 1 MB | 165 KB | The approved launcher art (`android/app/src/main/ic_launcher-playstore.png`) converted to RGBA with ffmpeg (`-pix_fmt rgba`). Same 3×3 lock mark as the in-app icon. |
| `feature-graphic-1024x500.png` | 1024×500 | PNG | 358 KB | Headless Chrome screenshot of a 1024×500 layout: the approved `assets/logo.png` plus the in-app title **Nine Lock** and tagline **Crack the 3×3 code**, using the existing teal / cream / coral palette. |
| `phone-home.png` | 1080×2160 (portrait, 2:1) | PNG | 825 KB | Headless Chrome, CSS viewport **360×720**, `deviceScaleFactor` **3**, `isMobile`. Local Vite + Socket.IO at `http://localhost:5173`. Home / “Enter a room”. The form fills the width; leftover space below the panel is the real layout (the shell does not stretch the form to the bottom). |
| `phone-setup.png` | 1080×2160 (portrait, 2:1) | PNG | 561 KB | Same session and viewport. VS Computer → **Create your code** with a filled 3×3 grid, digit tray, and Lock code. |
| `phone-game.png` | 1170×2259 (portrait, ~1.93:1) | PNG | 582 KB | Same local app. CSS width **390px**, `deviceScaleFactor` **3**. Scrolled to the turn-status panel and framed to the gap after the deduction board so one complete section is in view: target/turn banner, Notes/History tabs, full **Deduction board** with title and Reset notes. The guess panel sits below the fold (not cropped). |

Home and setup use a 360×720 CSS viewport at 3× (1080×2160). The game shot uses 390px CSS width so status + full board fit in a Play-compliant 2:1 frame without zooming or compositing. Not mockups. No secrets, internal notes, TODO text, or contact placeholders.
