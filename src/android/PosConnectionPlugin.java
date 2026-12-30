package ir.arzanpoosh.store;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;

@CapacitorPlugin(name = "ArzanPooshPosConnection")
public class PosConnectionPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private static final Pattern IPV4 = Pattern.compile("^\\d{1,3}(?:\\.\\d{1,3}){3}$");

    @PluginMethod
    public void testConnection(PluginCall call) {
        String rawHost = call.getString("host", "").trim();
        Integer port = call.getInt("port");
        if (!IPV4.matcher(rawHost).matches()) {
            call.reject("فرمت IP کارت‌خوان معتبر نیست.");
            return;
        }
        if (port == null || port < 1 || port > 65535) {
            call.reject("پورت باید بین ۱ تا ۶۵۵۳۵ باشد.");
            return;
        }
        String[] parts = rawHost.split("\\.");
        StringBuilder normalized = new StringBuilder();
        for (int i = 0; i < parts.length; i++) {
            int octet;
            try { octet = Integer.parseInt(parts[i]); }
            catch (NumberFormatException error) { call.reject("IP معتبر نیست."); return; }
            if (octet < 0 || octet > 255) { call.reject("بخش‌های IP باید بین صفر تا ۲۵۵ باشند."); return; }
            if (i > 0) normalized.append('.');
            normalized.append(octet);
        }
        final String connectHost = normalized.toString();
        final int connectPort = port;
        executor.execute(() -> {
            try (Socket socket = new Socket()) {
                socket.connect(new InetSocketAddress(connectHost, connectPort), 3000);
                JSObject result = new JSObject();
                result.put("reachable", true);
                result.put("host", rawHost);
                result.put("port", connectPort);
                call.resolve(result);
            } catch (Exception error) {
                JSObject result = new JSObject();
                result.put("reachable", false);
                result.put("host", rawHost);
                result.put("port", connectPort);
                result.put("message", error.getMessage() == null ? "اتصال برقرار نشد." : error.getMessage());
                call.resolve(result);
            }
        });
    }
}
