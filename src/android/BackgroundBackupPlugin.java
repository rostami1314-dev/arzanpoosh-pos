package ir.arzanpoosh.store;

import android.content.Context;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import java.io.OutputStream;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.PluginMethod;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.ByteArrayOutputStream;
import org.json.JSONObject;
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
        recoverSnapshotFiles(getContext());
        schedule(getContext());
    }

    private static boolean isValidSnapshot(File file) {
        if (!file.isFile() || file.length() <= 0 || file.length() > Integer.MAX_VALUE) return false;
        try (FileInputStream input = new FileInputStream(file);
             ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[32 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
            JSONObject snapshot = new JSONObject(output.toString("UTF-8"));
            return snapshot.optJSONArray("products") != null && snapshot.optJSONArray("sales") != null;
        } catch (Exception invalid) {
            return false;
        }
    }

    private static void recoverSnapshotFiles(Context context) {
        File target = new File(context.getFilesDir(), "arzanpoosh-backup-latest.json");
        File previous = new File(context.getFilesDir(), "arzanpoosh-backup-latest.previous");
        File temp = new File(context.getFilesDir(), "arzanpoosh-backup-latest.tmp");
        if (!isValidSnapshot(target) && isValidSnapshot(previous)) {
            if (target.exists()) target.delete();
            if (!previous.renameTo(target)) {
                throw new IllegalStateException("بازیابی snapshot قبلی پس از توقف ناگهانی ناموفق بود.");
            }
        } else if (isValidSnapshot(target) && previous.exists()) {
            previous.delete();
        }
        if (temp.exists()) temp.delete();
    }

    private static void schedule(Context context) {
        Constraints constraints = new Constraints.Builder()
            .setRequiresStorageNotLow(true)
            .build();
        PeriodicWorkRequest request = new PeriodicWorkRequest.Builder(
            LocalBackupWorker.class, 30, TimeUnit.MINUTES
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
        result.put("intervalMinutes", 30);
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
    public void exportLatestBackup(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            call.reject("ذخیره مستقیم در پوشه دانلودها در این نسخه اندروید پشتیبانی نمی‌شود.");
            return;
        }
        IO.execute(() -> {
            Uri createdUri = null;
            try {
                File folder = new File(getContext().getFilesDir(), "arzanpoosh-backups");
                File[] backups = folder.listFiles((dir, name) -> name.startsWith("arzanpoosh-") && name.endsWith(".json"));
                if (backups == null || backups.length == 0) throw new IllegalStateException("هنوز نسخه پشتیبان زمان‌بندی‌شده‌ای ساخته نشده است.");
                File latest = backups[0];
                for (File candidate : backups) if (candidate.lastModified() > latest.lastModified()) latest = candidate;
                if (!isValidSnapshot(latest)) throw new IllegalStateException("ساختار آخرین نسخه پشتیبان معتبر نیست.");
                String fileName = "arzanpoosh-background-" + new java.text.SimpleDateFormat("yyyyMMdd-HHmmss", java.util.Locale.US).format(new java.util.Date()) + ".json";
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                values.put(MediaStore.Downloads.MIME_TYPE, "application/json");
                values.put(MediaStore.Downloads.RELATIVE_PATH, android.os.Environment.DIRECTORY_DOWNLOADS + "/ArzanPoosh");
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                createdUri = getContext().getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (createdUri == null) throw new IllegalStateException("ساخت فایل در پوشه دانلودها ناموفق بود.");
                try (FileInputStream input = new FileInputStream(latest);
                     OutputStream output = getContext().getContentResolver().openOutputStream(createdUri, "w")) {
                    if (output == null) throw new IllegalStateException("امکان نوشتن فایل خروجی وجود ندارد.");
                    byte[] buffer = new byte[32 * 1024];
                    int count;
                    while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                    output.flush();
                }
                ContentValues complete = new ContentValues();
                complete.put(MediaStore.Downloads.IS_PENDING, 0);
                getContext().getContentResolver().update(createdUri, complete, null, null);
                JSObject result = new JSObject();
                result.put("saved", true);
                result.put("fileName", fileName);
                result.put("location", "Downloads/ArzanPoosh");
                call.resolve(result);
            } catch (Exception error) {
                if (createdUri != null) {
                    try { getContext().getContentResolver().delete(createdUri, null, null); } catch (Exception ignored) {}
                }
                call.reject("ذخیره نسخه پشتیبان در پوشه دانلودها ناموفق بود: " + error.getMessage(), error);
            }
        });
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
                recoverSnapshotFiles(getContext());
                File target = new File(getContext().getFilesDir(), "arzanpoosh-backup-latest.json");
                File temp = new File(getContext().getFilesDir(), "arzanpoosh-backup-latest.tmp");
                try (FileOutputStream output = new FileOutputStream(temp)) {
                    output.write(json.getBytes(StandardCharsets.UTF_8));
                    output.getFD().sync();
                }
                File previous = new File(getContext().getFilesDir(), "arzanpoosh-backup-latest.previous");
                if (previous.exists() && !previous.delete()) throw new IllegalStateException("پاک‌کردن نسخه موقت قبلی ناموفق بود.");
                boolean hadTarget = target.exists();
                if (hadTarget && !target.renameTo(previous)) throw new IllegalStateException("آماده‌سازی جایگزینی snapshot قبلی ناموفق بود.");
                if (!temp.renameTo(target)) {
                    if (hadTarget) previous.renameTo(target);
                    throw new IllegalStateException("ثبت snapshot جدید ناموفق بود؛ نسخه قبلی حفظ شد.");
                }
                if (previous.exists()) previous.delete();
                call.resolve();
            } catch (Exception error) {
                call.reject("ذخیره نسخه آماده پشتیبان ناموفق بود: " + error.getMessage(), error);
            }
        });
    }
}
