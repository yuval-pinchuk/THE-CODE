package com.yuvalpinchuk.thecode;

import android.app.AlertDialog;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "BackButton")
public class BackButtonPlugin extends Plugin {

    @Override
    public void handleOnBackPressed() {
        JSObject ret = new JSObject();
        notifyListeners("backButton", ret);
    }

    @PluginMethod
    public void exitApp(PluginCall call) {
        getBridge().getActivity().finishAffinity();
        call.resolve();
    }

    @PluginMethod
    public void confirmExit(PluginCall call) {
        String message = call.getString("message", "Are you sure you want to exit?");
        getBridge().getActivity().runOnUiThread(() -> {
            new AlertDialog.Builder(getContext())
                .setMessage(message)
                .setPositiveButton("Exit", (dialog, which) -> {
                    getBridge().getActivity().finishAffinity();
                })
                .setNegativeButton("Cancel", null)
                .show();
        });
        call.resolve();
    }
}
