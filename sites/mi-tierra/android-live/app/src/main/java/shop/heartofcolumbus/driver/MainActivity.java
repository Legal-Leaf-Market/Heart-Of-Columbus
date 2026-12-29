package shop.heartofcolumbus.driver;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.provider.Settings;
import android.view.View;
import android.webkit.ConsoleMessage;
import android.webkit.CookieManager;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.Toast;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayInputStream;
import java.util.Collections;

/**
 * HOC Driver. Shows one page, the signed-in driver page on our own site, and lends it the phone's
 * GPS for a mileage run the driver starts. The page holds the session in memory. If the driver asks to be
 * remembered, SignInVault keeps an encrypted sign-in behind the phone's own lock.
 */
public final class MainActivity extends Activity {
    private static final int LOCATION_REQUEST = 41;
    private FrameLayout root;
    private View offline;
    private WebView web;
    private NativeGps gps;
    private SignInVault vault;
    private boolean failed;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        WebView.setWebContentsDebuggingEnabled(false);
        setContentView(R.layout.main);
        root = findViewById(R.id.root);
        offline = findViewById(R.id.offline);
        findViewById(R.id.retry).setOnClickListener(view -> load());
        gps = new NativeGps(this, LOCATION_REQUEST);
        vault = new SignInVault(this);
        createWebView();
        load();
        if (BuildConfig.UPDATE_ENABLED) UpdateChecker.check(this);
    }

    private void load() {
        failed = false;
        web.loadUrl(LivePolicy.ENTRY);
    }

    private void showOffline() {
        failed = true;
        gps.close();
        vault.close();
        web.setVisibility(View.GONE);
        offline.setVisibility(View.VISIBLE);
    }

    private void createWebView() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.cream));
        root.addView(web, 0, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setGeolocationEnabled(false);
        settings.setSafeBrowsingEnabled(true);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false); // Keep the shift alive behind Maps.
        settings.setUserAgentString(settings.getUserAgentString() + " HOCDriverAndroid/" + BuildConfig.VERSION_NAME + " BackgroundGPS");
        CookieManager.getInstance().setAcceptCookie(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (request.isForMainFrame() ? LivePolicy.isEntry(url) : LivePolicy.mayLoad(url)) return null;
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked", Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                if (request.isForMainFrame() && LivePolicy.isEntry(url)) return false;
                if (request.isForMainFrame() && request.hasGesture()) openOutside(url);
                return true;
            }
            @Override public void onPageStarted(WebView view, String url, Bitmap icon) {
                gps.close();
                vault.close();
                if (!LivePolicy.isEntry(url)) { view.stopLoading(); showOffline(); }
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (failed || !LivePolicy.isEntry(url)) return;
                offline.setVisibility(View.GONE);
                view.setVisibility(View.VISIBLE);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame()) showOffline();
            }
            @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
                if (request.isForMainFrame()) showOffline();
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) { handler.cancel(); showOffline(); }
            @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                // The page and its session are gone. Start clean at sign-in instead of crashing.
                gps.close();
                vault.close();
                root.removeView(view);
                view.destroy();
                createWebView();
                load();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) { callback.invoke(origin, false, false); }
            @Override public boolean onConsoleMessage(ConsoleMessage message) { return true; } // Nothing from the page reaches the device log.
        });
        // A message channel for one origin, checked again per message. No JavaScript interface object is exposed.
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "HOCNativeLocation", Collections.singleton(LivePolicy.ORIGIN), (view, message, origin, mainFrame, reply) -> {
                if (mainFrame && LivePolicy.isOrigin(origin.toString()) && LivePolicy.isEntry(view.getUrl())) {
                    if ("bubble".equals(message.getData())) openBubbleSettings();
                    else gps.message(message.getData(), reply);
                }
            });
            WebViewCompat.addWebMessageListener(web, "HOCNativeVault", Collections.singleton(LivePolicy.ORIGIN), (view, message, origin, mainFrame, reply) -> {
                if (mainFrame && LivePolicy.isOrigin(origin.toString()) && LivePolicy.isEntry(view.getUrl())) vault.message(message.getData(), reply);
            });
        }
    }

    /** Android's own switch for the floating button. The driver turns it on or off there. */
    private void openBubbleSettings() {
        try { startActivity(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:" + getPackageName()))); }
        catch (ActivityNotFoundException missing) { Toast.makeText(this, R.string.no_app, Toast.LENGTH_LONG).show(); }
    }

    private void openOutside(String url) {
        String number = LivePolicy.dialable(url);
        Intent intent = LivePolicy.isDirections(url) ? new Intent(Intent.ACTION_VIEW, Uri.parse(url))
            : number != null ? new Intent(Intent.ACTION_DIAL, Uri.parse(number)) : null;
        if (intent == null) return;
        try { startActivity(intent); }
        catch (ActivityNotFoundException missing) { Toast.makeText(this, R.string.no_app, Toast.LENGTH_LONG).show(); }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == LOCATION_REQUEST) gps.permissionResult();
    }
    /** Back keeps the shift open in the background instead of signing the driver out. */
    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { moveTaskToBack(true); }
    @Override protected void onPause() {
        gps.pause();
        if (!GpsService.isRunning()) web.onPause(); // During a run the page stays awake, so the driver stays online.
        super.onPause();
    }
    @Override protected void onResume() { super.onResume(); web.onResume(); gps.resume(); }
    @Override protected void onDestroy() {
        gps.close();
        vault.close();
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
