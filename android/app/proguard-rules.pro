# DeepSleep WebView bridge
-keepclassmembers class com.deepsleep.app.DeviceBridge {
    @android.webkit.JavascriptInterface <methods>;
}

# 液态玻璃组件库
-keep class com.liquidglass.** { *; }
-dontwarn com.liquidglass.**

# QQ 官方机器人 WebView 桥接
-keepclassmembers class com.deepsleep.app.qqofficial.QqOfficialBridge {
    @android.webkit.JavascriptInterface <methods>;
}
