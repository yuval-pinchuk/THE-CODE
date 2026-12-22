# Google Play Data Safety Questionnaire (DRAFT)

**App Name:** Nine Lock  
**Last Updated:** 15 December 2026
**Publisher:** Yuval Pinchuk · **Contact:** ninelock.app@gmail.com · **Privacy policy URL:** https://nine-lock.fly.dev/privacy · **Terms:** https://nine-lock.fly.dev/terms

This document provides answers for the Google Play Console Data Safety form based on the current implementation of Nine Lock.

---

## Data Safety Overview

Does your app collect or share any of the required user data types?  
**YES** - See details below.

---

## Data Collection and Sharing

### 1. Personal Information

#### User IDs
- **Collected:** YES
- **Data Type:** A randomly generated local player identifier (`ofiny_player_id`)
- **Purpose:** App functionality (maintaining game sessions and reconnection)
- **Shared:** NO
- **Optional/Required:** Required for core functionality
- **Encrypted in transit:** YES (HTTPS/WSS)
- **User can request deletion:** YES (clear app data locally; no persistent server-side storage)

**Explanation:**  
The app generates a random unique identifier stored locally on the device. This ID is used to associate game actions with a player session and enable reconnection. It is not linked to any personal identity and is not stored permanently on our servers.

---

#### Name
- **Collected:** YES
- **Data Type:** Player display name (user-provided)
- **Purpose:** App functionality (displaying player names in multiplayer games)
- **Shared:** NO with third parties (the name is shown to the other players in the same room as part of the game; that is user-to-user display, not a transfer to a third party)
- **Optional/Required:** Required for core functionality
- **Encrypted in transit:** YES (HTTPS/WSS)
- **User can request deletion:** YES (leave the room, or email ninelock.app@gmail.com; rooms live only in server memory and disappear when the room ends or the server restarts)

**Explanation:**  
Players provide a display name when joining or creating a room. This name is visible to other players in the same room. Names are stored temporarily in server memory during active gameplay and are deleted when the room ends.

---

### 2. App Activity

#### App interactions
- **Collected:** YES
- **Data Type:** Game actions (guesses, code submissions, turn actions)
- **Purpose:** App functionality (game logic and multiplayer synchronization)
- **Shared:** NO with third parties (game state is shown to the other players in the same room as part of the game)
- **Optional/Required:** Required for core functionality
- **Encrypted in transit:** YES (HTTPS/WSS)
- **User can request deletion:** Data is ephemeral and deleted when the room ends

**Explanation:**  
Game actions (such as guessing a row/column, submitting a secret code, or marking a turn as complete) are processed by the server to maintain game state and synchronize with other players. This data is stored only in server memory during active gameplay and is deleted when the game ends.

---

### 3. Device or Other IDs

#### IP address (declare conservatively)
- **Collected:** YES (the connection's IP address reaches the server and our hosting provider, Fly.io, as part of normal network traffic)
- **Data Type:** Device or other IDs (IP address). Do **not** declare it as location.
- **Purpose:** App functionality only (carrying game traffic)
- **Shared:** NO (Fly.io acts as a service provider processing it on our behalf)
- **Optional/Required:** Required (cannot connect without it)
- **Used for advertising, analytics, tracking or personalization:** NO
- **Encrypted in transit:** YES

**Note:** The app code does not store or log IP addresses. Do not claim "processed ephemerally" for the form, because the hosting provider's platform logs may retain them under its own policy (see https://nine-lock.fly.dev/privacy §4–5).

#### Other device identifiers
- **Collected:** YES — FCM device token (Android only), only if the user turns on turn alerts
- **Purpose:** App functionality (deliver “it’s your turn” notifications via Firebase Cloud Messaging)
- **Shared:** NO for ads; Google (Firebase) processes the token as a service provider to route the message
- **Optional/Required:** Optional (only when turn alerts are turned on)
- **Encrypted in transit:** YES
- **Deleted:** when alerts are turned off, the player leaves the room, the room ends, or FCM reports the token invalid

**Note:** The locally generated player ID is not a device identifier. It is app-specific and can be reset by clearing app data. The app does not collect IMEI, Android ID, or advertising IDs.

---

### 4. Messages (Optional Feature)

#### Other user-generated content
- **Collected:** NO (the app does not support chat, messages, or user-generated content beyond game actions)

---

### 5. Location

#### Approximate location / Precise location
- **Collected:** NO

---

### 6. Photos and videos

#### Photos / Videos
- **Collected:** NO

---

### 7. Audio files

#### Music files / Voice or sound recordings / Other audio files
- **Collected:** NO

---

### 8. Files and docs

#### Files and docs
- **Collected:** NO

---

### 9. Calendar

#### Calendar events
- **Collected:** NO

---

### 10. Contacts

#### Contacts
- **Collected:** NO

---

### 11. Financial info

#### Payment info / Purchase history / Credit score / Other financial info
- **Collected:** NO (the app is free and does not support in-app purchases or payments)

---

### 12. Health and fitness

#### Health info / Fitness info
- **Collected:** NO

---

### 13. Web browsing

#### Web browsing history
- **Collected:** NO

---

### 14. App info and performance (Diagnostic Data)

#### Crash logs
- **Collected:** NO (currently not using any crash reporting service)

#### Diagnostics
- **Collected:** NO (no analytics or diagnostics SDK integrated)

**Note for future:** If crash reporting (e.g., Sentry, Crashlytics) or analytics are added in the future, this section must be updated.

---

### 15. Device or other identifiers (continued)

**Android Permissions:**
- **INTERNET**: Required for multiplayer game connectivity
- **VIBRATE**: Provides haptic feedback during gameplay (no data collected or transmitted)

### 16. Other data types

- **Collected:** NO

---

## Security Practices

### Data encryption in transit
**YES** - All data is transmitted over encrypted HTTPS and secure WebSocket (WSS) connections.

### Data encryption at rest
**NO** - There is no persistent server-side storage. All server data is in-memory and deleted when rooms end. Local device storage is managed by the operating system.

### Users can request data deletion
**YES** - Users can clear their local app data through device settings, or email ninelock.app@gmail.com (reply within 30 days). Server-side data exists only in memory and disappears when the room ends or the server restarts.

### Independent security review
**NO** - The app has not undergone an independent third-party security audit. *(Mark as YES if a review is completed before launch.)*

---

## Data Retention and Deletion

- **Local Device Data:** Player IDs, names, and room codes are stored in local storage and persist until the user clears app data or uninstalls the app.
- **Server Data:** All game room data, player sessions, and push subscriptions are stored in server memory only during active gameplay. Rooms disappear when the room ends (for example when the last player leaves) or when the server restarts.
- **No Long-Term Storage:** The app does not use a database or persistent storage for user data.

---

## Third-Party Libraries and Services

### Push Notifications (optional)
- **Web browser:** if the user turns alerts on, the browser's own Web Push service (depending on the browser, for example Google, Mozilla, Apple or Microsoft) receives the push subscription. The server keeps the subscription in memory only.
- **Android:** if the user turns alerts on, the app uses Firebase Cloud Messaging (Google). An FCM device token is sent to our server and to Google to deliver data-only turn alerts. Encrypted in transit; not used for ads. Deleted when alerts are turned off, the player leaves the room, or the room ends.
- Users can turn alerts off at any time.

### Hosting Provider
The backend is hosted on Fly.io (Frankfurt, Germany) at https://nine-lock.fly.dev. The hosting provider has access to network logs (IP addresses, request timestamps) as part of its infrastructure, under its own policy. We do not use this data for tracking or analytics.

## Open Questions / To Be Confirmed Before Submission

1. **Crash Reporting:** Will a crash reporting service (e.g., Sentry) be integrated before launch? If yes, update the "Crash logs" and "Diagnostics" sections.
2. **Analytics:** Will any analytics SDK (e.g., Google Analytics, Mixpanel) be added? If yes, disclose it here.
3. **Hosting Provider:** Fly.io is the production host. Confirm retention of its platform logs (no log shipper configured; to be verified by Codemon).
4. **Independent Security Review:** Will the app undergo a third-party security audit before launch? Update if completed.
5. **VAPID Keys:** Confirm production uses persistent VAPID keys and `VAPID_SUBJECT=mailto:ninelock.app@gmail.com` (web push only).
6. **Final Feature Set:** Confirm that no additional data collection features (e.g., user accounts, friends lists, chat) will be added before launch. If added, update this document.

---

## Notes for the Developer

- This document reflects the current implementation as of the date above.
- Google Play requires that the Data Safety form is **accurate and complete**. Misleading or incomplete disclosures can result in app removal or account suspension.
- When filling out the Data Safety form in the Play Console, use the answers above and provide clear explanations where needed.
- If the app is updated with new data collection features, the Data Safety form must be updated within 7 days of the app release.
- Always review the official Google Play Data Safety guidelines: [https://support.google.com/googleplay/android-developer/answer/10787469](https://support.google.com/googleplay/android-developer/answer/10787469)

---

## Recommendation

Since the app collects minimal data and does not use advertising, tracking, or persistent user accounts, consider highlighting these privacy-friendly aspects in the Play Store listing and marketing materials. This can be a competitive advantage.
