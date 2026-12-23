package ir.arzanpoosh.store;

import android.app.Activity;
import android.content.Intent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.JSObject;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.PluginMethod;

@CapacitorPlugin(name = "GoogleDrive")
public class GoogleDrivePlugin extends Plugin {
    @PluginMethod
    public void authorize(PluginCall call) {
        Intent intent = new Intent(getContext(), DriveAuthorizationActivity.class);
        startActivityForResult(call, intent, "authorizationFinished");
    }

    @ActivityCallback
    private void authorizationFinished(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            String message = result.getData() != null
                ? result.getData().getStringExtra("error") : "درخواست مجوز Google Drive لغو شد.";
            call.reject(message == null ? "مجوز Google Drive دریافت نشد." : message);
            return;
        }
        String token = result.getData().getStringExtra("accessToken");
        if (token == null || token.isEmpty()) {
            call.reject("توکن دسترسی Google Drive دریافت نشد.");
            return;
        }
        JSObject response = new JSObject();
        response.put("accessToken", token);
        call.resolve(response);
    }
}