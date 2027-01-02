package ir.arzanpoosh.store;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Date;
import java.util.Locale;
import org.json.JSONObject;

public class LocalBackupWorker extends Worker {
    public LocalBackupWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        File latest = new File(getApplicationContext().getFilesDir(), "arzanpoosh-backup-latest.json");
        if (!latest.isFile() || latest.length() == 0) return Result.retry();

        try {
            if (latest.length() <= 0 || latest.length() > Integer.MAX_VALUE) return Result.retry();
            byte[] data = new byte[(int) latest.length()];
            try (FileInputStream check = new FileInputStream(latest)) {
                int offset = 0;
                while (offset < data.length) {
                    int count = check.read(data, offset, data.length - offset);
                    if (count < 0) return Result.retry();
                    offset += count;
                }
            }
            JSONObject snapshot = new JSONObject(new String(data, java.nio.charset.StandardCharsets.UTF_8));
            if (snapshot.optJSONArray("products") == null || snapshot.optJSONArray("sales") == null) return Result.retry();
        } catch (Exception invalidSnapshot) {
            return Result.retry();
        }

        File folder = new File(getApplicationContext().getFilesDir(), "arzanpoosh-backups");
        if (!folder.exists() && !folder.mkdirs()) return Result.retry();

        String stamp = new SimpleDateFormat("yyyyMMdd-HHmmss-SSS", Locale.US).format(new Date());
        File target = new File(folder, "arzanpoosh-" + stamp + ".json");
        File temp = new File(folder, target.getName() + ".tmp");
        try {
            try (FileInputStream input = new FileInputStream(latest);
                 FileOutputStream output = new FileOutputStream(temp)) {
                byte[] buffer = new byte[32 * 1024];
                int count;
                while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                output.getFD().sync();
            }
            if (!temp.renameTo(target)) { temp.delete(); return Result.retry(); }

            File[] backups = folder.listFiles((dir, name) -> name.startsWith("arzanpoosh-") && name.endsWith(".json"));
            if (backups != null) {
                Arrays.sort(backups, Comparator.comparingLong(File::lastModified).reversed());
                for (int i = 28; i < backups.length; i++) backups[i].delete();
            }
            return Result.success();
        } catch (Exception error) {
            temp.delete();
            return Result.retry();
        }
    }
}
