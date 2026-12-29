package ir.arzanpoosh.store;

import android.os.Build;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "ArzanPooshBiometric")
public class BiometricAuthPlugin extends Plugin {
    @PluginMethod
    public void availability(PluginCall call) {
        try {
            int result = BiometricManager.from(getContext()).canAuthenticate(
                BiometricManager.Authenticators.BIOMETRIC_STRONG
            );
            JSObject response = new JSObject();
            response.put("available", result == BiometricManager.BIOMETRIC_SUCCESS);
            response.put("code", result);
            call.resolve(response);
        } catch (Throwable error) {
            JSObject response = new JSObject();
            response.put("available", false);
            response.put("message", error.getMessage() == null ? "Biometric unavailable" : error.getMessage());
            call.resolve(response);
        }
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        if (!(getActivity() instanceof FragmentActivity)) {
            call.reject("Android activity is not ready for biometric authentication");
            return;
        }
        try {
            int availability = BiometricManager.from(getContext()).canAuthenticate(
                BiometricManager.Authenticators.BIOMETRIC_STRONG
            );
            if (availability != BiometricManager.BIOMETRIC_SUCCESS) {
                JSObject unavailable = new JSObject();
                unavailable.put("success", false);
                unavailable.put("fallback", true);
                unavailable.put("code", availability);
                call.resolve(unavailable);
                return;
            }

            FragmentActivity activity = (FragmentActivity) getActivity();
            AtomicBoolean completed = new AtomicBoolean(false);
            activity.runOnUiThread(() -> {
                try {
                    BiometricPrompt prompt = new BiometricPrompt(
                        activity,
                        ContextCompat.getMainExecutor(activity),
                        new BiometricPrompt.AuthenticationCallback() {
                            @Override
                            public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
                                if (completed.compareAndSet(false, true)) {
                                    JSObject response = new JSObject();
                                    response.put("success", true);
                                    response.put("fallback", false);
                                    call.resolve(response);
                                }
                            }

                            @Override
                            public void onAuthenticationError(int errorCode, CharSequence errString) {
                                if (completed.compareAndSet(false, true)) {
                                    JSObject response = new JSObject();
                                    response.put("success", false);
                                    response.put("fallback", true);
                                    response.put("code", errorCode);
                                    response.put("message", errString == null ? "" : errString.toString());
                                    call.resolve(response);
                                }
                            }

                            @Override
                            public void onAuthenticationFailed() {
                                // Keep the system prompt open; no app-level failure is counted here.
                            }
                        }
                    );

                    BiometricPrompt.PromptInfo info = new BiometricPrompt.PromptInfo.Builder()
                        .setTitle("ورود امن به ارزان‌پوش")
                        .setSubtitle("برای ورود، اثر انگشت خود را تأیید کنید")
                        .setNegativeButtonText("ورود با رمز برنامه")
                        .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                        .build();
                    prompt.authenticate(info);
                } catch (Throwable error) {
                    if (completed.compareAndSet(false, true)) {
                        JSObject response = new JSObject();
                        response.put("success", false);
                        response.put("fallback", true);
                        response.put("message", error.getMessage() == null ? "Biometric prompt failed" : error.getMessage());
                        call.resolve(response);
                    }
                }
            });
        } catch (Throwable error) {
            JSObject response = new JSObject();
            response.put("success", false);
            response.put("fallback", true);
            response.put("message", error.getMessage() == null ? "Biometric authentication failed" : error.getMessage());
            call.resolve(response);
        }
    }
}
