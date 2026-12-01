package com.quantumsafe.chat;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

/**
 * QuantumSafe Chat for Android: a WebView shell around the QuantumSafe web app.
 *
 * The app's cryptography (Web Crypto, WebAssembly OPAQUE) only runs in a secure context, so the
 * server must be HTTPS, or http://localhost reached through `adb reverse tcp:3100 tcp:3100`.
 * A local setup page (assets/setup.html) chooses the server; it talks to this activity only through
 * qsc-setup:// navigations, which are honoured exclusively while the setup page itself is showing,
 * so server-delivered content can never change the configured server. No JavaScript bridge is
 * exposed to web content.
 */
public class MainActivity extends Activity {
    private static final String PREFS = "quantumsafe";
    private static final String KEY_SERVER = "server";
    private static final String SETUP = "file:///android_asset/setup.html";

    private WebView web;
    private String server;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        int paper = Color.parseColor("#FAE3E2"); // DESIGN.md hero blush, matches the web theme-color
        getWindow().setStatusBarColor(paper);
        getWindow().setNavigationBarColor(paper);
        // Light bars need dark icons; navigation-bar icons can only be darkened from Android 8.
        int flags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        getWindow().getDecorView().setSystemUiVisibility(flags);

        web = new WebView(this);
        web.setBackgroundColor(paper);
        setContentView(web);

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);          // localStorage / sessionStorage used by the app
        settings.setAllowFileAccess(false);           // android_asset still works; arbitrary files do not
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(true);
        settings.setSupportMultipleWindows(false);
        settings.setTextZoom(100);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        CookieManager.getInstance().setAcceptCookie(true);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebChromeClient(new WebChromeClient()); // enables alert/confirm dialogs (key-change warning)
        web.setWebViewClient(new Client());
        web.setDownloadListener((url, userAgent, contentDisposition, mimeType, length) ->
                Toast.makeText(this, "Exports open in a browser; the Android app cannot save them.", Toast.LENGTH_LONG).show());

        server = getSharedPreferences(PREFS, MODE_PRIVATE).getString(KEY_SERVER, null);
        if (savedInstanceState != null) web.restoreState(savedInstanceState);
        else if (server == null) showSetup(null);
        else web.loadUrl(server);
    }

    private boolean onSetupPage() {
        String url = web.getUrl();
        return url != null && url.startsWith(SETUP);
    }

    private void showSetup(String error) {
        Uri.Builder builder = Uri.parse(SETUP).buildUpon();
        if (server != null) builder.appendQueryParameter("current", server);
        if (error != null) builder.appendQueryParameter("error", error);
        web.loadUrl(builder.build().toString());
    }

    private static boolean sameOrigin(Uri a, Uri b) {
        return a != null && b != null && a.getScheme() != null && a.getScheme().equals(b.getScheme())
                && a.getHost() != null && a.getHost().equalsIgnoreCase(b.getHost()) && a.getPort() == b.getPort();
    }

    private final class Client extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if ("qsc-setup".equals(uri.getScheme())) {
                if (!onSetupPage()) return true; // only the bundled setup page may change settings
                if ("save".equals(uri.getHost())) {
                    String chosen = uri.getQueryParameter("url");
                    if (chosen != null) {
                        server = chosen;
                        getSharedPreferences(PREFS, MODE_PRIVATE).edit().putString(KEY_SERVER, chosen).apply();
                        web.clearHistory();
                        web.loadUrl(chosen);
                    }
                } else if ("back".equals(uri.getHost()) && server != null) {
                    web.loadUrl(server);
                } else if ("exit".equals(uri.getHost())) {
                    finish();
                }
                return true;
            }
            // Only this activity (loadUrl) opens the setup page; web content may not navigate to it.
            if (uri.toString().startsWith(SETUP)) return !onSetupPage();
            // Links leaving the configured server open in the system browser.
            if (server != null && !sameOrigin(uri, Uri.parse(server))) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); } catch (Exception ignored) { }
                return true;
            }
            return false;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && !request.getUrl().toString().startsWith(SETUP)) {
                showSetup("Could not reach " + request.getUrl().getHost() + " (" + error.getDescription() + ").");
            }
        }

        // TLS errors are never overridden: the default handler cancels the load, which surfaces as
        // a main-frame error above.
    }

    @Override
    public void onBackPressed() {
        if (web.canGoBack() && !onSetupPage()) web.goBack();
        else if (!onSetupPage()) showSetup(null); // back at the app's root opens the server settings
        else super.onBackPressed();
    }

    @Override
    protected void onSaveInstanceState(Bundle outState) {
        super.onSaveInstanceState(outState);
        web.saveState(outState);
    }

    @Override
    protected void onPause() {
        super.onPause();
        web.onPause();
        CookieManager.getInstance().flush();
    }

    @Override
    protected void onResume() {
        super.onResume();
        web.onResume();
    }

    @Override
    protected void onDestroy() {
        web.destroy();
        super.onDestroy();
    }
}
