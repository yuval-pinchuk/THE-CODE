package com.yuvalpinchuk.ninelock;

import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    static final int INTRO_FRAME = 0xFF000000;
    /** Same navy as the web theme-color, drawn behind the system bars. */
    static final int NAV_BAR = 0xFF0B3D4A;
    volatile boolean holdSplash = true;
    private boolean jsBound;
    /** Used by TurnMessagingService so foreground turns skip the system tray (AC6). */
    private static volatile boolean activityVisible;

    public static boolean isActivityVisible() {
        return activityVisible;
    }

    public class IntroBridge {
        @JavascriptInterface
        public void videoPainted() {
            holdSplash = false;
        }

        /** Persist the in-app language for native turn notification copy. */
        @JavascriptInterface
        public void setAppLocale(String locale) {
            TurnMessagingService.writeLocale(MainActivity.this, locale);
        }

        /** Opens this app's notification settings (Denied → Open system settings). */
        @JavascriptInterface
        public void openNotificationSettings() {
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
            } else {
                intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.fromParts("package", getPackageName(), null));
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        splashScreen.setKeepOnScreenCondition(() -> holdSplash);
        splashScreen.setOnExitAnimationListener(viewProvider -> viewProvider.remove());
        super.onCreate(savedInstanceState);
        TurnMessagingService.ensureTurnChannel(this);
        installVideoPosterClient();
        Window window = getWindow();
        // Edge-to-edge is required on targetSdk 35/36. Insets below keep the
        // WebView out of the nav bar; the navy window background shows through it.
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(NAV_BAR);
        window.setNavigationBarColor(NAV_BAR);
        window.setBackgroundDrawableResource(R.color.nav_bar);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            window.setStatusBarContrastEnforced(true);
            window.setNavigationBarContrastEnforced(true);
        }
        WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(window, window.getDecorView());
        bars.setAppearanceLightStatusBars(false);
        bars.setAppearanceLightNavigationBars(false);
        // Safety cap only. The web layer calls videoPainted as soon as it can
        // show home or the short splash. Do not hold the black splash for the
        // old multi-second intro.
        new Handler(Looper.getMainLooper()).postDelayed(() -> holdSplash = false, 1500);
    }

    @Override
    public void onStart() {
        super.onStart();
        bindWebView();
    }

    @Override
    public void onResume() {
        super.onResume();
        activityVisible = true;
    }

    @Override
    public void onPause() {
        activityVisible = false;
        super.onPause();
    }

    /**
     * Suppress Android WebView's built-in gray play-button default video poster
     * while preserving Capacitor's BridgeWebChromeClient features. Must run in
     * onCreate() while ActivityResultLauncher registration is still allowed.
     */
    private void installVideoPosterClient() {
        if (getBridge() == null || getBridge().getWebView() == null) return;
        getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        });
    }

    private void bindWebView() {
        if (jsBound || getBridge() == null || getBridge().getWebView() == null) return;
        jsBound = true;
        WebView webView = getBridge().getWebView();
        webView.setBackgroundColor(INTRO_FRAME);
        webView.addJavascriptInterface(new IntroBridge(), "NineLockNative");
        applySystemBarInsets(webView);
    }

    /**
     * Android 15+ (target 35/36) draws transparent system bars over the app.
     * Pad the WebView by the system-bar insets and paint the leftover strip
     * with the app navy so the nav buttons sit on a solid bar.
     *
     * Soft keyboard: keep {@code adjustResize} (needed for IME insets on
     * API&lt;30). Do not also add {@code ime.bottom} as margin — on older
     * Android adjustResize already shrank the window, so that double-counted.
     * Use {@link ImeWebViewInsets} to pad only the real IME/parent overlap.
     */
    private void applySystemBarInsets(WebView webView) {
        View parent = webView.getParent() instanceof View ? (View) webView.getParent() : null;
        if (parent != null) parent.setBackgroundColor(NAV_BAR);
        View content = findViewById(android.R.id.content);
        if (content != null) content.setBackgroundColor(NAV_BAR);
        final int[] parentLoc = new int[2];
        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            View root = view.getRootView();
            int rootHeight = root != null ? root.getHeight() : 0;
            View overlapParent = parent != null ? parent : view;
            overlapParent.getLocationInWindow(parentLoc);
            int parentBottom = parentLoc[1] + overlapParent.getHeight();
            int bottom = ImeWebViewInsets.bottomMargin(
                bars.bottom, ime.bottom, rootHeight, parentBottom
            );
            if (view.getLayoutParams() instanceof ViewGroup.MarginLayoutParams) {
                ViewGroup.MarginLayoutParams lp = (ViewGroup.MarginLayoutParams) view.getLayoutParams();
                if (lp.leftMargin != bars.left || lp.topMargin != bars.top
                    || lp.rightMargin != bars.right || lp.bottomMargin != bottom) {
                    lp.setMargins(bars.left, bars.top, bars.right, bottom);
                    view.setLayoutParams(lp);
                }
            } else {
                view.setPadding(bars.left, bars.top, bars.right, bottom);
            }
            return new WindowInsetsCompat.Builder(windowInsets)
                .setInsets(WindowInsetsCompat.Type.systemBars(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.displayCutout(), Insets.NONE)
                .setInsets(WindowInsetsCompat.Type.ime(), Insets.NONE)
                .build();
        });
        // Late window resize (adjustResize) can land after the first insets
        // pass; re-apply so a stale IME margin does not linger. Only the
        // listener mutates layout params, and only when values change.
        if (parent != null) {
            parent.addOnLayoutChangeListener(
                (v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) -> {
                    if (bottom - top != oldBottom - oldTop || right - left != oldRight - oldLeft) {
                        v.post(() -> ViewCompat.requestApplyInsets(webView));
                    }
                }
            );
        }
        ViewCompat.requestApplyInsets(webView);
    }
}
