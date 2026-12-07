# Google Play Data Safety Questionnaire (DRAFT)

**App Name:** PIN CODE (provisional)  
**Last Updated:** [DATE]

This document provides answers for the Google Play Console Data Safety form based on the current implementation of PIN CODE.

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
- **User can request deletion:** YES (users can clear app data locally; no persistent server-side storage)

**Explanation:**  
The app generates a random unique identifier stored locally on the device. This ID is used to associate game actions with a player session and enable reconnection. It is not linked to any personal identity and is not stored permanently on our servers.

---

#### Name
- **Collected:** YES
- **Data Type:** Player display name (user-provided)
- **Purpose:** App functionality (displaying player names in multiplayer games)
- **Shared:** YES - with other users in the same game room
- **Optional/Required:** Required for core functionality
- **Encrypted in transit:** YES (HTTPS/WSS)
- **User can request deletion:** YES (data is deleted when the room ends or the player leaves)

**Explanation:**  
Players provide a display name when joining or creating a room. This name is visible to other players in the same room. Names are stored temporarily in server memory during active gameplay and are deleted when the room ends.

---

### 2. App Activity

#### App interactions
- **Collected:** YES
- **Data Type:** Game actions (guesses, code submissions, turn actions)
- **Purpose:** App functionality (game logic and multiplayer synchronization)
- **Shared:** YES - with other players in the same game room (game state only, not raw interaction logs)
- **Optional/Required:** Required for core functionality
- **Encrypted in transit:** YES (HTTPS/WSS)
- **User can request deletion:** Data is ephemeral and deleted when the room ends

**Explanation:**  
Game actions (such as guessing a row/column, submitting a secret code, or marking a turn as complete) are processed by the server to maintain game state and synchronize with other players. This data is stored only in server memory during active gameplay and is deleted when the game ends.

---

### 3. Device or Other IDs

#### Other device or other IDs
- **Collected:** NO (the app does not collect device identifiers like IMEI, Android ID, or advertising IDs)

**Note:** The locally generated player ID is not a device identifier—it is app-specific and can be reset by clearing app data.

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
**YES** - Users can clear their local app data through device settings. Server-side data (room state, player sessions) is automatically deleted when the player leaves or the room ends.

### Independent security review
**NO** - The app has not undergone an independent third-party security audit. *(Mark as YES if a review is completed before launch.)*

---

## Data Retention and Deletion

- **Local Device Data:** Player IDs, names, and room codes are stored in local storage and persist until the user clears app data or uninstalls the app.
- **Server Data:** All game room data, player sessions, and push subscriptions are stored in server memory only during active gameplay. When all players disconnect or leave a room, the data is immediately deleted.
- **No Long-Term Storage:** The app does not use a database or persistent storage for user data.

---

## Third-Party Libraries and Services

### Push Notifications (Optional)
If users opt in to push notifications, the app uses the device's native push service (e.g., Firebase Cloud Messaging for Android). Push subscriptions are shared with the push service provider. Users can opt out at any time.

**Push Service Data Sharing:**
- **Service:** Firebase Cloud Messaging (Android)
- **Data Shared:** Push subscription endpoint and encryption keys
- **Purpose:** Sending turn notifications to users who opted in
- **User Control:** Users can disable notifications in-app at any time

**Reference:** [Firebase Cloud Messaging Privacy](https://firebase.google.com/support/privacy)

### Hosting Provider
The app's backend server is hosted on [HOSTING_PROVIDER - e.g., Render.com]. The hosting provider may have access to network logs (IP addresses, request timestamps) as part of their infrastructure. We do not use this data for tracking or analytics.

---

## Open Questions / To Be Confirmed Before Submission

1. **Crash Reporting:** Will a crash reporting service (e.g., Sentry, Firebase Crashlytics) be integrated before launch? If yes, update the "Crash logs" and "Diagnostics" sections.
2. **Analytics:** Will any analytics SDK (e.g., Google Analytics, Mixpanel) be added? If yes, disclose it here.
3. **Hosting Provider:** Confirm the production hosting provider and whether they log request metadata (IP addresses, etc.). Update accordingly.
4. **Independent Security Review:** Will the app undergo a third-party security audit before launch? Update if completed.
5. **VAPID Keys:** Confirm whether production will use persistent VAPID keys or temporary keys (affects "can user request deletion" for push subscriptions).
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
