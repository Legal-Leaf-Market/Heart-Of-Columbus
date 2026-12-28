package shop.heartofcolumbus.driver;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import javax.net.ssl.HttpsURLConnection;

/** Release-only, one plain GET per launch. It can open the private download page but cannot install anything. */
final class UpdateChecker {
    private static final String MANIFEST = "https://mitierra.heartofcolumbus.shop/driver-app-release.json";
    private static final int MAX_BYTES = 8192;
    private UpdateChecker() {}
    static void check(Activity activity) {
        if (!BuildConfig.UPDATE_ENABLED || !ReleasePolicy.isDriveView(BuildConfig.UPDATE_DRIVE_URL)) return;
        new Thread(() -> {
            HttpsURLConnection connection = null;
            try {
                // No credentials, GPS, device identifier, or version query parameters.
                connection = (HttpsURLConnection) new URL(MANIFEST).openConnection();
                connection.setConnectTimeout(5000);
                connection.setReadTimeout(5000);
                connection.setInstanceFollowRedirects(false);
                connection.setUseCaches(false);
                connection.setRequestMethod("GET");
                if (connection.getResponseCode() != 200 || connection.getContentLengthLong() > MAX_BYTES) return;
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                try (InputStream input = connection.getInputStream()) {
                    byte[] buffer = new byte[1024];
                    int size;
                    while ((size = input.read(buffer)) != -1) {
                        if (bytes.size() + size > MAX_BYTES) return;
                        bytes.write(buffer, 0, size);
                    }
                }
                JSONObject data = new JSONObject(new String(bytes.toByteArray(), StandardCharsets.UTF_8));
                if (data.optInt("schema") != 1) return;
                String name = data.optString("version_name");
                String signer = currentSigner(activity);
                if (!ReleasePolicy.shouldOffer(data.optBoolean("enabled"), BuildConfig.VERSION_CODE,
                        activity.getPackageName(), signer, data.optLong("version_code"), name,
                        data.optString("app_id"), data.optString("signer_sha256"), data.optString("apk_sha256"))) return;
                activity.runOnUiThread(() -> {
                    if (activity.isFinishing() || activity.isDestroyed()) return;
                    new AlertDialog.Builder(activity).setTitle("HOC Driver update")
                        .setMessage("Version " + name + " is ready. Open your private Drive link to download and install it. Android verifies the app signature.")
                        .setNegativeButton("Later", null)
                        .setPositiveButton("Get update", (dialog, which) -> {
                            try { activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.UPDATE_DRIVE_URL))); }
                            catch (android.content.ActivityNotFoundException ignored) {}
                        }).show();
                });
            } catch (Exception ignored) {
                // Offline, malformed metadata or unavailable service: the app continues.
            } finally {
                if (connection != null) connection.disconnect();
            }
        }, "hoc-update-check").start();
    }
    @SuppressWarnings("deprecation")
    private static String currentSigner(Activity activity) throws Exception {
        PackageManager manager = activity.getPackageManager();
        PackageInfo info = manager.getPackageInfo(activity.getPackageName(),
            Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES);
        Signature[] signatures = Build.VERSION.SDK_INT >= 28
            ? info.signingInfo.getApkContentsSigners() : info.signatures;
        if (signatures == null || signatures.length != 1) return "";
        byte[] hash = MessageDigest.getInstance("SHA-256").digest(signatures[0].toByteArray());
        StringBuilder result = new StringBuilder();
        for (byte b : hash) result.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
        return result.toString();
    }
}
