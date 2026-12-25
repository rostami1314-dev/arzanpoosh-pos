package ir.arzanpoosh.store;

import android.app.Activity;
import android.content.Intent;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.PluginMethod;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "GoogleDrive")
public class GoogleDrivePlugin extends Plugin {
    private static final String API = "https://www.googleapis.com/drive/v3";
    private static final String UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
    private static final String FOLDER_NAME = "ArzanPoosh Sync";
    private static final String FOLDER_MIME = "application/vnd.google-apps.folder";
    private static final String OP_PREFIX = "arzanpoosh-op-";
    private static final Pattern TAG_PATTERN = Pattern.compile("^[a-f0-9]{64}$");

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

    @PluginMethod
    public void ensureFolder(PluginCall call) {
        final String token = call.getString("accessToken", "");
        runDriveTask(call, () -> {
            String q = encode("name = '" + FOLDER_NAME + "' and mimeType = '" + FOLDER_MIME + "' and trashed = false");
            JSONObject listed = new JSONObject(request(API + "/files?q=" + q + "&spaces=drive&fields=files(id,name,createdTime)&pageSize=100", token, "GET", null, null));
            JSONArray files = listed.optJSONArray("files");
            if (files != null && files.length() > 0) {
                String id = files.getJSONObject(0).optString("id", "");
                if (!id.isEmpty()) { JSObject response = new JSObject(); response.put("folderId", id); return response; }
            }
            JSONObject metadata = new JSONObject();
            metadata.put("name", FOLDER_NAME);
            metadata.put("mimeType", FOLDER_MIME);
            JSONObject created = new JSONObject(request(API + "/files?fields=id,name", token, "POST", "application/json; charset=UTF-8", metadata.toString()));
            String id = created.optString("id", "");
            if (id.isEmpty()) throw new Exception("Google Drive شناسه پوشه همگام‌سازی را برنگرداند.");
            JSObject response = new JSObject(); response.put("folderId", id); return response;
        });
    }

    @PluginMethod
    public void pushEntry(PluginCall call) {
        final String token = call.getString("accessToken", "");
        final String folderId = call.getString("folderId", "");
        final JSObject entry = call.getObject("entry");
        runDriveTask(call, () -> {
            validateEnvelope(entry);
            if (folderId.isEmpty()) throw new Exception("شناسه پوشه همگام‌سازی معتبر نیست.");
            String operationTag = entry.getString("operationTag");
            String name = OP_PREFIX + operationTag + ".json";
            String q = encode("'" + folderId + "' in parents and name = '" + name + "' and trashed = false");
            JSONObject listed = new JSONObject(request(API + "/files?q=" + q + "&spaces=drive&fields=files(id,name)&pageSize=10", token, "GET", null, null));
            JSONArray files = listed.optJSONArray("files");
            if (files != null && files.length() > 0) {
                JSObject response = new JSObject(); response.put("uploaded", false); response.put("duplicate", true); response.put("fileId", files.getJSONObject(0).optString("id", "")); return response;
            }
            JSONObject metadata = new JSONObject();
            metadata.put("name", name);
            metadata.put("mimeType", "application/json");
            JSONArray parents = new JSONArray();
            parents.put(folderId);
            metadata.put("parents", parents);
            String boundary = "----ArzanPooshNative" + Long.toHexString(System.nanoTime());
            String body = "--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"
                + metadata.toString() + "\r\n--" + boundary + "\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n"
                + entry.toString() + "\r\n--" + boundary + "--";
            JSONObject saved = new JSONObject(request(UPLOAD + "?uploadType=multipart&fields=id,name,createdTime", token, "POST",
                "multipart/related; boundary=" + boundary, body));
            String fileId = saved.optString("id", "");
            if (fileId.isEmpty()) throw new Exception("Google Drive ارسال عملیات را تأیید نکرد.");
            JSObject response = new JSObject(); response.put("uploaded", true); response.put("duplicate", false); response.put("fileId", fileId); return response;
        });
    }

    @PluginMethod
    public void pullEntries(PluginCall call) {
        final String token = call.getString("accessToken", "");
        final String folderId = call.getString("folderId", "");
        runDriveTask(call, () -> {
            if (folderId.isEmpty()) throw new Exception("شناسه پوشه همگام‌سازی معتبر نیست.");
            String q = encode("'" + folderId + "' in parents and name contains '" + OP_PREFIX + "' and trashed = false");
            List<JSONObject> entries = new ArrayList<>();
            String pageToken = "";
            do {
                String url = API + "/files?q=" + q + "&spaces=drive&fields=nextPageToken,files(id,name,createdTime)&pageSize=100"
                    + (pageToken.isEmpty() ? "" : "&pageToken=" + encode(pageToken));
                JSONObject listed = new JSONObject(request(url, token, "GET", null, null));
                JSONArray files = listed.optJSONArray("files");
                if (files != null) {
                    for (int i = 0; i < files.length(); i++) {
                        JSONObject file = files.getJSONObject(i);
                        String id = file.optString("id", "");
                        if (id.isEmpty()) continue;
                        JSONObject entry = new JSONObject(request(API + "/files/" + encode(id) + "?alt=media", token, "GET", null, null));
                        validateEnvelope(entry);
                        entries.add(entry);
                    }
                }
                pageToken = listed.optString("nextPageToken", "");
            } while (!pageToken.isEmpty());
            entries.sort(Comparator.comparing((JSONObject item) -> item.optString("deviceId", ""))
                .thenComparingLong(item -> item.optLong("sequence", 0)));
            JSArray result = new JSArray();
            for (JSONObject entry : entries) result.put(entry);
            JSObject response = new JSObject(); response.put("entries", result); return response;
        });
    }

    private interface DriveWork { JSObject run() throws Exception; }

    private void runDriveTask(PluginCall call, DriveWork work) {
        if (call == null) return;
        new Thread(() -> {
            try {
                JSObject result = work.run();
                getActivity().runOnUiThread(() -> call.resolve(result));
            } catch (Exception error) {
                String message = error.getMessage() == null ? "ارتباط بومی Google Drive ناموفق بود." : error.getMessage();
                getActivity().runOnUiThread(() -> call.reject(message, error));
            }
        }, "ArzanPooshGoogleDrive").start();
    }

    private static String request(String address, String token, String method, String contentType, String body) throws Exception {
        if (token == null || token.trim().isEmpty()) throw new Exception("توکن دسترسی Google Drive موجود نیست.");
        URL url = new URL(address);
        if (!"https".equalsIgnoreCase(url.getProtocol()) || !"www.googleapis.com".equalsIgnoreCase(url.getHost())) {
            throw new Exception("درخواست خارج از دامنه امن Google Drive رد شد.");
        }
        HttpURLConnection connection = (HttpURLConnection) url.openConnection();
        connection.setRequestMethod(method);
        connection.setConnectTimeout(20000);
        connection.setReadTimeout(30000);
        connection.setRequestProperty("Authorization", "Bearer " + token);
        connection.setRequestProperty("Accept", "application/json");
        if (contentType != null) connection.setRequestProperty("Content-Type", contentType);
        if (body != null) {
            connection.setDoOutput(true);
            byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream output = connection.getOutputStream()) { output.write(bytes); }
        }
        int status = connection.getResponseCode();
        InputStream input = status >= 200 && status < 300 ? connection.getInputStream() : connection.getErrorStream();
        String response = readLimited(input, 15 * 1024 * 1024);
        connection.disconnect();
        if (status < 200 || status >= 300) throw new Exception("خطای Google Drive (" + status + "): " + response.substring(0, Math.min(300, response.length())));
        return response;
    }

    private static String readLimited(InputStream input, int limit) throws Exception {
        if (input == null) return "";
        try (InputStream stream = input; ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            int total = 0, count;
            while ((count = stream.read(buffer)) != -1) {
                total += count;
                if (total > limit) throw new Exception("پاسخ Google Drive بیش از حد مجاز است.");
                output.write(buffer, 0, count);
            }
            return output.toString("UTF-8");
        }
    }

    private static String encode(String value) throws Exception {
        return URLEncoder.encode(value, "UTF-8");
    }

    private static void validateEnvelope(JSONObject entry) throws Exception {
        if (entry == null || !"arzanpoosh-encrypted-operation-v1".equals(entry.optString("format", ""))
            || entry.optInt("version", 0) != 1 || !TAG_PATTERN.matcher(entry.optString("operationTag", "")).matches()) {
            throw new Exception("قالب عملیات رمزگذاری‌شده معتبر نیست.");
        }
        byte[] iv = Base64.decode(entry.optString("iv", ""), Base64.DEFAULT);
        byte[] cipher = Base64.decode(entry.optString("ciphertext", ""), Base64.DEFAULT);
        if (iv.length != 12 || cipher.length < 17 || cipher.length > 12 * 1024 * 1024) {
            throw new Exception("اندازه داده رمزگذاری‌شده معتبر نیست.");
        }
    }
}
