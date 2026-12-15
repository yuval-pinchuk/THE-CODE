# Google Play Store Launch Checklist

**App Name:** Nine Lock  
**Status:** Pre-submission preparation  
**Last Updated:** [DATE]

This checklist covers all requirements for submitting Nine Lock to the Google Play Store for internal testing, closed testing, and eventual public release.

---

## ✅ Pre-Submission Checklist

### 1. Developer Account Setup
- [ ] Google Play Developer account created and verified
- [ ] One-time $25 registration fee paid
- [ ] Developer identity verified (can take up to 7 days)
- [ ] Payment profile set up (even for free apps)
- [ ] Developer contact email confirmed
- [ ] Two-factor authentication enabled on Google account

**Documentation:** [Google Play Console Setup](https://support.google.com/googleplay/android-developer/answer/6112435)

---

### 2. App Identity and Branding
- [x] **App Name:** Nine Lock
  - Check availability on Google Play (search for conflicting names)
  - Ensure no trademark conflicts
- [x] **Package ID:** `com.yuvalpinchuk.ninelock`
  - ⚠️ **Cannot be changed after first upload**
- [ ] **App Icon:** Design and prepare 512×512 PNG icon (required for Play Console)
  - Must be unique and not violate trademarks
  - Should clearly represent the app
- [ ] **Feature Graphic:** 1024×500 PNG or JPG (required for Play Store listing)
- [ ] **Phone Screenshots:** At least 2, up to 8 screenshots (1080×1920 or higher recommended)
  - Show actual gameplay, lobby, and key features
  - Add captions if needed to explain features
- [ ] **Tablet Screenshots (optional):** 7-inch and 10-inch tablet screenshots if targeting tablets

**Icon/Asset Design Tools:** Figma, Canva, Adobe Illustrator, or hire a designer

---

### 3. Store Listing Content
- [ ] **Short Description:** ≤80 characters, compelling hook
  - Example: "Crack the 3×3 code in this multiplayer logic puzzle with friends!"
- [ ] **Full Description:** ≤4000 characters
  - Explain gameplay, features, and multiplayer modes
  - Mention 2-8 players, deduction mechanics, turn-based gameplay
  - Highlight privacy-friendly (no ads, no tracking)
- [ ] **Category:** Select appropriate category (likely "Puzzle" or "Board")
- [ ] **Tags:** Add relevant tags (e.g., logic, puzzle, multiplayer, deduction)
- [ ] **Content Rating:** Complete IARC questionnaire
  - Expect PEGI 3 / ESRB Everyone based on game content
  - Confirm no violence, gambling, or mature themes
- [ ] **Target Audience:** Define age groups (e.g., 13+, Everyone)

**Writing Tips:**
- Focus on benefits, not just features ("Challenge your friends" vs. "Has multiplayer")
- Use clear, concise language
- Avoid excessive capitalization, emojis, or spammy keywords

---

### 4. Privacy and Legal
- [ ] **Privacy Policy:** Publish a public-facing privacy policy (required for apps that collect data)
  - Source: `docs/legal/privacy-policy.md` (Hebrew and English). The server renders it at `/privacy`.
  - Public URL: https://nine-lock.fly.dev/privacy
  - Terms: https://nine-lock.fly.dev/terms from `docs/legal/terms-of-service.md`
- [ ] **Data Safety Form:** Complete Google Play Data Safety questionnaire
  - Use `docs/legal/play-data-safety-draft.md` as a guide
  - Be accurate and complete (misstatements can result in removal)
- [ ] **Target Audience and Content:** Declare if app is directed at children under 13
  - If NO: Confirm compliance with general audience policies
  - If YES: Must comply with COPPA (Children's Online Privacy Protection Act) and additional restrictions

**Important:** Even free apps that collect minimal data must disclose it in Data Safety.

---

### 5. Technical Requirements
- [ ] **Minimum SDK:** Currently set to API 24 (Android 7.0) — confirm this is acceptable
  - API 24 covers ~95% of active Android devices as of 2024
- [ ] **Target SDK:** Currently set to API 36 (Android 15) — verify Google's current requirement
  - Google requires new apps to target the latest or second-latest SDK version
  - Check: [Google Play's target API level requirement](https://support.google.com/googleplay/android-developer/answer/11926878)
- [ ] **Signed APK/AAB:** App must be signed with a release keystore
  - Create a keystore using Android Studio or keytool
  - **Store keystore file and passwords securely** (losing them means you can't update the app)
  - Add keystore secrets to GitHub Actions for CI builds (optional but recommended)
- [ ] **App Bundle (AAB):** Use AAB format (required for new apps since August 2021)
  - Current CI builds AAB (`bundleRelease`)
- [ ] **R8/ProGuard:** Minification and resource shrinking enabled
  - ✅ Already enabled in this branch
  - Test thoroughly after enabling (may break reflection or dynamic code)
- [ ] **64-bit Support:** Ensure app includes 64-bit native libraries if using native code
  - Capacitor handles this automatically for web-based apps
- [ ] **Permissions:** Review AndroidManifest.xml permissions
  - Currently only requests INTERNET permission (appropriate for this app)
  - Avoid requesting unnecessary permissions (users are sensitive to this)

**Testing Checklist:**
- [ ] Test signed release build on real device (not just emulator)
- [ ] Test on Android 7, 10, 12, and 14+ if possible
- [ ] Test on devices with display cutouts (notches)
- [ ] Test offline behavior (airplane mode)
- [ ] Test app backgrounding and foregrounding
- [ ] Test hardware back button behavior
- [ ] Test push notifications (if enabled)
- [ ] Test deep links (if implemented)

---

### 6. Backend and Infrastructure
- [ ] **Production Server:** Set up a reliable, always-on production server
  - Current server: Fly app `nine-lock` at `https://nine-lock.fly.dev` (always on; rooms stay in memory on one machine)
  - Render `https://the-code-fs7y.onrender.com` stays allowed for CORS while that service is up
- [ ] **Domain and TLS:** Use a custom domain with valid HTTPS certificate
  - Current: `nine-lock.fly.dev`
  - Recommended: Purchase and configure a custom domain (e.g., `api.pincode-game.com`)
- [ ] **Environment Variables:** Confirm production backend URL in build config
  - Android CI defaults `VITE_GAME_SERVER_URL` and `VITE_PUBLIC_GAME_URL` to `https://nine-lock.fly.dev`
  - Override with repository variables `GAME_SERVER_URL` and `PUBLIC_GAME_URL`, or set both in `.env.mobile` for a local build
- [ ] **Firebase Cloud Messaging (FCM):** Set up FCM for Android push notifications
  - Create a Firebase project
  - Download `google-services.json` and add to `android/app/`
  - Add FCM credentials to GitHub Actions secrets if building in CI
  - Configure VAPID keys for web push (server-side)
- [ ] **Rate Limiting and Abuse Prevention:** Implement rate limits on server endpoints
  - Prevent abuse (e.g., spam room creation, guessing floods)
  - Consider adding CAPTCHA or similar for public multiplayer matchmaking
- [ ] **Monitoring and Error Tracking:** Set up server monitoring
  - Consider: Sentry, LogRocket, or similar for crash/error tracking
  - Set up uptime monitoring (e.g., UptimeRobot, Pingdom)

---

### 7. App Testing
- [ ] **Internal Testing:** Upload first build to Google Play Internal Testing track
  - Add testers via email addresses (up to 100 testers)
  - Internal testing is instant (no review)
  - Use this for initial QA and bug fixing
- [ ] **Closed Testing:** Promote to Closed Testing track after internal testing passes
  - Invite external testers (friends, beta testers)
  - Closed testing requires Play Store review (1-3 days)
  - For a new personal account, production access requires at least 12 opted-in testers for 14 continuous days
- [ ] **Pre-Launch Report:** Review Google Play's automated pre-launch testing results
  - Google tests app on real devices and reports crashes, performance issues
  - Fix any critical issues before proceeding to production

**Manual Testing Checklist:**
- [ ] Multiplayer: Create and join rooms across 2+ devices
- [ ] Matchmaking: Test random matchmaking with 2-8 players
- [ ] Bot game: Test vs. computer mode
- [ ] Reconnection: Background app, kill app, test rejoin
- [ ] Notifications: Test push notifications on opt-in users
- [ ] Edge cases: Test full rooms, invalid room codes, disconnections
- [ ] Network: Test on slow 3G, switching between WiFi and mobile data
- [ ] Battery/Performance: Monitor battery usage, CPU, memory

---

### 8. Release Build and Submission
- [ ] **Generate Signed AAB:** Build signed release bundle
  - Use Android Studio: Build > Generate Signed Bundle / APK
  - Or use CI: Add keystore secrets to GitHub Actions
- [ ] **Upload to Play Console:** Upload AAB to Internal Testing or Closed Testing
- [ ] **Release Notes:** Write clear release notes for each version
  - For first release: "Initial release. Play Nine Lock with 2-8 players online!"
- [ ] **Rollout Strategy:** Choose gradual rollout percentage (optional for production)
  - Start with 10-20% of users, increase if no issues
  - Allows for safe rollout and quick rollback if needed
- [ ] **Submit for Review:** Click "Review and Roll Out"
  - Review can take 1-7 days
  - Google may request additional info or changes

**What Google Reviews:**
- Compliance with Developer Program Policies
- Content rating accuracy
- Data Safety accuracy
- Permissions usage
- Restricted permissions (if any)
- Metadata quality (screenshots, description)

---

### 9. Post-Submission Monitoring
- [ ] **Monitor Reviews:** Respond to user reviews within 7 days (best practice)
- [ ] **Monitor Crashes:** Check Play Console's Android Vitals and Crashes & ANRs section
- [ ] **Monitor Ratings:** Track app rating and reviews
- [ ] **Update Regularly:** Google favors actively maintained apps
  - Fix bugs, respond to user feedback
  - Update target SDK annually to meet Google's requirements

---

## ⚠️ Common Rejection Reasons (Avoid These)

1. **Misleading metadata:** Screenshots/description don't match actual app behavior
2. **Data Safety violations:** Undisclosed data collection or inaccurate form
3. **Privacy Policy missing or not accessible:** Broken link or no policy when required
4. **Target SDK too old:** Must target recent Android API level
5. **Broken functionality:** App crashes on launch or critical features don't work
6. **Permissions misuse:** Requesting permissions not used by the app
7. **Content violations:** Inappropriate content for declared age rating
8. **Spam or low-quality:** Minimal functionality, duplicate of existing apps, or low-effort content

---

## 📋 Open Decisions for the Founder

Before proceeding with submission, the following decisions must be made:

1. **App Name:** Nine Lock
   - Check Google Play for name availability and trademark conflicts
2. **Package ID:** `com.yuvalpinchuk.ninelock` (cannot be changed after the first upload)
3. **Developer Account Owner:** Personal account or company account? (affects name displayed on Play Store)
4. **Icon and Branding:** Design app icon, feature graphic, and screenshots
5. **Domain and Backend:** Upgrade to paid hosting or stick with free tier?
   - If free tier: Accept that server sleeps (poor UX)
   - If paid: Budget for hosting, domain, and TLS certificate
6. **Push Notifications:** Enable FCM and configure Firebase project?
   - Requires Firebase account setup and `google-services.json`
7. **Privacy Policy Hosting:** The game server serves it at https://nine-lock.fly.dev/privacy from `docs/legal/privacy-policy.md`. Terms are at https://nine-lock.fly.dev/terms.
8. **Support Contact:** Set up a dedicated support email (e.g., `support@pincode-game.com`)
9. **Pricing:** Free app or paid? (currently free, no in-app purchases)
10. **Age Rating:** Confirm target audience and content rating expectations
11. **Testing Team:** For a new personal account, 12 opted-in testers for 14 continuous days before production access
12. **Launch Timing:** When to target public release? (Closed testing + 14 days minimum)

---

## 📚 Official Resources

- [Google Play Console](https://play.google.com/console)
- [Developer Policy Center](https://support.google.com/googleplay/android-developer/topic/9858052)
- [Launch Checklist (Official)](https://developer.android.com/distribute/best-practices/launch/launch-checklist)
- [Data Safety Help](https://support.google.com/googleplay/android-developer/answer/10787469)
- [Target API Level Requirements](https://support.google.com/googleplay/android-developer/answer/11926878)
- [App Signing by Google Play](https://support.google.com/googleplay/android-developer/answer/9842756) (recommended for key security)

---

## ✅ Final Pre-Submission Checklist

Before clicking "Submit for Review":

- [ ] All above sections completed
- [ ] App tested on real devices (not just emulator)
- [ ] Privacy policy published and linked in Play Console
- [ ] Data Safety form completed accurately
- [ ] Screenshots and store listing finalized
- [ ] Release build signed and uploaded
- [ ] Developer account verified and in good standing
- [ ] Founder approves all branding, naming, and legal decisions
- [ ] Support email set up and monitored

---

**Good luck with your launch!** 🚀
