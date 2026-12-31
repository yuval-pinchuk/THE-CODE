# Nine Lock privacy policy / מדיניות הפרטיות של Nine Lock

**Effective date:** 31.12.2026

**תאריך תחולה:** 31.12.2026

**Publisher and data controller:** Yuval Pinchuk (Israel)

**מפרסם ובעל המאגר:** Yuval Pinchuk (Israel)

**Contact:** ninelock.app@gmail.com (we reply within 30 days)

**יצירת קשר:** ninelock.app@gmail.com (נענה תוך 30 יום)

**App:** Nine Lock · Android application id `com.yuvalpinchuk.ninelock`

**אפליקציה:** Nine Lock · Android application id `com.yuvalpinchuk.ninelock`

**Public URLs:** https://nine-lock.fly.dev/privacy · https://nine-lock.fly.dev/terms

**כתובות ציבוריות:** https://nine-lock.fly.dev/privacy · https://nine-lock.fly.dev/terms

---

## English

### 1. In short
Nine Lock is a multiplayer code-guessing game (Android app, iOS app and website). You play as a guest player: there is no sign-up, no password, no email and no real name. **There are no ads, no analytics and no tracking.** We use one strictly necessary cookie on the website to recognise your device (see §2a).

Your guest player is stored on our server in a database, so that your @handle, friends, statistics, achievements, daily and weekend challenges, and messages between friends keep working between visits. Game rooms themselves run in the server's memory. Your @handle is your only public identity in the game.

### 2. What we process
| Data | Why | Where it lives | How long | What you can do |
|---|---|---|---|---|
| **Guest player record:** random player id, a one-way hash of your random device token, display name (up to 24 characters), @handle (3–16 characters) and when it was changed, avatar, "hide online status" choice, creation time and last-seen time | Keep you as the same player between visits; show your @handle and avatar to others | Server database; the device token is also stored on your device | While your player exists, until you delete it (or it is released, see §4) | Change your @handle or avatar; **Settings → Delete account** |
| **Device token** (random; not an advertising or hardware id) | Prove to the server that you are this player | Your device; on the website also in the cookie `ninelock_dt` (see §2a). The server keeps only a hash | Until you clear storage, delete the cookie or delete your account | Clear storage or delete your account |
| **Device cookie** `ninelock_dt` (website only) | See §2a | Your browser | Up to 400 days from your last visit | Delete it in your browser settings |
| **Browser type** (one word: `app`, `whatsapp`, `other_inapp` or `browser`), saved when your player is created. Not the full user agent, not a fingerprint | Understand where lost-nickname problems come from, and spot temporary sessions | Server database | While your player exists | Delete your account |
| **Recovery code** (optional; only a one-way hash is stored) | Restore your player on another device or after storage is cleared | Server database | While your player exists; replaced when you create a new code | Create a new code (the old one stops working) or delete your account |
| **Previous @handles** you changed away from, and when they unlock | Keep your old @handle reserved for you for 30 days | Server database | 30 days after the change, or until you delete your account | Delete your account |
| **Friends, friend requests and blocks:** who asked, who accepted, status and times | Friend list, friend requests, blocking | Server database | While the friendship, request or block exists, or until either player is deleted | Remove a friend, cancel or decline a request, unblock |
| **Direct messages between friends** (text up to 300 characters, stickers, room invites), mute settings and when you last read a conversation | Let friends chat and invite each other | Server database | Messages: **30 days** after sending. Mute and read settings: while your player exists | Delete your account |
| **Room invites to friends** | Invite a friend to your room | Server database | Expire after 10 minutes; deleted 30 days after creation | — |
| **Abuse reports** (who reported whom, reason, optional details up to 300 characters, a link to the reported message, status) | Handle reports of spam, harassment or offensive content | Server database | While both the reporter's and the reported player's accounts exist; deleted when either account is deleted | Contact us |
| **Statistics and match history:** for each multiplayer or computer game, the mode, difficulty, result, number of guesses, medals, place and times; totals such as games, solves, streaks and wins per difficulty | Your profile statistics and friends' leaderboards | Server database | While your player exists | Hide your statistics from other players (Settings); delete your account |
| **Achievements** unlocked, when, and whether you have seen them | Achievements and their rewards | Server database | While your player exists | Delete your account |
| **Daily, archive and weekend challenges:** date, status, start and finish times, solve time, your guesses, rewards and when they were claimed; daily streak | Run the challenges, streaks and leaderboards | Server database | While your player exists | Delete your account |
| **Shop consumables:** streak freezes, archive tickets and hints you hold, coins spent on them, and a log of each purchase and use | Keep your consumables across devices | Server database | While your player exists | Delete your account |
| **Gift code redemptions:** which code you redeemed, how many coins, when | Stop a code being redeemed twice and keep a record of gifts | Server database | Deleted with your account; the gift code's redemption count is kept so limits still apply | Contact us |
| **Display name in a room** (up to 20 characters, as you typed it) and **in-room chat messages** | Show you to other players in the room; chat in the room | Server memory + your device. Visible to the other players in the room | Until the room ends or the server restarts | Leave the room |
| **Player id and session token for a room**, room code | Return to your seat after a disconnect; bring players together (an invite link contains the room code) | Server memory + your device | Until the room ends or the server restarts | Leave the room |
| **Device id** (random, per installation) | Stop a removed player rejoining the same room from the same device, and matchmaking | Server memory (room) + your device | Until the room ends or the server restarts | — |
| **Game state:** secret codes, guesses, turns, scores | Run the game (including against the computer). Your secret code is not shown to others | Server memory only | Until the room ends or the server restarts | — |
| **Connection data:** IP address, time, path, user agent | Carry traffic and protect the service (including limits on repeated requests, held briefly in server memory) | With our hosting provider (below) | Under the provider's policy | — |
| **Web Push subscription** (browser only, only if you turn alerts on) | Tell you it is your turn | Server memory | Until you turn alerts off, leave the room or the room ends | Turn alerts off |
| **FCM device token** (Android only, only if you turn alerts on) | Deliver "it's your turn", friend request, room invite and message notifications via Firebase Cloud Messaging | Server memory; also processed by Google (Firebase). Encrypted in transit. Not shared for ads | Until you turn alerts off, leave the room, the room ends, the server restarts, or FCM reports the token invalid | Turn alerts off |
| **Local data on your device:** coin balance and owned cosmetics, deduction notes, coin marks, preferences (language, sound, vibration, theme), tutorial state, cached statistics | Convenience and your coin economy | Your device only; never uploaded (your avatar is uploaded, see above) | Until you clear the app's or browser's storage | Clear storage |

**What other players can see:** your @handle and avatar; your display name in a room; your statistics, achievements and streaks on your profile, unless you turn off "show statistics" in Settings (this applies to friends too); your place, @handle, avatar and result on leaderboards (daily, weekend and friends' leaderboards; only players with an @handle are listed); whether you are online, unless you hide your online status; and the messages you send them.

**Not collected:** real name, email, phone number, location, contacts, photos, microphone, camera, payments, advertising id. **No advertising, analytics or third-party cookies.** Third-party SDKs: Firebase Cloud Messaging (Google) on Android only, for alerts you opt into — no analytics, no crash reporting, no ads. The app asks for internet access and (on Android 13+) notification permission when you turn alerts on (plus vibration for haptic feedback). The clipboard is written to when you tap "Copy", never read.

### 2a. Cookies
On the website we set one first-party cookie, `ninelock_dt` (HttpOnly, Secure, SameSite=Lax). It holds the same random device token that the game also keeps in your browser's local storage, and it is strictly necessary: it only identifies your device to our server so the game can return you to the same player and keep your @handle, even if the browser clears its local storage. It is not used for advertising, analytics or tracking, is not shared, and is never set by a third party. Because it is strictly necessary, no consent banner is shown. It expires 400 days after your last visit and is renewed when you use the game. The Android and iOS apps do not use it. You can delete it at any time in your browser settings; you will then start as a new guest, and your previous player follows the rules in §4.

### 3. Purposes and legal basis
Running the game and its social features (performing the service you asked for); security and protection of the service, including abuse reports and limits on repeated requests (legitimate interests); understanding lost-nickname problems from the browser type (legitimate interests); Web Push / Android FCM alerts (your consent, which you can withdraw at any time). We do not use data for advertising, profiling or sale.

### 4. Retention
- **Your player and its data:** kept in the server database while your player exists. **Settings → Delete account** deletes your player and the data linked to it (friends, requests, blocks, messages, statistics, achievements, challenges, consumables, recovery code, gift code redemptions, and abuse reports involving you as reporter or reported). The gift code's redemption count is kept so redemption limits still apply.
- **Abuse reports:** kept while both the reporter's and the reported player's accounts exist, and deleted when either account is deleted.
- **Security and backups:** data is encrypted at rest. Automatic daily backups are kept for 5 days.
- **Temporary guest players:** if a player was created in a session that looks temporary (for example private browsing or an in-app browser), and the device does not come back within **72 hours**, and the player has no accepted friends, no gifts, no coins spent and at most 10 games, we delete that player automatically. Its @handle becomes free for others, and any pending friend requests to or from it are deleted together with the released player. This applies only to players created after this change went live.
- **Direct messages:** deleted 30 days after they are sent. **Room invites:** expire after 10 minutes and are deleted 30 days after creation. A cleanup runs regularly on the server.
- **Previous @handles:** reserved for 30 days after you change them.
- **Rooms:** game rooms, in-room chat and everything in them live only in server memory and disappear when the room ends (for example when the last player leaves) or when the server restarts or is redeployed. After a disconnect your seat is kept for 15 minutes (45 seconds in a matchmaking lobby).
- **Device:** until you clear the app's or browser's storage. The room code and room session token are removed when you leave a room.
- **Hosting provider logs:** kept under the provider's policy; we do not export them.

### 5. Third parties
- **Fly.io** (server hosting and database storage, Frankfurt, Germany): sees connection metadata (such as IP address) as part of running the network. A service provider; it does not use it for its own purposes beyond operations.
- **Google Play / Apple App Store / TestFlight:** process installs, updates and crash reports under their own policies. We receive aggregated statistics only. In-app updates through Google Play (when enabled) are handled by Google.
- **Your browser's push service** (for example Google, Mozilla, Apple or Microsoft, depending on the browser): receives the Web Push subscription only if you turn alerts on in the browser.
- **Firebase Cloud Messaging (Google):** on Android only, if you turn alerts on, Google processes an FCM device token so we can deliver data-only notifications (your turn, friend requests, room invites, messages). The token is encrypted in transit, used only for app functionality, and is not shared for advertising. It is deleted from our server when you turn alerts off, leave the room, or the room ends (and when FCM reports the token invalid).
- **Share sheet:** only if you tap "Share", and only the invite text.
- We do not sell personal information or share it for any other purpose.

### 6. International transfers
The server and database are in Germany; the hosting provider is a US company; the publisher is in Israel. Transfers rely on the provider's contractual and organisational safeguards.

### 7. Children
Nine Lock is for people aged **13 and over (16 and over in Germany)**. It is not directed at children and is not part of Google Play's Families program. We do not ask for age. If we learn that a person below the minimum age is playing, we will remove their data. A parent can contact us. @handles, avatars and display names are visible to other players; conduct rules are in the [Terms of Service](https://nine-lock.fly.dev/terms).

### 8. Your rights
You have the right to access, correct, delete and object to processing of your data, under the law that applies to you (in Israel, the Protection of Privacy Law; in the EU, the GDPR). You can do most of this yourself:
1. **Delete your account:** **Settings → Delete account**. Your player, @handle, friends, requests and linked data are deleted from the server, and the app starts again as a new guest.
2. **Change your @handle or avatar**, and choose whether other players see your statistics or online status, in Settings and your profile.
3. **Leave the room:** your seat is removed on the server.
4. **Clear the app's or browser's storage:** removes local data such as your device token, coins, cosmetics and notes. On the website, the cookie may still return you to the same player.
5. **Delete the cookie** in your browser settings: you will start as a new guest. Your old player follows the rules in §4.
6. **Turn alerts off** (browser or Android): deletes the Web Push subscription or FCM device token on the server.
7. **Contact us** at ninelock.app@gmail.com with your @handle. We will reply within 30 days, and can give you a copy of your data or delete it on request. You may also complain to the Israeli Privacy Protection Authority or your local EU data protection authority.

### 9. Security
Traffic is encrypted over HTTPS (cleartext is blocked in release builds), data is encrypted at rest, device tokens and recovery codes are random and stored on the server only as one-way hashes, the device cookie is HttpOnly and Secure, and Android backup is off. Automatic daily backups are kept for 5 days. No transmission over the internet is perfectly secure.

### 10. Changes
We will update the effective date for any material change, and show a notice in the app before a change that adds data collection. See also the [Terms of Service](https://nine-lock.fly.dev/terms).

### 11. Contact
Yuval Pinchuk, ninelock.app@gmail.com

---

## עברית

### 1. בקצרה
Nine Lock הוא משחק ניחוש קוד מרובה משתתפים (אפליקציית אנדרואיד, אפליקציית iOS ואתר). משחקים בו כשחקני אורח: אין הרשמה, אין סיסמה, אין דוא״ל ואין שם אמיתי. **אין פרסומות, אין אנליטיקה ואין מעקב.** באתר אנחנו משתמשים בעוגייה הכרחית אחת כדי לזהות את המכשיר (ראו §2א).

שחקן האורח נשמר אצלנו בשרת, במסד נתונים, כדי שה-@handle, החברים, הסטטיסטיקות, ההישגים, האתגרים היומיים ואתגרי סוף השבוע וההודעות בין חברים ימשיכו לעבוד בין ביקורים. חדרי המשחק עצמם רצים בזיכרון השרת. ה-@handle הוא הזהות הציבורית היחידה שלכם במשחק.

### 2. מה אנחנו מעבדים
| מידע | למה | איפה נשמר | כמה זמן | מה אפשר לעשות |
|---|---|---|---|---|
| **רשומת שחקן אורח:** מזהה שחקן אקראי, גיבוב חד-כיווני של אסימון המכשיר האקראי, שם תצוגה (עד 24 תווים), @handle (3–16 תווים) ומתי שונה, אווטאר, הבחירה "להסתיר סטטוס מחובר", זמן יצירה וזמן פעילות אחרונה | לשמור אתכם כאותו שחקן בין ביקורים, ולהציג לאחרים את ה-@handle והאווטאר | מסד הנתונים בשרת; אסימון המכשיר נשמר גם במכשיר | כל עוד השחקן קיים, עד שמוחקים אותו (או עד שהוא משוחרר, ראו §4) | לשנות @handle או אווטאר; **הגדרות ← מחיקת החשבון** |
| **אסימון מכשיר** (אקראי, לא מזהה פרסום ולא מזהה חומרה) | להוכיח לשרת שזה השחקן | המכשיר; באתר גם בעוגייה `ninelock_dt` (ראו §2א). השרת שומר רק גיבוב | עד שמנקים את האחסון, מוחקים את העוגייה או מוחקים את החשבון | לנקות את האחסון או למחוק את החשבון |
| **עוגיית מכשיר** `ninelock_dt` (באתר בלבד) | ראו §2א | הדפדפן | עד 400 יום מהביקור האחרון | למחוק בהגדרות הדפדפן |
| **סוג דפדפן** (מילה אחת: `app`, `whatsapp`, `other_inapp` או `browser`), נשמר כשהשחקן נוצר. לא ה-User-Agent המלא ולא טביעת אצבע | להבין מאיפה מגיעות בעיות של כינוי שאבד, ולזהות סשנים זמניים | מסד הנתונים בשרת | כל עוד השחקן קיים | למחוק את החשבון |
| **קוד שחזור** (אופציונלי; נשמר רק גיבוב חד-כיווני) | לשחזר את השחקן במכשיר אחר או אחרי ניקוי האחסון | מסד הנתונים בשרת | כל עוד השחקן קיים; מוחלף כשיוצרים קוד חדש | ליצור קוד חדש (הקוד הישן מפסיק לעבוד) או למחוק את החשבון |
| **@handles קודמים** שהחלפתם, ומתי הם משתחררים | לשמור לכם את ה-@handle הקודם למשך 30 יום | מסד הנתונים בשרת | 30 יום אחרי ההחלפה, או עד מחיקת החשבון | למחוק את החשבון |
| **חברים, בקשות חברות וחסימות:** מי ביקש, מי אישר, סטטוס וזמנים | רשימת חברים, בקשות חברות וחסימה | מסד הנתונים בשרת | כל עוד החברות, הבקשה או החסימה קיימות, או עד שאחד השחקנים נמחק | להסיר חבר, לבטל או לדחות בקשה, לבטל חסימה |
| **הודעות ישירות בין חברים** (טקסט עד 300 תווים, מדבקות, הזמנות לחדר), הגדרות השתקה ומועד הקריאה האחרון של שיחה | לאפשר לחברים להתכתב ולהזמין זה את זה | מסד הנתונים בשרת | הודעות: **30 יום** מהשליחה. השתקה וקריאה: כל עוד השחקן קיים | למחוק את החשבון |
| **הזמנות לחדר לחברים** | להזמין חבר לחדר | מסד הנתונים בשרת | פגות אחרי 10 דקות; נמחקות 30 יום אחרי היצירה | — |
| **דיווחים על שימוש לרעה** (מי דיווח על מי, סיבה, פירוט אופציונלי עד 300 תווים, קישור להודעה שדווחה, סטטוס) | לטפל בדיווחים על ספאם, הטרדה או תוכן פוגעני | מסד הנתונים בשרת | כל עוד חשבונות המדווח והמדווח עליו קיימים; נמחקים כשאחד מהחשבונות נמחק | לפנות אלינו |
| **סטטיסטיקות והיסטוריית משחקים:** לכל משחק מרובה משתתפים או מול המחשב: מצב, רמת קושי, תוצאה, מספר ניחושים, מדליות, מקום וזמנים; סיכומים כמו משחקים, פתרונות, רצפים וניצחונות לפי רמת קושי | סטטיסטיקות הפרופיל ולוחות המובילים של החברים | מסד הנתונים בשרת | כל עוד השחקן קיים | להסתיר את הסטטיסטיקות משחקנים אחרים (הגדרות); למחוק את החשבון |
| **הישגים** שנפתחו, מתי, והאם כבר נראו | הישגים והפרסים שלהם | מסד הנתונים בשרת | כל עוד השחקן קיים | למחוק את החשבון |
| **אתגר יומי, ארכיון וסוף שבוע:** תאריך, סטטוס, זמני התחלה וסיום, זמן פתרון, הניחושים, פרסים ומתי נאספו; רצף יומי | להפעיל את האתגרים, הרצפים ולוחות המובילים | מסד הנתונים בשרת | כל עוד השחקן קיים | למחוק את החשבון |
| **פריטים מתכלים מהחנות:** הקפאות רצף, כרטיסי ארכיון ורמזים שברשותכם, מטבעות שהוצאו עליהם, ויומן של כל קנייה ושימוש | לשמור את הפריטים בין מכשירים | מסד הנתונים בשרת | כל עוד השחקן קיים | למחוק את החשבון |
| **מימוש קודי מתנה:** איזה קוד מומש, כמה מטבעות ומתי | למנוע מימוש כפול של קוד ולשמור רישום של מתנות | מסד הנתונים בשרת | נמחק עם החשבון; מונה המימושים של הקוד נשמר כדי שמגבלות המימוש ימשיכו לחול | לפנות אלינו |
| **שם תצוגה בחדר** (עד 20 תווים, כפי שהקלדתם) ו**הודעות צ׳אט בחדר** | להציג אתכם לשחקנים בחדר; צ׳אט בחדר | זיכרון השרת + המכשיר. גלוי לשאר שחקני החדר | עד שהחדר נגמר או שהשרת מופעל מחדש | לעזוב את החדר |
| **מזהה שחקן ואסימון הפעלה של חדר**, קוד חדר | לחזור לאותו מושב אחרי ניתוק; לצרף שחקנים (קישור הזמנה מכיל את קוד החדר) | זיכרון השרת + המכשיר | עד שהחדר נגמר או שהשרת מופעל מחדש | לעזוב את החדר |
| **מזהה מכשיר** (אקראי, לכל התקנה) | למנוע משחקן שהוסר להצטרף שוב לאותו חדר מאותו מכשיר, ולהתאמת משחקים | זיכרון השרת (חדר) + המכשיר | עד שהחדר נגמר או שהשרת מופעל מחדש | — |
| **מצב משחק:** קודים סודיים, ניחושים, תורות, ניקוד | להפעיל את המשחק (גם מול המחשב). הקוד הסודי שלכם לא מוצג לאחרים | זיכרון השרת בלבד | עד שהחדר נגמר או שהשרת מופעל מחדש | — |
| **נתוני חיבור:** כתובת IP, זמן, נתיב ו-User-Agent | להעביר תעבורה ולהגן על השירות (כולל הגבלת בקשות חוזרות, שנשמרת זמן קצר בזיכרון השרת) | אצל ספק האירוח (ראו להלן) | לפי מדיניות הספק | — |
| **מנוי Web Push** (דפדפן בלבד, רק אם הפעלתם התראות) | להודיע שהגיע תורכם | זיכרון השרת | עד שמכבים התראות, עוזבים את החדר או שהחדר נגמר | לכבות התראות |
| **אסימון FCM** (אנדרואיד בלבד, רק אם הפעלתם התראות) | לשלוח התראות ״תורך״, בקשת חברות, הזמנה לחדר והודעה דרך Firebase Cloud Messaging | זיכרון השרת; גם Google (Firebase) מעבד אותו. מוצפן בתעבורה. לא משותף לפרסום | עד שמכבים התראות, עוזבים את החדר, החדר נגמר, השרת מופעל מחדש, או ש-FCM מדווח שהאסימון אינו תקף | לכבות התראות |
| **מידע מקומי במכשיר:** יתרת מטבעות ופריטי אווטאר שבבעלותכם, הערות דדוקציה, סימוני מטבעות, העדפות (שפה, צליל, רטט, ערכת נושא), מצב הדרכה, עותק שמור של סטטיסטיקות | נוחות וכלכלת המטבעות | המכשיר בלבד, לא מועלה (האווטאר כן מועלה, ראו למעלה) | עד שמנקים את אחסון האפליקציה או הדפדפן | לנקות את האחסון |

**מה שחקנים אחרים רואים:** את ה-@handle והאווטאר; את שם התצוגה בחדר; את הסטטיסטיקות, ההישגים והרצפים בפרופיל, אלא אם כיביתם את הצגת הסטטיסטיקות בהגדרות (זה חל גם על חברים); את המקום, ה-@handle, האווטאר והתוצאה בלוחות המובילים (יומי, סוף שבוע וחברים; רק שחקנים עם @handle מופיעים); אם אתם מחוברים, אלא אם הסתרתם את הסטטוס; ואת ההודעות ששלחתם להם.

**לא נאסף:** שם אמיתי, דוא״ל, טלפון, מיקום, אנשי קשר, תמונות, מיקרופון, מצלמה, תשלומים, מזהה פרסום. **אין עוגיות פרסום, אנליטיקה או צד שלישי.** ערכות פיתוח (SDK) של צד שלישי: Firebase Cloud Messaging (Google) באנדרואיד בלבד, להתראות שאתם מפעילים — בלי אנליטיקה, בלי דיווח קריסות ובלי פרסומות. האפליקציה מבקשת הרשאת אינטרנט ו-(באנדרואיד 13+) הרשאת התראות כשמפעילים התראות (ובנוסף הרשאת רטט למשוב מישוש). לוח ההעתקה נכתב אליו בלחיצה על "העתק", ולא נקרא.

### 2א. עוגיות
באתר אנחנו מגדירים עוגייה אחת של צד ראשון, `ninelock_dt` (HttpOnly, Secure, SameSite=Lax). היא מכילה את אותו אסימון מכשיר אקראי שהמשחק שומר גם באחסון המקומי של הדפדפן, והיא הכרחית: היא רק מזהה את המכשיר מול השרת, כדי שהמשחק יחזיר אתכם לאותו שחקן וישמור את ה-@handle, גם אם הדפדפן מנקה את האחסון המקומי. היא לא משמשת לפרסום, לאנליטיקה או למעקב, לא משותפת, ואף צד שלישי לא מגדיר אותה. מכיוון שהיא הכרחית, לא מוצג באנר הסכמה. היא פגה 400 יום אחרי הביקור האחרון ומתחדשת כשמשתמשים במשחק. אפליקציות אנדרואיד ו-iOS לא משתמשות בה. אפשר למחוק אותה בכל רגע בהגדרות הדפדפן; אחרי המחיקה תתחילו כאורח חדש, והשחקן הקודם יטופל לפי הכללים ב-§4.

### 3. מטרות ובסיס חוקי
הפעלת המשחק והפיצ׳רים החברתיים (ביצוע השירות שביקשתם); אבטחה והגנה על השירות, כולל דיווחים על שימוש לרעה והגבלת בקשות חוזרות (אינטרס לגיטימי); הבנת בעיות של כינוי שאבד לפי סוג הדפדפן (אינטרס לגיטימי); התראות Web Push / FCM באנדרואיד (הסכמתכם, ניתנת לביטול בכל עת). איננו משתמשים בנתונים לפרסום, לפרופילינג או למכירה.

### 4. שמירה
- **השחקן והמידע שלו:** נשמרים במסד הנתונים בשרת כל עוד השחקן קיים. **הגדרות ← מחיקת החשבון** מוחק את השחקן ואת המידע שמקושר אליו (חברים, בקשות, חסימות, הודעות, סטטיסטיקות, הישגים, אתגרים, פריטים מתכלים, קוד שחזור, מימושי קודי מתנה, ודיווחים על שימוש לרעה שבהם אתם מדווחים או מדווחים עליהם). מונה המימושים של קוד המתנה נשמר כדי שמגבלות המימוש ימשיכו לחול.
- **דיווחים על שימוש לרעה:** נשמרים כל עוד חשבונות המדווח והמדווח עליו קיימים, ונמחקים כשאחד מהחשבונות נמחק.
- **אבטחה וגיבויים:** הנתונים מוצפנים במנוחה. גיבויים יומיים אוטומטיים נשמרים למשך 5 ימים.
- **שחקני אורח זמניים:** אם שחקן נוצר בסשן שנראה זמני (למשל גלישה בסתר או דפדפן פנימי של אפליקציה), המכשיר לא חזר תוך **72 שעות**, ולשחקן אין חברים מאושרים, מתנות או מטבעות שהוצאו, והוא שיחק לכל היותר 10 משחקים, השחקן נמחק אוטומטית. ה-@handle שלו מתפנה לאחרים, ובקשות חברות ממתינות אליו או ממנו נמחקות יחד עם השחקן ששוחרר. זה חל רק על שחקנים שנוצרו אחרי שהשינוי הזה עלה.
- **הודעות ישירות:** נמחקות 30 יום אחרי השליחה. **הזמנות לחדר:** פגות אחרי 10 דקות ונמחקות 30 יום אחרי היצירה. ניקוי רץ בשרת באופן קבוע.
- **@handles קודמים:** שמורים לכם 30 יום אחרי ההחלפה.
- **חדרים:** חדרי משחק, צ׳אט בחדר וכל מה שבתוכם קיימים רק בזיכרון השרת ונעלמים כשהחדר נגמר (למשל כשהשחקן האחרון עוזב) או כשהשרת מופעל מחדש או מעודכן. אחרי ניתוק המושב נשמר 15 דקות (45 שניות בלובי התאמה).
- **מכשיר:** עד שמנקים את אחסון האפליקציה או הדפדפן. קוד החדר ואסימון ההפעלה של החדר נמחקים ביציאה מהחדר.
- **יומני ספק האירוח:** נשמרים לפי מדיניות הספק; אנחנו לא מייצאים אותם.

### 5. צדדים שלישיים
- **Fly.io** (אירוח השרת ואחסון מסד הנתונים, אזור פרנקפורט, גרמניה): רואה מטא-נתוני חיבור (כגון כתובת IP) כחלק מהפעלת הרשת. ספק שירות; אינו משתמש בהם לצרכיו שלו מעבר לתפעול.
- **Google Play / Apple App Store / TestFlight:** מעבדים התקנה, עדכונים ודוחות קריסה לפי מדיניותם. אנחנו מקבלים סטטיסטיקה מצטברת בלבד. עדכון בתוך האפליקציה בעזרת Google Play (כשיופעל) מתבצע על ידי Google.
- **שירות הדחיפה של הדפדפן** (למשל Google, Mozilla, Apple או Microsoft, לפי הדפדפן): מקבל את מנוי ה-Web Push רק אם הפעלתם התראות בדפדפן.
- **Firebase Cloud Messaging (Google):** באנדרואיד בלבד, אם הפעלתם התראות, Google מעבד אסימון FCM כדי שנוכל לשלוח התראות נתונים בלבד (תור, בקשות חברות, הזמנות לחדר, הודעות). האסימון מוצפן בתעבורה, משמש רק לתפקוד האפליקציה, ואינו משותף לפרסום. הוא נמחק מהשרת שלנו כשמכבים התראות, עוזבים את החדר או כשהחדר מסתיים (וגם כש-FCM מדווח שהאסימון אינו תקף).
- **גיליון השיתוף:** רק אם לחצתם "שתף", ורק טקסט ההזמנה.
- אנחנו לא מוכרים ולא משתפים מידע אישי לשום מטרה אחרת.

### 6. העברה בינלאומית
השרת ומסד הנתונים נמצאים בגרמניה; ספק האירוח הוא חברה אמריקאית; המפרסם בישראל. ההעברות נשענות על ההגנות החוזיות והארגוניות של הספק.

### 7. ילדים
האפליקציה מיועדת לבני **13 ומעלה (16 ומעלה בגרמניה)**. היא לא מכוונת לילדים ולא בתוכנית Families של Google Play. איננו שואלים גיל. אם נודע לנו שמישהו מתחת לגיל המינימום משחק, נסיר את נתוניו. הורה יכול לפנות אלינו. @handles, אווטארים ושמות תצוגה גלויים לשחקנים אחרים; כללי ההתנהגות ב[תנאי השימוש](https://nine-lock.fly.dev/terms).

### 8. הזכויות שלכם
יש לכם זכות לעיין במידע, לתקן אותו, למחוק אותו ולהתנגד לעיבוד, לפי החוק החל עליכם (בישראל: חוק הגנת הפרטיות; באיחוד: GDPR). את רוב זה אפשר לעשות בעצמכם:
1. **מחיקת החשבון:** **הגדרות ← מחיקת החשבון**. השחקן, ה-@handle, החברים, הבקשות והמידע המקושר נמחקים מהשרת, והאפליקציה מתחילה שוב כאורח חדש.
2. **שינוי @handle או אווטאר**, ובחירה אם שחקנים אחרים רואים את הסטטיסטיקות או את הסטטוס המחובר, בהגדרות ובפרופיל.
3. **עזיבת החדר:** המושב מוסר בשרת.
4. **ניקוי אחסון האפליקציה או הדפדפן:** מוחק מידע מקומי כמו אסימון המכשיר, מטבעות, פריטי אווטאר והערות. באתר, ייתכן שהעוגייה עדיין תחזיר אתכם לאותו שחקן.
5. **מחיקת העוגייה** בהגדרות הדפדפן: תתחילו כאורח חדש. השחקן הקודם יטופל לפי §4.
6. **כיבוי התראות** (דפדפן או אנדרואיד): מוחק את מנוי ה-Web Push או את אסימון ה-FCM בשרת.
7. **פנייה אלינו** ל-ninelock.app@gmail.com עם ה-@handle. נשיב תוך 30 יום, ונוכל לתת עותק של המידע או למחוק אותו לפי בקשה. אפשר גם להגיש תלונה לרשות להגנת הפרטיות בישראל או לרשות להגנת מידע באיחוד.

### 9. אבטחה
תעבורה מוצפנת ב-HTTPS (בבניות שחרור תעבורה לא מוצפנת חסומה), הנתונים מוצפנים במנוחה, אסימוני מכשיר וקודי שחזור אקראיים ונשמרים בשרת רק כגיבוב חד-כיווני, עוגיית המכשיר היא HttpOnly ו-Secure, וגיבוי אנדרואיד כבוי. גיבויים יומיים אוטומטיים נשמרים למשך 5 ימים. אין אבטחה מושלמת ברשת.

### 10. שינויים
נעדכן את תאריך התחולה בכל שינוי מהותי, ובשינוי שמוסיף איסוף מידע נציג הודעה באפליקציה לפני כן. ראו גם את [תנאי השימוש](https://nine-lock.fly.dev/terms).

### 11. יצירת קשר
Yuval Pinchuk (יובל פינצ'וק), ninelock.app@gmail.com
