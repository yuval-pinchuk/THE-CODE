# Nine Lock privacy policy / מדיניות הפרטיות של Nine Lock

**Effective date / תאריך תחולה:** 15 December 2026 (15.12.2026)
**Contact / יצירת קשר:** ninelock.app@gmail.com
**App / אפליקציה:** Nine Lock
**Android application id:** `com.yuvalpinchuk.ninelock`
**Publisher / מפרסם:** Yuval Pinchuk

---

## English

### Who we are

Nine Lock is a multiplayer code-guessing game. The Android app is a Capacitor shell: the game runs on the device and talks to a game server. The same game runs in a web browser. There is no user account.

The publisher is Yuval Pinchuk.

### Information used to run a game

**Display name.** You type a name of up to 20 characters. The app stores it on the device under the local-storage key `ofiny_name`. It is sent to the server when you create a room, join a room, enter matchmaking, or start a game against the computer. Other people in that room can see it. If the room manager removes you, the server keeps that name, in lower case, only until the room itself is deleted, so the same name cannot rejoin that room.

**Player id.** The server creates an id for your seat and the app stores it locally (`ofiny_player_id`). It is not an Android advertising id, not a hardware identifier, and not tied to a Google account.

**Session token.** The server creates a random 256-bit token and the app stores it locally (`ofiny_session_token`). It lets you return to the same seat after a disconnect. It is kept in server memory and on the device. It is not included in the room state sent to other players. It is not a password and not an account login.

**Room code.** The server creates a short code for the room. The app stores the active code locally (`ofiny_room_code`). An invite link contains that code. Anyone with the code can try to join while the room exists.

**Game state.** Secret codes, guesses, turn order, and scores are held in the server process so the game can run. Your secret code is not shown to other players. A game against the computer also runs on the server. None of this is written to a database.

**Notes on the device.** Deduction notes and coin marks (`ofiny_notes_*`, `ofiny_coinmarks_*`) stay in local storage. They are not uploaded. The app deletes a room's notes when you leave, when you are removed, when the round changes, or when the room returns to the lobby.

### Connection data

The app opens a Socket.IO connection over HTTPS to the game server. While you are connected, the server keeps the socket id in memory so it can send game events to that seat.

The game code does not record your IP address in the room, the player record, or a database. The machine that accepts the connection, and the hosting provider in front of it, can see connection metadata such as IP address, time, and the HTTP path. See retention.

### Push notifications

**Android app.** Turn alerts are not implemented. On a native build the alerts code reports itself as unsupported. The repository has no `google-services.json` and does not collect a Firebase Cloud Messaging registration token.

**Web browser.** If you turn alerts on, the site asks for notification permission and sends a Web Push subscription to the server: the subscription endpoint URL and the `p256dh` and `auth` keys. The server keeps that subscription in memory, tied to your player id and room, and uses it only to say that it is your turn. The browser's push service might be Google (Firebase Cloud Messaging, hosts such as `fcm.googleapis.com`), Mozilla, Apple, or Microsoft, depending on the browser. The subscription is deleted when you turn alerts off, when the room is deleted, or when the push service responds that the subscription is gone (HTTP 404 or 410).

### Device features that do not send extra content to us

The app manifest in source requests **INTERNET**, which is required to reach the server. Android backup is off (`allowBackup="false"`), and cleartext traffic is off for release builds.

Vibration is local gameplay feedback (the Web Vibration API and Capacitor Haptics). It is not sent to the server. The Capacitor Haptics library manifest requests the **VIBRATE** permission, which the Android build merges in.

When you tap copy, the app writes the invite (the game name, room code, and link) to the clipboard. It does not read the clipboard. When you tap share, Android's share sheet, or the browser share sheet, receives that same invite. The app you pick there gets it from the share sheet, not from our server.

### What we do not collect

- No account, email address, or phone number. ninelock.app@gmail.com is how you write to us. The app does not ask for it.
- No advertising id, no ads, and no sale of personal information.
- No analytics SDK and no crash-reporting SDK. Dependencies do not include Firebase Analytics, Crashlytics, Sentry, or a similar product. Fonts ship inside the app. The app does not request fonts from `fonts.googleapis.com` or `fonts.gstatic.com`.
- No precise location, contacts, photos, microphone, or camera.
- No payment data. The app does not use Google Play Billing.
- No tracking cookies and no account cookie. The game uses local storage. Socket.IO is not configured to set a cookie.

### Why we use it

- To run the room, the turns, matchmaking, games against the computer, and reconnect.
- To show your display name to the other people in that room.
- On the web only, to send a turn notification if you opted in.

### How long it is kept

**Server memory.** Rooms, names, session tokens, secret codes, guesses, and push subscriptions exist only in the server process. There is no database of accounts or game history. A room is deleted when the last player leaves. After a disconnect, a normal room keeps your seat for 15 minutes. A matchmaking lobby keeps it for 45 seconds. When that timer ends you are removed, and if nobody remains the room is deleted. Restarting or redeploying the server deletes every room.

**The device.** The display name and player id stay in local storage until you clear the app's storage (on Android, the app's storage, which includes the WebView store). The room code and session token are removed when you leave or are removed. Notes are removed as described above. Android backup of the app is disabled.

**Host logs.** The app does not set a retention period for them.

### Third parties

**Fly.** Android preview and release builds default to the Fly app `nine-lock` at `https://nine-lock.fly.dev`. Repository variables `GAME_SERVER_URL` and `PUBLIC_GAME_URL` override that origin. Set both to `https://the-code-fs7y.onrender.com` to point those builds at Render again. Fly can see traffic to that app and its platform logs, under Fly's privacy policy.

**Render.** The Render service `the-code` in `render.yaml` (free plan) remains configured. Its public origin is `https://the-code-fs7y.onrender.com`. CORS still allows that origin. A browser session opened on that host, or an Android build overridden to it, talks to Render. Render can see traffic to that service and its own platform logs, under Render's privacy policy.

**Google.** The Android app does not ship Firebase or Google Analytics. Publishing on Google Play would mean Google receives the store listing and the binary you choose to upload. This repository does not upload to Play. Web push, only in the browser, may deliver through Firebase Cloud Messaging when that is the browser's push service. Google then processes that delivery under Google's privacy policy. The native Android app does not use FCM today.

**Share targets.** Only if you tap Share, and only the invite text.

We do not sell personal information.

### Children and Google Play Families

The app does not ask your age and has no children's mode. The current build is not enrolled in Google Play's Families program. Display names are whatever a person types, they are visible to others in the room, and there is no profanity filter. In the lobby, the room manager can remove a player.

The app is for people aged 13 and over. It is not directed at children, and it is not in the Google Play Families program. The app is not intended for children under 13. This build has no ads and no analytics SDK. It still sends a display name and a session token to the server.

The app does not ask for an age, so it cannot tell a child's name from any other display name. A parent can write to ninelock.app@gmail.com and ask us to drop a room that is still in memory. Once the room is gone, the server has nothing left to delete.

### Security

Release builds talk to the server over HTTPS and do not allow cleartext traffic. Session tokens are random. No transmission over the internet is perfectly secure.

### Your choices

- Leave a room. That drops your seat on the server when the leave succeeds.
- Clear the app's storage to delete the local name, player id, and anything left behind.
- On the web, turn alerts off. That unsubscribes on the device and deletes the server's copy of the push subscription.
- There is no account to export. Data held only in memory is gone when the room ends or the server restarts.

### Changes

The effective date of this policy is 15 December 2026 (15.12.2026). When the policy changes, that date changes with it.

### Contact

ninelock.app@gmail.com

---

## עברית

### מי אנחנו

Nine Lock הוא משחק רב־משתתפים של ניחוש קוד. אפליקציית האנדרואיד היא מעטפת Capacitor: המשחק רץ על המכשיר ומדבר עם שרת המשחק. אותו משחק רץ גם בדפדפן. אין חשבון משתמש.

המפרסם הוא יובל פינצ'וק (Yuval Pinchuk).

### מידע שמשמש להפעלת משחק

**שם תצוגה.** מקלידים שם של עד 20 תווים. האפליקציה שומרת אותו במכשיר במפתח האחסון המקומי `ofiny_name`. השם נשלח לשרת כשיוצרים חדר, מצטרפים לחדר, נכנסים להתאמה, או מתחילים משחק מול המחשב. שאר האנשים באותו חדר רואים אותו. אם מנהל החדר מסיר אתכם, השרת שומר את השם באותיות קטנות רק עד שהחדר עצמו נמחק, כדי שאותו שם לא יוכל להצטרף שוב לאותו חדר.

**מזהה שחקן.** השרת יוצר מזהה למושב שלכם, והאפליקציה שומרת אותו מקומית (`ofiny_player_id`). זה לא מזהה פרסום של אנדרואיד, לא מזהה חומרה, ולא מזהה של חשבון Google.

**אסימון הפעלה (session token).** השרת יוצר אסימון אקראי באורך 256 סיביות, והאפליקציה שומרת אותו מקומית (`ofiny_session_token`). הוא מאפשר לחזור לאותו מושב אחרי ניתוק. הוא נשמר בזיכרון השרת ובמכשיר. הוא לא נכלל במצב החדר שנשלח לשאר השחקנים. זה לא סיסמה ולא כניסה לחשבון.

**קוד חדר.** השרת יוצר קוד קצר לחדר. האפליקציה שומרת את הקוד הפעיל מקומית (`ofiny_room_code`). קישור ההזמנה מכיל את הקוד. כל מי שיש לו את הקוד יכול לנסות להצטרף כל עוד החדר קיים.

**מצב המשחק.** קודים סודיים, ניחושים, סדר תורות ותוצאות נשמרים בתהליך השרת כדי שהמשחק יוכל לרוץ. הקוד הסודי שלכם לא מוצג לשחקנים האחרים. גם משחק מול המחשב רץ על השרת. שום דבר מזה לא נכתב למסד נתונים.

**הערות במכשיר.** הערות דדוקציה וסימוני מטבעות (`ofiny_notes_*`, `ofiny_coinmarks_*`) נשארים באחסון המקומי. הם לא מועלים לשרת. האפליקציה מוחקת את ההערות של חדר כשעוזבים, כשמסירים אתכם, כשהסיבוב מתחלף, או כשהחדר חוזר ללובי.

### נתוני חיבור

האפליקציה פותחת חיבור Socket.IO ב־HTTPS אל שרת המשחק. כל עוד אתם מחוברים, השרת שומר את מזהה הסוקט בזיכרון כדי לשלוח אירועי משחק לאותו מושב.

קוד המשחק לא רושם את כתובת ה־IP שלכם בחדר, ברשומת השחקן, או במסד נתונים. המכונה שמקבלת את החיבור, וספק האירוח שנמצא לפניה, יכולים לראות מטא־נתונים של החיבור כגון כתובת IP, שעה, ונתיב ה־HTTP. ראו שמירה.

### התראות דחיפה

**אפליקציית אנדרואיד.** התראות תור לא ממומשות. בבנייה נייטיב הקוד מדווח שההתראות לא נתמכות. אין במאגר `google-services.json`, והאפליקציה לא אוספת אסימון רישום של Firebase Cloud Messaging.

**דפדפן.** אם מפעילים התראות, האתר מבקש הרשאת התראות ושולח לשרת מנוי Web Push: כתובת נקודת הקצה והמפתחות `p256dh` ו־`auth`. השרת שומר את המנוי בזיכרון, קשור למזהה השחקן ולחדר, ומשתמש בו רק כדי להגיד שהגיע התור שלכם. שירות הדחיפה של הדפדפן יכול להיות Google ‏(Firebase Cloud Messaging, מארחים כגון `fcm.googleapis.com`), Mozilla,‏ Apple או Microsoft, לפי הדפדפן. המנוי נמחק כשמכבים התראות, כשהחדר נמחק, או כששירות הדחיפה עונה שהמנוי כבר לא קיים (HTTP 404 או 410).

### יכולות מכשיר שלא שולחות לנו תוכן נוסף

מניפסט האפליקציה בקוד המקור מבקש **INTERNET**, כדי להגיע לשרת. גיבוי אנדרואיד כבוי (`allowBackup="false"`), ותעבורה לא מוצפנת כבויה בבניית שחרור.

רטט הוא משוב מקומי למשחק (ממשק הרטט של הדפדפן ו־Capacitor Haptics). הוא לא נשלח לשרת. מניפסט הספרייה של Capacitor Haptics מבקש את ההרשאה **VIBRATE**, ובניית האנדרואיד ממזגת אותה.

כשלוחצים על העתקה, האפליקציה כותבת את ההזמנה (שם המשחק, קוד החדר והקישור) ללוח. היא לא קוראת את הלוח. כשלוחצים על שיתוף, גיליון השיתוף של אנדרואיד, או של הדפדפן, מקבל את אותה הזמנה. האפליקציה שבוחרים שם מקבלת את זה מגיליון השיתוף, לא מהשרת שלנו.

### מה אנחנו לא אוספים

- אין חשבון, כתובת דוא״ל או מספר טלפון. ninelock.app@gmail.com הוא האופן שבו כותבים אלינו. האפליקציה לא מבקשת אותו.
- אין מזהה פרסום, אין פרסומות, ואין מכירה של מידע אישי.
- אין ערכת אנליטיקה ואין ערכת דיווח קריסות. התלויות לא כוללות Firebase Analytics,‏ Crashlytics,‏ Sentry או מוצר דומה. הגופנים ארוזים בתוך האפליקציה. האפליקציה לא מבקשת גופנים מ־`fonts.googleapis.com` או מ־`fonts.gstatic.com`.
- אין מיקום מדויק, אנשי קשר, תמונות, מיקרופון או מצלמה.
- אין נתוני תשלום. האפליקציה לא משתמשת ב־Google Play Billing.
- אין עוגיות מעקב ואין עוגיית חשבון. המשחק משתמש באחסון מקומי. Socket.IO לא מוגדר ליצור עוגייה.

### למה אנחנו משתמשים בזה

- כדי להפעיל את החדר, התורות, ההתאמה, משחקים מול המחשב, וחיבור מחדש.
- כדי להציג את שם התצוגה לשאר האנשים באותו חדר.
- באינטרנט בלבד, כדי לשלוח התראת תור אם בחרתם בכך.

### כמה זמן זה נשמר

**זיכרון השרת.** חדרים, שמות, אסימוני הפעלה, קודים סודיים, ניחושים ומנויי דחיפה קיימים רק בתהליך השרת. אין מסד נתונים של חשבונות או היסטוריית משחקים. חדר נמחק כשהשחקן האחרון עוזב. אחרי ניתוק, חדר רגיל שומר את המושב 15 דקות. לובי של התאמה שומר אותו 45 שניות. כשהטיימר נגמר אתם מוסרים, ואם לא נשאר אף אחד החדר נמחק. הפעלה מחדש או פריסה מחדש של השרת מוחקות את כל החדרים.

**המכשיר.** שם התצוגה ומזהה השחקן נשארים באחסון המקומי עד שמנקים את אחסון האפליקציה (באנדרואיד, אחסון האפליקציה, כולל האחסון של ה־WebView). קוד החדר ואסימון ההפעלה נמחקים כשעוזבים או כשמסירים אתכם. הערות נמחקות כפי שתואר למעלה. גיבוי אנדרואיד של האפליקציה כבוי.

**יומני המארח.** האפליקציה לא קובעת להם תקופת שמירה.

### צדדים שלישיים

**Fly.** בניית התצוגה והשחרור לאנדרואיד מצביעות כברירת מחדל אל אפליקציית Fly בשם `nine-lock` בכתובת `https://nine-lock.fly.dev`. משתני המאגר `GAME_SERVER_URL` ו־`PUBLIC_GAME_URL` דורסים את הכתובת הזאת. כדי להחזיר את הבניות האלה אל Render, יש להגדיר את שניהם ל־`https://the-code-fs7y.onrender.com`. Fly יכול לראות תעבורה אל האפליקציה הזאת ואת יומני הפלטפורמה שלו, לפי מדיניות הפרטיות של Fly.

**Render.** שירות Render בשם `the-code` בקובץ `render.yaml` (מסלול חינמי) נשאר מוגדר. הכתובת הציבורית שלו היא `https://the-code-fs7y.onrender.com`. CORS עדיין מתיר את הכתובת הזאת. סשן דפדפן שנפתח על המארח הזה, או בניית אנדרואיד שנדרסה אליו, מדברים עם Render. Render יכול לראות תעבורה אל השירות הזה ואת יומני הפלטפורמה שלו, לפי מדיניות הפרטיות של Render.

**Google.** אפליקציית האנדרואיד לא כוללת Firebase או Google Analytics. פרסום ב־Google Play אומר ש־Google מקבלת את דף החנות ואת הקובץ שבוחרים להעלות. המאגר הזה לא מעלה ל־Play. דחיפה מהדפדפן, רק בדפדפן, עשויה לעבור דרך Firebase Cloud Messaging כשזה שירות הדחיפה של הדפדפן. Google מעבדת את המסירה הזאת לפי מדיניות הפרטיות של Google. אפליקציית האנדרואיד הנייטיב לא משתמשת ב־FCM היום.

**יעדי שיתוף.** רק אם לוחצים על שיתוף, ורק את טקסט ההזמנה.

אנחנו לא מוכרים מידע אישי.

### ילדים ומדיניות Google Play למשפחות

האפליקציה לא שואלת גיל ואין בה מצב ילדים. הבנייה הנוכחית לא רשומה בתוכנית Families של Google Play. שמות תצוגה הם מה שאדם מקליד, הם גלויים לאחרים בחדר, ואין מסנן ניבול פה. בלובי, מנהל החדר יכול להסיר שחקן.

האפליקציה מיועדת לבני 13 ומעלה. היא לא מכוונת לילדים, והיא לא בתוכנית Google Play Families. האפליקציה אינה מיועדת לילדים מתחת לגיל 13. בבנייה הזאת אין פרסומות ואין ערכת אנליטיקה. היא עדיין שולחת שם תצוגה ואסימון הפעלה לשרת.

האפליקציה לא שואלת גיל, ולכן אי אפשר להבדיל בין שם של ילד לבין כל שם תצוגה אחר. הורה יכול לכתוב אל ninelock.app@gmail.com ולבקש למחוק חדר שעדיין בזיכרון. אחרי שהחדר נעלם, לא נשאר בשרת מה למחוק.

### אבטחה

בניות שחרור מדברות עם השרת ב־HTTPS ולא מתירות תעבורה לא מוצפנת. אסימוני ההפעלה אקראיים. אין העברה באינטרנט שהיא בטוחה לחלוטין.

### הבחירות שלכם

- לעזוב חדר. זה מסיר את המושב בשרת כשהיציאה מצליחה.
- לנקות את אחסון האפליקציה כדי למחוק את השם המקומי, את מזהה השחקן, וכל מה שנשאר.
- באינטרנט, לכבות התראות. זה מבטל את המנוי במכשיר ומוחק את העותק של מנוי הדחיפה בשרת.
- אין חשבון שאפשר לייצא. מידע שנשמר רק בזיכרון נעלם כשהחדר נגמר או כשהשרת מופעל מחדש.

### שינויים

תאריך התחולה של המדיניות הזאת הוא 15 בדצמבר 2026 (15.12.2026). כשהמדיניות משתנה, גם התאריך משתנה.

### יצירת קשר

ninelock.app@gmail.com
