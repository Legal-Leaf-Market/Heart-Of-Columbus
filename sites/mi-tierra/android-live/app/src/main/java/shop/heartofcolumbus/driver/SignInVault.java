package shop.heartofcolumbus.driver;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.webkit.JavaScriptReplyProxy;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

/**
 * Remembers the driver's sign-in, never the password. The copy on disk is encrypted with a key that
 * the phone's keystore will not export, and it is handed to the page only after Android confirms the
 * driver's face, fingerprint or screen lock. Signing out deletes both the copy and the key.
 */
final class SignInVault {
    private static final String KEY = "hoc-driver-sign-in", FILE = "sign_in", VALUE = "value";
    private static final int WHO = Build.VERSION.SDK_INT >= 30
        ? BiometricManager.Authenticators.BIOMETRIC_WEAK | BiometricManager.Authenticators.DEVICE_CREDENTIAL : 0;
    private final Activity activity;
    private CancellationSignal prompt;

    SignInVault(Activity activity) { this.activity = activity; }

    void message(String message, JavaScriptReplyProxy reply) {
        if (message == null) return;
        if (message.equals("status")) answer(reply, "status", "state", !available() ? "unavailable" : store().contains(VALUE) ? "saved" : "empty");
        else if (message.equals("open")) open(reply);
        else if (message.equals("clear")) clear();
        else if (LivePolicy.isSaveSignIn(message) && available()) save(message.substring(5));
    }
    /** A new page load must never receive an answer meant for the old one. */
    void close() {
        CancellationSignal old = prompt;
        prompt = null;
        if (old != null) old.cancel();
    }

    private SharedPreferences store() { return activity.getSharedPreferences(FILE, Context.MODE_PRIVATE); }
    private boolean available() {
        return Build.VERSION.SDK_INT >= 30
            && activity.getSystemService(BiometricManager.class).canAuthenticate(WHO) == BiometricManager.BIOMETRIC_SUCCESS;
    }
    private static SecretKey key(boolean create) throws Exception {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        SecretKey key = (SecretKey) keys.getKey(KEY, null);
        if (key != null || !create) return key;
        KeyGenerator maker = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        maker.init(new KeyGenParameterSpec.Builder(KEY, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());
        return maker.generateKey();
    }
    private void save(String token) {
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key(true));
            byte[] sealed = cipher.doFinal(token.getBytes(StandardCharsets.UTF_8));
            // Written before returning: the previous sign-in stops working as soon as a new one is issued.
            store().edit().putString(VALUE, Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP) + ":" + Base64.encodeToString(sealed, Base64.NO_WRAP)).commit();
        } catch (Exception unavailable) { clear(); }
    }
    private String read() {
        try {
            String[] parts = store().getString(VALUE, "").split(":");
            SecretKey key = key(false);
            if (parts.length != 2 || key == null) throw new IllegalStateException();
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, Base64.decode(parts[0], Base64.NO_WRAP)));
            return new String(cipher.doFinal(Base64.decode(parts[1], Base64.NO_WRAP)), StandardCharsets.UTF_8);
        } catch (Exception unreadable) { clear(); return ""; }
    }
    private void clear() {
        store().edit().clear().commit();
        try {
            KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
            keys.load(null);
            keys.deleteEntry(KEY);
        } catch (Exception ignored) {}
    }

    private void open(JavaScriptReplyProxy reply) {
        close();
        if (Build.VERSION.SDK_INT < 30 || !available() || !store().contains(VALUE)) { answer(reply, "open", "token", ""); return; }
        CancellationSignal mine = new CancellationSignal();
        prompt = mine;
        try {
            new BiometricPrompt.Builder(activity).setTitle(activity.getString(R.string.unlock_title))
                .setAllowedAuthenticators(WHO).setConfirmationRequired(false).build()
                .authenticate(mine, activity.getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
                    @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                        if (prompt != mine) return;
                        prompt = null;
                        answer(reply, "open", "token", read());
                    }
                    @Override public void onAuthenticationError(int code, CharSequence text) {
                        if (prompt != mine) return;
                        prompt = null;
                        answer(reply, "open", "token", "");
                    }
                });
        } catch (RuntimeException refused) {
            prompt = null;
            answer(reply, "open", "token", "");
        }
    }
    private static void answer(JavaScriptReplyProxy reply, String type, String name, String value) {
        try { reply.postMessage(new JSONObject().put("type", type).put(name, value).toString()); } catch (Exception ignored) {}
    }
}
