package ir.arzanpoosh.store;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name = "ArzanPooshTelegramSecret")
public class TelegramSecretPlugin extends Plugin {
    private static final String KEY_ALIAS = "arzanpoosh_telegram_secret_v1";
    private static final String PREFS = "arzanpoosh_secure_telegram";
    private static final String VALUE_KEY = "encrypted_secret";

    @PluginMethod
    public void save(PluginCall call) {
        String secret = call.getString("secret", "");
        if (secret == null || secret.trim().isEmpty()) {
            call.reject("کلید اتصال خالی است.");
            return;
        }
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey());
            byte[] encrypted = cipher.doFinal(secret.getBytes(StandardCharsets.UTF_8));
            byte[] iv = cipher.getIV();
            byte[] combined = new byte[iv.length + encrypted.length];
            System.arraycopy(iv, 0, combined, 0, iv.length);
            System.arraycopy(encrypted, 0, combined, iv.length, encrypted.length);
            prefs().edit().putString(VALUE_KEY, Base64.encodeToString(combined, Base64.NO_WRAP)).apply();
            JSObject out = new JSObject();
            out.put("saved", true);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("ذخیره امن کلید اتصال ناموفق بود.", e);
        }
    }

    @PluginMethod
    public void get(PluginCall call) {
        try {
            String encoded = prefs().getString(VALUE_KEY, null);
            JSObject out = new JSObject();
            if (encoded == null || encoded.isEmpty()) {
                out.put("saved", false);
                out.put("secret", "");
                call.resolve(out);
                return;
            }
            byte[] combined = Base64.decode(encoded, Base64.NO_WRAP);
            if (combined.length <= 12) throw new IllegalStateException("Encrypted secret is incomplete.");
            byte[] iv = new byte[12];
            byte[] encrypted = new byte[combined.length - 12];
            System.arraycopy(combined, 0, iv, 0, 12);
            System.arraycopy(combined, 12, encrypted, 0, encrypted.length);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), new GCMParameterSpec(128, iv));
            String secret = new String(cipher.doFinal(encrypted), StandardCharsets.UTF_8);
            out.put("saved", true);
            out.put("secret", secret);
            call.resolve(out);
        } catch (Exception e) {
            call.reject("خواندن کلید از حافظه امن ناموفق بود.", e);
        }
    }

    @PluginMethod
    public void clear(PluginCall call) {
        prefs().edit().remove(VALUE_KEY).apply();
        JSObject out = new JSObject();
        out.put("cleared", true);
        call.resolve(out);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private SecretKey getOrCreateKey() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        java.security.Key existing = keyStore.getKey(KEY_ALIAS, null);
        if (existing instanceof SecretKey) return (SecretKey) existing;
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,
                KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setRandomizedEncryptionRequired(true)
                .setUserAuthenticationRequired(false)
                .build());
        return generator.generateKey();
    }
}
