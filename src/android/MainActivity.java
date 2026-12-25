package ir.arzanpoosh.store;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GoogleDrivePlugin.class);
        registerPlugin(BiometricAuthPlugin.class);
        registerPlugin(BackgroundBackupPlugin.class);
        super.onCreate(savedInstanceState);
    }
}