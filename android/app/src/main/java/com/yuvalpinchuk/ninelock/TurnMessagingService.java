package com.yuvalpinchuk.ninelock;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

/**
 * Handles data-only FCM turn payloads when the app is backgrounded or killed.
 * Capacitor's MessagingService only forwards to JS (no tray notification for
 * data-only messages), so we replace it and show channel {@code turn} ourselves
 * when the activity is not visible. Foreground turns stay in-app (AC6).
 */
public class TurnMessagingService extends FirebaseMessagingService {
    public static final String CHANNEL_ID = "turn";
    public static final String PREFS = "ninelock_native";
    public static final String PREF_LOCALE = "locale";

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        // Keep Capacitor's registration / JS listeners working when the bridge is up.
        PushNotificationsPlugin.sendRemoteMessage(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        if (data == null) return;
        String type = data.get("type");
        String room = data.get("room");
        if (room == null || !room.matches("^\\d{4}$")) return;

        // App visible → in-game cue only (AC6); no tray while foregrounded.
        if (MainActivity.isActivityVisible()) return;

        if ("turn".equals(type)) {
            showTurnNotification(room);
            return;
        }
        if ("room_join".equals(type)) {
            String joiner = data.get("joiner");
            if (joiner == null) joiner = "";
            joiner = joiner.trim();
            if (joiner.isEmpty()) return;
            // Cap length; server already sanitizes, but never trust the wire.
            if (joiner.length() > 20) joiner = joiner.substring(0, 20);
            showRoomJoinNotification(room, joiner);
        }
    }

    @Override
    public void onNewToken(@NonNull String token) {
        PushNotificationsPlugin.onNewToken(token);
    }

    static void ensureTurnChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        boolean hebrew = isHebrew(context);
        String name = hebrew ? "התראות תור" : "Turn alerts";
        NotificationChannel existing = manager.getNotificationChannel(CHANNEL_ID);
        if (existing != null) {
            // Keep the localized name in sync with the saved app language.
            if (!name.equals(existing.getName().toString())) {
                existing.setName(name);
                manager.createNotificationChannel(existing);
            }
            return;
        }
        NotificationChannel channel =
            new NotificationChannel(CHANNEL_ID, name, NotificationManager.IMPORTANCE_HIGH);
        channel.setDescription(hebrew ? "התראה כשמגיע תורך" : "Alert when it is your turn");
        channel.enableVibration(true);
        Uri sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        channel.setSound(
            sound,
            new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build()
        );
        manager.createNotificationChannel(channel);
    }

    private void showTurnNotification(String room) {
        boolean hebrew = isHebrew(this);
        String title = hebrew ? "תורך ב-Nine Lock" : "Your turn in Nine Lock";
        String body = hebrew
            ? ("חדר " + room + ": תורך לשחק.")
            : ("Room " + room + ": it's your turn.");
        showRoomDeepLinkNotification(room, title, body, "turn-" + room, room.hashCode());
    }

    private void showRoomJoinNotification(String room, String joiner) {
        boolean hebrew = isHebrew(this);
        String title = hebrew ? "מישהו הצטרף ב-Nine Lock" : "Someone joined Nine Lock";
        String body = hebrew
            ? ("חדר " + room + ": " + joiner + " הצטרף.")
            : ("Room " + room + ": " + joiner + " joined.");
        // Distinct tag/request so a join does not replace an outstanding turn alert.
        int requestCode = ("join-" + room).hashCode();
        showRoomDeepLinkNotification(room, title, body, "join-" + room, requestCode);
    }

    private void showRoomDeepLinkNotification(
        String room,
        String title,
        String body,
        String notifyTag,
        int requestCode
    ) {
        ensureTurnChannel(this);

        Intent open = new Intent(this, MainActivity.class);
        open.setAction(Intent.ACTION_VIEW);
        open.setData(Uri.parse("ninelock://room/" + room));
        open.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        // Carry the room for any native consumers; Capacitor App plugin uses the URI.
        open.putExtra("room", room);

        PendingIntent pending = PendingIntent.getActivity(
            this,
            requestCode,
            open,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_ninelock)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(pending)
            .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION));

        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            manager.notify(notifyTag, requestCode, builder.build());
        }
    }

    static boolean isHebrew(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        String locale = prefs.getString(PREF_LOCALE, null);
        if ("he".equals(locale)) return true;
        if ("en".equals(locale)) return false;
        // Fallback to the device language before the web layer has synced.
        return context.getResources().getConfiguration().getLocales().get(0).getLanguage().startsWith("he");
    }

    static void writeLocale(Context context, String locale) {
        if (!"he".equals(locale) && !"en".equals(locale)) return;
        context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .edit()
            .putString(PREF_LOCALE, locale)
            .apply();
        ensureTurnChannel(context);
    }
}
