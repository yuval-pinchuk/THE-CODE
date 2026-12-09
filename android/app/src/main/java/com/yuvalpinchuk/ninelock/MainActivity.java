package com.yuvalpinchuk.ninelock;

import android.os.Bundle;
import androidx.core.splashscreen.SplashScreen;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Android 12+ splash (and the compat library on older APIs) reads the
        // launch theme. Install it before BridgeActivity switches themes.
        SplashScreen.installSplashScreen(this);
        super.onCreate(savedInstanceState);
    }
}
