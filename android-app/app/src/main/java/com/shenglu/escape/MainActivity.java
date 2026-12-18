package com.shenglu.escape;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

/**
 * 生路 · Android WebView 外壳。
 * Web 资源、内置方言音频全部在 assets/web 中；Python/Node 服务器不参与运行。
 */
public class MainActivity extends Activity {
    private static final int REQUEST_RECORD_AUDIO = 4101;

    protected WebView webView;
    protected NativeBridge bridge;
    private View splashView;

    /** 车载入口子类覆盖为 true，打开后使用大按钮、语音优先的车载界面。 */
    protected boolean startInCarMode() {
        return false;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.parseColor("#0A100D"));
        webView.setOverScrollMode(View.OVER_SCROLL_NEVER);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setAllowContentAccess(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);

        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return handleUrl(request == null ? null : request.getUrl());
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                hideSplash();
            }
        });

        bridge = new NativeBridge(this, webView);
        webView.addJavascriptInterface(bridge, "ShengluNative");

        boolean debuggable = (getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        WebView.setWebContentsDebuggingEnabled(debuggable);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#0A100D"));
        root.addView(webView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        splashView = buildSplash();
        root.addView(splashView, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(root);
        String page = "file:///android_asset/web/index.html" + (startInCarMode() ? "?car=1" : "");
        webView.loadUrl(page);
    }

    private View buildSplash() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Color.parseColor("#0A100D"));

        ImageView icon = new ImageView(this);
        icon.setImageResource(R.mipmap.ic_launcher);
        LinearLayout.LayoutParams iconParams = new LinearLayout.LayoutParams(dp(92), dp(92));
        iconParams.gravity = Gravity.CENTER_HORIZONTAL;
        box.addView(icon, iconParams);

        TextView title = new TextView(this);
        title.setText("生路");
        title.setTextColor(Color.parseColor("#F6F1E6"));
        title.setTextSize(32f);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        titleParams.topMargin = dp(18);
        titleParams.gravity = Gravity.CENTER_HORIZONTAL;
        box.addView(title, titleParams);

        TextView subtitle = new TextView(this);
        subtitle.setText("语音应急逃生助手");
        subtitle.setTextColor(Color.parseColor("#B9C2B7"));
        subtitle.setTextSize(14f);
        subtitle.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams subtitleParams = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        subtitleParams.topMargin = dp(8);
        subtitleParams.gravity = Gravity.CENTER_HORIZONTAL;
        box.addView(subtitle, subtitleParams);
        return box;
    }

    private void hideSplash() {
        final View splash = splashView;
        if (splash == null || splash.getVisibility() != View.VISIBLE) return;
        splashView = null;
        splash.animate()
                .alpha(0f)
                .setDuration(220)
                .withEndAction(new Runnable() {
                    @Override
                    public void run() {
                        splash.setVisibility(View.GONE);
                    }
                })
                .start();
    }

    public void hideSplashFromPage() {
        hideSplash();
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private boolean handleUrl(Uri uri) {
        if (uri == null) return false;
        String scheme = uri.getScheme();
        if (scheme == null) return false;
        if ("tel".equalsIgnoreCase(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_DIAL, uri));
            } catch (Exception ignored) {
                // 没有拨号器（如部分车机）时不崩溃，用户可以用其他设备打电话。
            }
            return true;
        }
        if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)) {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
            } catch (Exception ignored) {
                // 没有浏览器时忽略外部链接。
            }
            return true;
        }
        if ("file".equalsIgnoreCase(scheme)) return false;
        // 其余协议（如 mailto、intent）交给系统，但避免跳转到未知页面。
        return true;
    }

    public void requestMicPermission() {
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            if (bridge != null) bridge.onMicPermissionResult(true);
            return;
        }
        try {
            requestPermissions(new String[]{Manifest.permission.RECORD_AUDIO}, REQUEST_RECORD_AUDIO);
        } catch (Exception err) {
            if (bridge != null) bridge.onMicPermissionResult(false);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != REQUEST_RECORD_AUDIO) return;
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (bridge != null) bridge.onMicPermissionResult(granted);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (webView != null) {
            if (webView.canGoBack()) {
                webView.goBack();
                return;
            }
            // 让网页先处理：关闭帮助、退出车载、停止播报/聆听；返回 false 时再退出应用。
            webView.evaluateJavascript(
                    "(function(){try{return (typeof window.__shengluBack === 'function') ? String(!!window.__shengluBack()) : 'false';}catch(e){return 'false';}})()",
                    new ValueCallback<String>() {
                        @Override
                        public void onReceiveValue(String value) {
                            boolean handled = "true".equals(value) || "\"true\"".equals(value);
                            if (!handled) finish();
                        }
                    });
            return;
        }
        super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (bridge != null) {
            bridge.destroy();
            bridge = null;
        }
        if (webView != null) {
            try { webView.loadUrl("about:blank"); } catch (Exception ignored) { /* 忽略 */ }
            try { webView.removeJavascriptInterface("ShengluNative"); } catch (Exception ignored) { /* 忽略 */ }
            try { webView.destroy(); } catch (Exception ignored) { /* 忽略 */ }
            webView = null;
        }
        super.onDestroy();
    }
}
