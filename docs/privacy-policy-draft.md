# Privacy Policy (DRAFT)

The bilingual review copy is [`privacy-policy.md`](privacy-policy.md). This file is the earlier English draft. Where they differ, `privacy-policy.md` matches the current code. Neither file is published.

**Last Updated:** [DATE - To be set before publication]  
**App Name:** Nine Lock  
**Developer:** [Developer name and contact - To be confirmed]

---

## Overview

This privacy policy describes how Nine Lock collects, uses, and protects your information when you use our mobile application and web service.

---

## Information We Collect

### 1. Information You Provide

- **Player Name**: When you join or create a game room, you provide a display name. This name is visible to other players in the same room and is stored temporarily while you remain in the room.

### 2. Automatically Collected Information

- **Device Identifier**: A locally generated unique identifier (`ofiny_player_id`) is stored in your device's local storage to maintain your game session across app restarts. This identifier is randomly generated and not linked to your identity.

- **Room Codes and Session Data**: Active room codes and your player name are stored locally on your device to enable automatic reconnection when you return to the app.

- **Game Notes and Deduction Grids**: Your personal game notes and deduction matrices are stored locally on your device and are never transmitted to our servers.

- **Connection Metadata**: Our server temporarily maintains your Socket.IO connection information (socket ID) while you are connected to associate game actions with your session.

### 3. Optional Features

- **Push Notifications** (when enabled): If you opt in to turn notifications, we collect and store your browser/device push subscription endpoint and cryptographic keys. These are used solely to send you notifications when it's your turn. The subscription data includes:
  - Push service endpoint URL (e.g., Firebase Cloud Messaging endpoint)
  - Encryption keys (p256dh and auth tokens)
  
  Push subscriptions are stored in server memory and are deleted when the game room ends or when you explicitly unsubscribe.

---

## Permissions

The Android app requests the following device permissions:

- **INTERNET**: Required to connect to the game server and enable multiplayer functionality.
- **VIBRATE**: Used to provide haptic feedback during gameplay (optional tactile responses when making moves). This permission does not access or transmit any data.

## Data We Do NOT Collect

- We do not collect your email address, phone number, or any other personal contact information.
- We do not use tracking cookies or analytics services.
- We do not access your device contacts, photos, location, or other personal files.
- We do not collect payment information (the app is free).
- We do not use advertising or share data with third-party advertisers.

---

## How We Use Your Information

- **To Provide Game Services**: Player names, room codes, and connection data enable multiplayer gameplay, room management, and reconnection after disconnects.
- **To Send Turn Notifications**: If you opt in, push subscriptions enable us to notify you when it's your turn in a game.
- **To Maintain Game State**: Game room state (player codes, guesses, turn order) is maintained in server memory during active games to operate the game logic.

---

## Data Storage and Retention

- **Local Device Storage**: Player IDs, names, room codes, and game notes are stored in your device's browser local storage. You can clear this data at any time through your device settings or by clearing browser data.

- **Server Memory**: Active game rooms, player sessions, and push subscriptions are stored in server process memory only while the game is active. When all players leave a room or disconnect, the room and all associated data are permanently deleted.

- **No Persistent Database**: We do not maintain a persistent database of user accounts, game history, or player information. All data is ephemeral and exists only during active gameplay.

---

## Data Sharing and Third Parties

- **No Third-Party Sharing**: We do not sell, rent, or share your information with third parties for marketing or advertising purposes.

- **Third-Party Services**:
  - **Push Notifications**: If you enable push notifications, your push subscription is sent to the push service provider associated with your browser or device (e.g., Firebase Cloud Messaging for Android, Apple Push Notification Service for iOS, or browser-specific services). These services operate under their own privacy policies.
  - **Hosting Provider**: Our server is hosted on [HOSTING_PROVIDER - e.g., Render.com]. The hosting provider may have access to server logs and network data as described in their privacy policy. *(Note: Current deployment uses Render.com free tier; confirm hosting details before publication.)*

- **Legal Requirements**: We may disclose information if required by law, court order, or governmental request, or to protect our rights, safety, or property.

---

## Children's Privacy

Nine Lock does not knowingly collect personal information from children under 13. The game does not require an account or any age-verified registration. If you are a parent or guardian and believe your child has provided us with information, please contact us, and we will delete it promptly.

**Age Rating**: [TO BE DETERMINED based on content rating and store requirements]

---

## Your Rights and Choices

- **Access and Deletion**: Since we do not maintain persistent user accounts, there is no personal data to access or delete beyond what is stored locally on your device.
- **Local Data**: You can clear your locally stored data (player ID, name, room codes, notes) at any time through your device's app settings or browser storage settings.
- **Push Notifications**: You can opt out of push notifications at any time through the in-app toggle. This will remove your push subscription from our servers.
- **Leave a Room**: You can leave any game room at any time, which removes your player data from that room on the server.

---

## Security

We implement reasonable security measures to protect the information we collect:
- All communication between the app and server uses encrypted HTTPS/WSS connections.
- Push subscription endpoints and keys are stored in server memory only and are not logged or persisted to disk.
- We do not store passwords, payment information, or sensitive personal data.

However, no method of transmission over the internet is 100% secure, and we cannot guarantee absolute security.

---

## Changes to This Privacy Policy

We may update this privacy policy from time to time. When we make changes, we will update the "Last Updated" date at the top of this policy. Continued use of the app after changes constitutes acceptance of the updated policy.

---

## Contact Us

If you have questions about this privacy policy or our data practices, please contact us at:

**Email**: [SUPPORT_EMAIL - To be set]  
**Support Page**: [SUPPORT_URL - To be set]

---

## Open Questions / To Be Resolved Before Publication

1. **Developer Identity**: Confirm the official developer name, entity (individual vs. company), and contact information.
2. **App Name**: Nine Lock.
3. **Hosting Provider**: Confirm whether Render.com free tier will be used for production, or if a different hosting/backend solution will be deployed before launch.
4. **Support Contact**: Establish an official support email address and support page URL.
5. **VAPID Keys**: Confirm whether production will use persistent VAPID keys (recommended) or continue generating temporary keys on each server restart.
6. **Jurisdiction and Compliance**: Determine if GDPR (EU), CCPA (California), or other regional privacy laws apply, and add relevant sections if needed.
7. **Age Rating**: Determine the app's age rating based on content and add it here.
8. **Server Logs**: Clarify whether the hosting provider logs any request data (IP addresses, timestamps) and document that here if applicable.
