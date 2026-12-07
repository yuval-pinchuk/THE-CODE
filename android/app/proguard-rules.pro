# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# Capacitor WebView with JavaScript bridge
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# Capacitor plugin reflection
-keep public class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod public <methods>;
}
-keep class com.getcapacitor.** { *; }
-keepclassmembers class com.getcapacitor.** { *; }

# Keep web app assets and native bridge
-keepattributes *Annotation*
-keepattributes JavascriptInterface
-keepattributes Signature

# Preserve line number information for debugging stack traces
-keepattributes SourceFile,LineNumberTable

# AndroidX and core Android classes
-dontwarn android.webkit.**
-keep class androidx.** { *; }
-keep interface androidx.** { *; }
