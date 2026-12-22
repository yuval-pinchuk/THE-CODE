# Nine Lock privacy policy / מדיניות הפרטיות של Nine Lock

**Effective date:** 15 December 2026

**תאריך תחולה:** 15 בדצמבר 2026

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
Nine Lock is a multiplayer code-guessing game (Android app, iOS app and website). **There is no account, no ads, no analytics, no cookies and no tracking.** The game runs on a server that keeps game state **in memory only**, with no database. Game rooms exist only in the server's memory and disappear when the room ends or the server restarts.

### 2. What we process
| Data | Why | Where it lives |
|---|---|---|
| **Display name** (up to 20 characters, as you typed it) | Show you to other players in the room | Server memory + your device. Visible to the other players in the room |
| **Player id and session token** (random; not an advertising or hardware id) | Return to your seat after a disconnect | Server memory + your device |
| **Room code** | Bring players together; an invite link contains it | Server memory + your device |
| **Game state:** secret codes, guesses, turns, scores | Run the game (including against the computer). Your secret code is not shown to others | Server memory only |
| **Name of a removed player** (lower case) | Stop the same name rejoining that room | Server memory until the room ends |
| **Connection data:** IP address, time, path, user agent | Carry traffic and protect the service | With our hosting provider (below). We do not store or analyse it ourselves |
| **Web Push subscription** (browser only, only if you turn alerts on) | Tell you it is your turn | Server memory |
| **FCM device token** (Android only, only if you turn turn alerts on) | Deliver “it’s your turn” notifications via Firebase Cloud Messaging when the app is in the background | Server memory while you are in a room; also processed by Google (Firebase) to route the message. Encrypted in transit. Not shared for ads |
| **Local notes and settings** (deduction notes, coin marks, preferences, tutorial state) | Convenience | Your device only; never uploaded |

**Not collected:** real name, email, phone number, location, contacts, photos, microphone, camera, payments, advertising id. **No cookies.** Third-party SDKs: Firebase Cloud Messaging (Google) on Android only, for turn alerts you opt into — no analytics, no crash reporting, no ads. The app asks for internet access and (on Android 13+) notification permission when you turn alerts on (plus vibration for haptic feedback). The clipboard is written to when you tap "Copy", never read.

### 3. Purposes and legal basis
Running the game (performing the service you asked for); security and protection of the service (legitimate interests); Web Push / Android FCM turn alerts (your consent, which you can withdraw at any time). We do not use data for advertising, profiling or sale.

### 4. Retention
- **Server:** there is no database. Game rooms and everything in them live only in server memory and disappear when the room ends (for example when the last player leaves) or when the server restarts or is redeployed. After a disconnect your seat is kept for 15 minutes (45 seconds in a matchmaking lobby). There is no game history.
- **Device:** until you clear the app's or browser's storage. The room code and session token are removed when you leave a room.
- **Hosting provider logs:** kept under the provider's policy; we do not export them.

### 5. Third parties
- **Fly.io** (server hosting, Frankfurt, Germany): sees connection metadata (such as IP address) as part of running the network. A service provider; it does not use it for its own purposes beyond operations.
- **Google Play / Apple App Store / TestFlight:** process installs, updates and crash reports under their own policies. We receive aggregated statistics only. In-app updates through Google Play (when enabled) are handled by Google.
- **Your browser's push service** (for example Google, Mozilla, Apple or Microsoft, depending on the browser): receives the Web Push subscription only if you turn alerts on in the browser.
- **Firebase Cloud Messaging (Google):** on Android only, if you turn turn alerts on, Google processes an FCM device token so we can deliver a data-only “it’s your turn” message. The token is encrypted in transit, used only for app functionality, and is not shared for advertising. It is deleted from our server when you turn alerts off, leave the room, or the room ends (and when FCM reports the token invalid).
- **Share sheet:** only if you tap "Share", and only the invite text.
- We do not sell personal information or share it for any other purpose.

### 6. International transfers
The server is in Germany; the hosting provider is a US company; the publisher is in Israel. Transfers rely on the provider's contractual and organisational safeguards.

### 7. Children
Nine Lock is for people aged **13 and over (16 and over in Germany)**. It is not directed at children and is not part of Google Play's Families program. We do not ask for age. If we learn that a person below the minimum age is playing, we will remove their data. A parent can contact us. Display names are visible to other players in the room; conduct rules are in the [Terms of Service](https://nine-lock.fly.dev/terms).

### 8. Your rights
You have the right to access, correct, delete and object to processing of your data, under the law that applies to you (in Israel, the Protection of Privacy Law; in the EU, the GDPR). Because there is no account and no database, you can usually do this yourself:
1. **Leave the room:** your seat is removed on the server.
2. **Clear the app's or browser's storage:** removes the local name, id and notes.
3. **Turn alerts off** (browser or Android): deletes the Web Push subscription or FCM device token on the server.
4. **Contact us** at ninelock.app@gmail.com with your display name, room code and time. We will reply within 30 days. We can only find data that is still in server memory, and we have no tool to delete a single room on request; restarting the server clears every room. You may also complain to the Israeli Privacy Protection Authority or your local EU data protection authority.

### 9. Security
Traffic is encrypted over HTTPS (cleartext is blocked in release builds), session tokens are random, and Android backup is off. No transmission over the internet is perfectly secure.

### 10. Changes
We will update the effective date for any material change, and show a notice in the app before a change that adds data collection. See also the [Terms of Service](https://nine-lock.fly.dev/terms).

### 11. Contact
Yuval Pinchuk, ninelock.app@gmail.com

---

## עברית

### 1. בקצרה
Nine Lock הוא משחק ניחוש קוד מרובה משתתפים (אפליקציית אנדרואיד, iOS ואתר). **אין חשבון, אין פרסומות, אין אנליטיקה, אין עוגיות ואין מעקב.** המשחק רץ על שרת שמחזיק את מצב המשחק **בזיכרון בלבד**, בלי מסד נתונים. חדרי משחק קיימים רק בזיכרון השרת ונעלמים כשהחדר נגמר או כשהשרת מופעל מחדש.

### 2. מה אנחנו מעבדים
| מידע | למה | איפה נשמר |
|---|---|---|
| **שם תצוגה** (עד 20 תווים, כפי שהקלדתם) | להציג אתכם לשחקנים בחדר | זיכרון השרת + המכשיר. גלוי לשאר שחקני החדר |
| **מזהה שחקן ואסימון הפעלה** (אקראיים, לא מזהה פרסום ולא מזהה חומרה) | לחזור לאותו מושב אחרי ניתוק | זיכרון השרת + המכשיר |
| **קוד חדר** | לצרף שחקנים; קישור הזמנה מכיל אותו | זיכרון השרת + המכשיר |
| **מצב משחק:** קודים סודיים, ניחושים, תורות, ניקוד | להפעיל את המשחק (גם מול המחשב). הקוד הסודי שלכם לא מוצג לאחרים | זיכרון השרת בלבד |
| **שם של שחקן שהוסר** (באותיות קטנות) | למנוע הצטרפות חוזרת לאותו חדר | זיכרון השרת עד שהחדר נגמר |
| **נתוני חיבור:** כתובת IP, זמן, נתיב ו-User-Agent | להעביר תעבורה ולהגן על השירות | אצל ספק האירוח (ראו להלן). אנחנו עצמנו לא שומרים ולא מנתחים אותם |
| **מנוי Web Push** (דפדפן בלבד, רק אם הפעלתם התראות) | להודיע שהגיע תורכם | זיכרון השרת |
| **אסימון FCM** (אנדרואיד בלבד, רק אם הפעלתם התראות תור) | לשלוח התראת ״תורך״ דרך Firebase Cloud Messaging כשהאפליקציה ברקע | זיכרון השרת כל עוד אתם בחדר; גם Google (Firebase) מעבד אותו לניתוב ההודעה. מוצפן בתעבורה. לא משותף לפרסום |
| **הערות והעדפות מקומיות** (הערות דדוקציה, סימוני מטבעות, העדפות, מצב הדרכה) | נוחות | המכשיר בלבד, לא מועלה |

**לא נאסף:** שם אמיתי, דוא״ל, טלפון, מיקום, אנשי קשר, תמונות, מיקרופון, מצלמה, תשלומים, מזהה פרסום. **אין עוגיות.** ערכות פיתוח (SDK) של צד שלישי: Firebase Cloud Messaging (Google) באנדרואיד בלבד, להתראות תור שאתם מפעילים — בלי אנליטיקה, בלי דיווח קריסות ובלי פרסומות. האפליקציה מבקשת הרשאת אינטרנט ו-(באנדרואיד 13+) הרשאת התראות כשמפעילים התראות תור (ובנוסף הרשאת רטט למשוב מישוש). לוח ההעתקה נכתב אליו בלחיצה על "העתק", ולא נקרא.

### 3. מטרות ובסיס חוקי
הפעלת המשחק (ביצוע השירות שביקשתם); אבטחה והגנה על השירות (אינטרס לגיטימי); התראות Web Push / FCM באנדרואיד (הסכמתכם, ניתנת לביטול בכל עת). איננו משתמשים בנתונים לפרסום, לפרופילינג או למכירה.

### 4. שמירה
- **שרת:** אין מסד נתונים. חדרי משחק וכל מה שבתוכם קיימים רק בזיכרון השרת ונעלמים כשהחדר נגמר (למשל כשהשחקן האחרון עוזב) או כשהשרת מופעל מחדש או מעודכן. אחרי ניתוק המושב נשמר 15 דקות (45 שניות בלובי התאמה). אין היסטוריית משחקים.
- **מכשיר:** עד שתנקו את אחסון האפליקציה או הדפדפן. קוד החדר והאסימון נמחקים ביציאה מהחדר.
- **יומני ספק האירוח:** נשמרים לפי מדיניות הספק; אנחנו לא מייצאים אותם.

### 5. צדדים שלישיים
- **Fly.io** (אירוח השרת, אזור פרנקפורט, גרמניה): רואה מטא-נתוני חיבור (כגון כתובת IP) כחלק מהפעלת הרשת. ספק שירות; אינו משתמש בהם לצרכיו שלו מעבר לתפעול.
- **Google Play / Apple App Store / TestFlight:** מעבדים התקנה, עדכונים ודוחות קריסה לפי מדיניותם. אנחנו מקבלים סטטיסטיקה מצטברת בלבד. עדכון בתוך האפליקציה בעזרת Google Play (כשיופעל) מתבצע על ידי Google.
- **שירות הדחיפה של הדפדפן** (למשל Google, Mozilla, Apple או Microsoft, לפי הדפדפן): מקבל את מנוי ה-Web Push רק אם הפעלתם התראות בדפדפן.
- **Firebase Cloud Messaging (Google):** באנדרואיד בלבד, אם הפעלתם התראות תור, Google מעבד אסימון FCM כדי שנוכל לשלוח הודעת נתונים בלבד מסוג ״תורך״. האסימון מוצפן בתעבורה, משמש רק לתפקוד האפליקציה, ואינו משותף לפרסום. הוא נמחק מהשרת שלנו כשמכבים התראות, עוזבים את החדר או כשהחדר מסתיים (וגם כש-FCM מדווח שהאסימון אינו תקף).
- **גיליון השיתוף:** רק אם לחצתם "שתף", ורק טקסט ההזמנה.
- אנחנו לא מוכרים ולא משתפים מידע אישי לשום מטרה אחרת.

### 6. העברה בינלאומית
השרת נמצא בגרמניה; ספק האירוח הוא חברה אמריקאית; המפרסם בישראל. ההעברות נשענות על ההגנות החוזיות והארגוניות של הספק.

### 7. ילדים
האפליקציה מיועדת לבני **13 ומעלה (16 ומעלה בגרמניה)**. היא לא מכוונת לילדים ולא בתוכנית Families של Google Play. איננו שואלים גיל. אם נודע לנו שמישהו מתחת לגיל המינימום משחק, נסיר את נתוניו. הורה יכול לפנות אלינו. שמות תצוגה גלויים לשחקנים בחדר; כללי ההתנהגות ב[תנאי השימוש](https://nine-lock.fly.dev/terms).

### 8. הזכויות שלכם
יש לכם זכות לעיין במידע, לתקן אותו, למחוק אותו ולהתנגד לעיבוד, לפי החוק החל עליכם (בישראל: חוק הגנת הפרטיות; באיחוד: GDPR). מכיוון שאין חשבון ואין מסד נתונים, זה בדרך כלל מתבצע בעצמכם:
1. **עזבו את החדר:** המושב מוסר בשרת.
2. **נקו את אחסון האפליקציה/הדפדפן:** מוחק שם, מזהה והערות מקומיים.
3. **כבו התראות** (דפדפן או אנדרואיד): מוחק את מנוי ה-Web Push או את אסימון ה-FCM בשרת.
4. **פנו אלינו** ל-ninelock.app@gmail.com עם שם התצוגה, קוד החדר והשעה. נשיב תוך 30 יום. נוכל לאתר מידע רק אם הוא עדיין בזיכרון השרת, ואין לנו כלי למחיקת חדר בודד לפי בקשה; הפעלה מחדש של השרת מנקה את כל החדרים. ניתן גם להגיש תלונה לרשות להגנת הפרטיות בישראל או לרשות להגנת מידע באיחוד.

### 9. אבטחה
תעבורה מוצפנת ב-HTTPS (בבניות שחרור תעבורה לא מוצפנת חסומה), אסימוני הפעלה אקראיים, גיבוי אנדרואיד כבוי. אין אבטחה מושלמת ברשת.

### 10. שינויים
נעדכן את תאריך התחולה בכל שינוי מהותי, ובשינוי שמוסיף איסוף מידע נציג הודעה באפליקציה לפני כן. ראו גם את [תנאי השימוש](https://nine-lock.fly.dev/terms).

### 11. יצירת קשר
Yuval Pinchuk (יובל פינצ'וק), ninelock.app@gmail.com
