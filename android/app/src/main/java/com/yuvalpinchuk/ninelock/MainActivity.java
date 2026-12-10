package com.yuvalpinchuk.ninelock;

import android.graphics.Color;
import android.os.Bundle;
import android.view.Window;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Android 12+ splash (and the compat library on older APIs) reads the
        // launch theme. Install it before BridgeActivity switches themes.
        SplashScreen splashScreen = SplashScreen.installSplashScreen(this);
        // Drop the splash immediately so its icon animation does not overlay
        // the Botimon intro video in the WebView.
        splashScreen.setOnExitAnimationListener(viewProvider -> viewProvider.remove());
        super.onCreate(savedInstanceState);
        Window window = getWindow();
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.TRANSPARENT);
    }
}
