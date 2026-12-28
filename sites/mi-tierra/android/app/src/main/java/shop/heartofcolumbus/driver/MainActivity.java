package shop.heartofcolumbus.driver;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.GeolocationPermissions;
import android.webkit.PermissionRequest;
import android.webkit.SslErrorHandler;
import android.net.http.SslError;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayInputStream;
import java.nio.charset.StandardCharsets;

/** Local-only Android shell. A live/staging flavor is intentionally not enabled. */
public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String ORIGIN = "https://" + HOST;
    private static final String ENTRY = ORIGIN + "/assets/driver.html?mode=training&native=1";
    private static final int LOCATION_REQUEST = 41;
    private WebView web;
    private NativeGps gps;

    private static boolean isLocal(Uri uri) {
        return uri != null && "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
            && uri.getPort() == -1 && uri.getUserInfo() == null
            && uri.getPath() != null && uri.getPath().startsWith("/assets/");
    }
    private static boolean isEntry(Uri uri) {
        return isLocal(uri) && "/assets/driver.html".equals(uri.getPath())
            && "mode=training&native=1".equals(uri.getEncodedQuery());
    }
    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
            java.util.Collections.emptyMap(), new ByteArrayInputStream("Training app: network disabled".getBytes(StandardCharsets.UTF_8)));
    }
    private static boolean isTrustedLocationOrigin(String origin) {
        if (origin == null) return false;
        Uri uri = Uri.parse(origin);
        String path = uri.getPath();
        return "https".equals(uri.getScheme()) && HOST.equals(uri.getHost())
            && (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null
            && (path == null || path.isEmpty() || "/".equals(path))
            && uri.getQuery() == null && uri.getFragment() == null;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        setContentView(web);
        WebView.setWebContentsDebuggingEnabled(false);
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
        android.webkit.CookieManager.getInstance().setAcceptCookie(false);
        android.webkit.CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);

        WebViewAssetLoader loader = new WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this)).build();
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (!isLocal(request.getUrl()) || !"GET".equals(request.getMethod())) return blocked();
                WebResourceResponse response = loader.shouldInterceptRequest(request.getUrl());
                if (response == null) return blocked();
                String path = request.getUrl().getPath();
                if (path.endsWith(".mjs") || path.endsWith(".js")) response.setMimeType("text/javascript");
                if (path.endsWith(".webmanifest")) response.setMimeType("application/manifest+json");
                return response;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !isEntry(request.getUrl());
            }
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
                if (gps != null) gps.close();
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onPermissionRequest(PermissionRequest request) { request.deny(); }
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
                callback.invoke(origin, false, false);
            }
        });
        gps = new NativeGps(this, LOCATION_REQUEST);
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(web, "HOCNativeLocation",
                java.util.Collections.singleton(ORIGIN), (view, message, origin, mainFrame, reply) -> {
                    if (mainFrame && isTrustedLocationOrigin(origin.toString())
                        && isEntry(Uri.parse(view.getUrl() == null ? "" : view.getUrl()))) {
                        gps.message(message.getData(), reply);
                    }
                });
        }
        // Always recreate a fresh simulation on launch. No checkout, external
        // navigation, credentials or customer records can enter this build.
        web.loadUrl(ENTRY);
        if (BuildConfig.UPDATE_ENABLED) UpdateChecker.check(this);
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == LOCATION_REQUEST && gps != null) gps.permissionResult();
    }
    @Override protected void onPause() { if (gps != null) gps.pause(); if (web != null) web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); if (web != null) web.onResume(); if (gps != null) gps.resume(); }
    @Override protected void onDestroy() {
        if (gps != null) gps.close();
        if (web != null) { web.stopLoading(); web.destroy(); web = null; }
        super.onDestroy();
    }
}
