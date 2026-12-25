package ir.arzanpoosh.store;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.PluginMethod;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name = "BackgroundBackup")
public class BackgroundBackupPlugin extends Plugin {
    private static final String WORK_NAME = "arzanpoosh-six-hour-local-backup";
    private static final ExecutorService IO = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        super.load();
        schedule(getContext());
    }

    private static void schedule(Context context) {
        Constraints constraints = new Constraints.Builder()
            .setRequiresStorageNotLow(true)
            .build();
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
            LocalBackupWorker.class, 6, TimeUnit.HOURS
        ).setConstraints(constraints).build();
        WorkManager.getInstance(context).enqueueUniquePeriodicWork(
            WORK_NAME, ExistingPeriodicWorkPolicy.UPDATE, request
        );
    }

    @PluginMethod
    public void schedule(PluginCall call) {
        schedule(getContext());
        JSObject result = new JSObject();
        result.put("scheduled", true);
        result.put("intervalHours", 6);
        call.resolve(result);
    }

    @PluginMethod
    public void getLatestBackup(PluginCall call) {
        File folder = new File(getContext().getFilesDir(), "arzanpoosh-backups");
        File[] backups = folder.listFiles((dir, name) -> name.startsWith("arzanpoosh-") && name.endsWith(".json"));
        if (backups == null || backups.length == 0) {
            call.reject("هنوز نسخه پشتیبان زمان‌بندی‌شده‌ای ساخته نشده است.");
            return;
        }
        File latest = backups[0];
        for (File candidate : backups) {
            if (candidate.lastModified() > latest.lastModified()) latest = candidate;
        }
        try (FileInputStream input = new FileInputStream(latest)) {
            byte[] bytes = new byte[(int) latest.length()];
            int offset = 0;
            while (offset < bytes.length) {
                int count = input.read(bytes, offset, bytes.length - offset);
                if (count < 0) break;
                offset += count;
            }
            JSObject result = new JSObject();
            result.put("json", new String(bytes, 0, offset, StandardCharsets.UTF_8));
            result.put("fileName", latest.getName());
            result.put("createdAt", latest.lastModified());
            call.resolve(result);
        } catch (Exception error) {
            call.reject("خواندن نسخه پشتیبان زمان‌بندی‌شده ناموفق بود: " + error.getMessage(), error);
        }
    }

    @PluginMethod
    public void saveSnapshot(PluginCall call) {
        String json = call.getString("json");
        if (json == null || json.isEmpty()) {
            call.reject("محتوای پشتیبان خالی است.");
            return;
        }
        IO.execute(() -> {
            try {
                File target = new File(getContext().getFilesDir(), "arzanpoosh-backup-latest.json");
                File temp = new File(getContext().getFilesDir(), "arzanpoosh-backup-latest.tmp");
                try (FileOutputStream output = new FileOutputStream(temp)) {
                    output.write(json.getBytes(StandardCharsets.UTF_8));
                    output.getFD().sync();
                }
                if (target.exists() && !target.delete()) throw new IllegalStateException("پاک‌کردن snapshot قبلی ناموفق بود.");
                if (!temp.renameTo(target)) throw new IllegalStateException("ثبت snapshot جدید ناموفق بود.");
                call.resolve();
            } catch (Exception error) {
                call.reject("ذخیره نسخه آماده پشتیبان ناموفق بود: " + error.getMessage(), error);
            }
        });
    }
}
