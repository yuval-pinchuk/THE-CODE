package com.yuvalpinchuk.ninelock;

import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    static final int INTRO_FRAME = 0xFF000000;
    volatile boolean holdSplash = true;
    private boolean jsBound;

    public class IntroBridge {
        @JavascriptInterface
        public void videoPainted() {
            holdSplash = false;
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        splashScreen.setKeepOnScreenCondition(() -> holdSplash);
        splashScreen.setOnExitAnimationListener(viewProvider -> viewProvider.remove());
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(INTRO_FRAME);
        window.setNavigationBarColor(INTRO_FRAME);
        window.setBackgroundDrawableResource(R.color.intro_frame);
        new Handler(Looper.getMainLooper()).postDelayed(() -> holdSplash = false, 8000);
    }

    @Override
    public void onStart() {
        super.onStart();
        bindWebView();
    }

    private void bindWebView() {
        if (jsBound || getBridge() == null || getBridge().getWebView() == null) return;
        jsBound = true;
        WebView webView = getBridge().getWebView();
        webView.setBackgroundColor(INTRO_FRAME);
        webView.setOpaque(true);
        webView.addJavascriptInterface(new IntroBridge(), "NineLockNative");
    }
}
