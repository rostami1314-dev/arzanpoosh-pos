package ir.arzanpoosh.store;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.appcompat.app.AppCompatActivity;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.Scopes;
import com.google.android.gms.common.api.Scope;
import com.google.android.gms.tasks.Task;
import java.util.Arrays;

public class DriveAuthorizationActivity extends AppCompatActivity {
    private ActivityResultLauncher<IntentSenderRequest> authorizationLauncher;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        authorizationLauncher = registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(),
            result -> {
                if (result.getResultCode() != Activity.RESULT_OK) {
                    finishWithError("اجازه دسترسی به Google Drive داده نشد.");
                    return;
                }
                try {
                    AuthorizationResult authorizationResult =
                        Identity.getAuthorizationClient(this)
                            .getAuthorizationResultFromIntent(result.getData());
                    finishWithToken(authorizationResult.getAccessToken());
                } catch (Exception error) {
                    finishWithError(error.getMessage());
                }
            }
        );
        requestDriveAuthorization();
    }

    private void requestDriveAuthorization() {
        AuthorizationRequest request = AuthorizationRequest.builder()
            .setRequestedScopes(Arrays.asList(new Scope(Scopes.DRIVE_FILE)))
            .build();
        Identity.getAuthorizationClient(this).authorize(request)
            .addOnSuccessListener(this, result -> {
                if (result.hasResolution()) {
                    try {
                        authorizationLauncher.launch(
                            new IntentSenderRequest.Builder(result.getPendingIntent().getIntentSender()).build()
                        );
                    } catch (Exception error) {
                        finishWithError(error.getMessage());
                    }
                } else {
                    finishWithToken(result.getAccessToken());
                }
            })
            .addOnFailureListener(this, error -> finishWithError(error.getMessage()));
    }

    private void finishWithToken(String token) {
        if (token == null || token.isEmpty()) {
            finishWithError("Google توکن دسترسی برنگرداند.");
            return;
        }
        Intent data = new Intent();
        data.putExtra("accessToken", token);
        setResult(Activity.RESULT_OK, data);
        finish();
    }

    private void finishWithError(String message) {
        Intent data = new Intent();
        data.putExtra("error", message == null ? "خطای مجوز Google Drive" : message);
        setResult(Activity.RESULT_CANCELED, data);
        finish();
    }
}