package ir.arzanpoosh.store;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleDrivePlugin.class);
        registerPlugin(BackgroundBackupPlugin.class);
        registerPlugin(BiometricAuthPlugin.class);
        registerPlugin(PosConnectionPlugin.class);
        registerPlugin(TelegramSecretPlugin.class);
        super.onCreate(savedInstanceState);
    }
}