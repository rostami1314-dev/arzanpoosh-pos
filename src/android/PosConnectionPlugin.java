package ir.arzanpoosh.store;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.EOFException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

@CapacitorPlugin(name = "ArzanPooshPosConnection")
public class PosConnectionPlugin extends Plugin {
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private static final byte[] MAC_KEY = new byte[] {(byte)0x23,(byte)0xAB,(byte)0xE1,(byte)0x82,(byte)0xCA,(byte)0xB5,(byte)0x64,(byte)0x7D};
    private static final byte[] MAC_IV = new byte[8];

    @PluginMethod
    public void testConnection(PluginCall call) {
        final String host = call.getString("host", "").trim();
        final Integer port = call.getInt("port");
        if (!validHost(host) || port == null || port < 1 || port > 65535) {
            call.reject("IP یا پورت معتبر نیست.");
            return;
        }
        executor.execute(() -> {
            try (Socket socket = open(host, port, 3000)) {
                JSObject out = new JSObject();
                out.put("reachable", true); out.put("host", host); out.put("port", port);
                call.resolve(out);
            } catch (Exception e) {
                JSObject out = new JSObject();
                out.put("reachable", false); out.put("host", host); out.put("port", port);
                out.put("message", safeMessage(e));
                call.resolve(out);
            }
        });
    }

    @PluginMethod
    public void ssp1126ConnectionTest(PluginCall call) {
        final String host = call.getString("host", "").trim();
        final Integer port = call.getInt("port");
        if (!validHost(host) || port == null || port < 1 || port > 65535) {
            call.reject("IP یا پورت معتبر نیست."); return;
        }
        executor.execute(() -> {
            try {
                TxResult result = runConnectionTest(host, port);
                call.resolve(result.toJs());
            } catch (Exception e) {
                JSObject out = new JSObject();
                out.put("ok", false); out.put("timedOut", e instanceof java.net.SocketTimeoutException);
                out.put("message", safeMessage(e));
                call.resolve(out);
            }
        });
    }

    @PluginMethod
    public void discoverSsp1126Port(PluginCall call) {
        final String host = call.getString("host", "").trim();
        if (!validHost(host)) { call.reject("IP کارت‌خوان معتبر نیست."); return; }
        executor.execute(() -> {
            // Candidate ports only. Include 5000 as an explicitly requested probe, but accept it only if the full SSP1126 handshake succeeds; this does not assume it is the payment-server port.
            final int[] candidates = new int[] {1197, 5000, 10001, 10002, 2000, 2001, 7000, 7001, 8000, 8001, 9000, 9001, 10000, 11000, 12000, 20000, 30000};
            StringBuilder checked = new StringBuilder();
            for (int candidate : candidates) {
                try {
                    boolean valid = runAuthorizedOperationsProbe(host, candidate);
                    if (valid) {
                        JSObject out = new JSObject();
                        out.put("found", true); out.put("port", candidate);
                        out.put("message", "پورت با پاسخ معتبر SSP1126 شناسایی شد.");
                        call.resolve(out);
                        return;
                    }
                } catch (Exception ignored) {
                    // A reachable TCP port is not enough; only a valid SSP1126 exchange is accepted.
                }
                if (checked.length() > 0) checked.append(",");
                checked.append(candidate);
            }
            JSObject out = new JSObject();
            out.put("found", false);
            out.put("checkedPorts", checked.toString());
            out.put("message", "در پورت‌های متداول بررسی‌شده پاسخ معتبر SSP1126 پیدا نشد. ممکن است پورت دستگاه سفارشی باشد یا PC-POS فعال نباشد.");
            call.resolve(out);
        });
    }

    // Use the known SSP1126 authorization inquiry (390000) for port discovery.
    // The separate 410000 diagnostic handshake timed out on the user's 10.062.00PO terminal,
    // while 390000 returned a valid 390001 response. A TCP-open port is never accepted alone.
    private static boolean runAuthorizedOperationsProbe(String host, int port) {
        Socket socket = null;
        try {
            socket = open(host, port, 2000);
            socket.setSoTimeout(3500);
            send(socket, base("390000").str(49, "364").packMac());
            Iso initial = receive(socket, 3500);
            if (!"15".equals(initial.get(39))) return false;
            Iso response = receive(socket, 5000);
            if (!"390001".equals(response.get(3))) return false;
            String flags = response.get(48);
            String[] parts = flags == null ? new String[0] : flags.split("\\*", -1);
            if (parts.length < 9) return false;
            for (int i = 0; i < 9; i++) {
                if (!"0".equals(parts[i]) && !"1".equals(parts[i])) return false;
            }
            return true;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (socket != null) {
                try { send(socket, base("000001").packMac()); } catch (Exception ignored) {}
                try { socket.close(); } catch (Exception ignored) {}
            }
        }
    }

    @PluginMethod
    public void authorizedOperations(PluginCall call) {
        final String host = call.getString("host", "").trim();
        final Integer port = call.getInt("port");
        if (!validHost(host) || port == null || port < 1 || port > 65535) {
            call.resolve(purchaseValidationError("validate_connection", "IP یا پورت معتبر نیست."));
            return;
        }
        executor.execute(() -> {
            Socket socket = null;
            JSObject out = new JSObject();
            String diagnosticStage = "connect";
            String initialAckForError = "";
            try {
                socket = open(host, port, 5000);
                socket.setSoTimeout(10000);
                // SSP1126 DoGetAuthorizedOperations: DE3=390000, DE49=364.
                diagnosticStage = "send_authorized_operations_request";
                send(socket, base("390000").str(49, "364").packMac());
                diagnosticStage = "wait_initial_ack_15";
                Iso accepted = receive(socket, 10000);
                String initial = accepted.get(39);
                initialAckForError = initial == null ? "" : initial;
                diagnosticStage = "wait_authorized_operations_390001";
                out.put("initialAckCode", initial == null ? "" : initial);
                if (!"15".equals(initial)) {
                    out.put("ok", false);
                    out.put("stage", "initial_ack");
                    out.put("responseCode", initial == null ? "" : initial);
                    out.put("message", responseText(initial));
                } else {
                    Iso response = receive(socket, 10000);
                    String proc = response.get(3), code = response.get(39);
                    String flags = response.get(48);
                    out.put("responseProc", proc == null ? "" : proc);
                    out.put("responseCode", code == null ? "" : code);
                    out.put("posVersion", response.get(57) == null ? "" : response.get(57));
                    out.put("transactionDate", response.get(46) == null ? "" : response.get(46));
                    out.put("rawFlags", flags == null ? "" : flags);
                    if (!"390001".equals(proc)) {
                        out.put("ok", false);
                        out.put("stage", "authorized_operations_response");
                        out.put("message", "کد پیام پاسخ استعلام با SSP1126 مطابقت ندارد.");
                    } else {
                        // DE48 flag 6 is the SSP1126 POS-starter purchase flag only.
                        // It must not be interpreted as permission for a PC-starter purchase.
                        // Never convert a malformed/missing flag into a false permission.
                        String[] parts = flags == null ? new String[0] : flags.split("\\*", -1);
                        boolean flagsValid = parts.length >= 9;
                        for (int i = 0; i < 9 && flagsValid; i++) {
                            if (!"0".equals(parts[i]) && !"1".equals(parts[i])) flagsValid = false;
                        }
                        out.put("flagsValid", flagsValid);
                        out.put("flagCount", parts.length);
                        out.put("posStarterPurchaseFlagPosition", 6);
                        if (flagsValid) {
                            StringBuilder normalized = new StringBuilder();
                            for (int i = 0; i < 9; i++) {
                                if (i > 0) normalized.append("*");
                                normalized.append(parts[i]);
                            }
                            out.put("parsedFlags", normalized.toString());
                            out.put("authorizationKnown", true);
                            out.put("posStarterPurchaseAllowed", "1".equals(parts[5]));
                            out.put("ok", true);
                            out.put("stage", "completed");
                            out.put("message", "پاسخ استعلام SSP1126 دریافت و ۹ مجوز طبق ترتیب مرجع تحلیل شد.");
                        } else {
                            out.put("authorizationKnown", false);
                            out.put("ok", false);
                            out.put("stage", "invalid_authorization_flags");
                            out.put("message", "پاسخ 390001 دریافت شد، اما DE48 ناقص یا با قالب غیرمنتظره است؛ وضعیت مجوز خرید قابل تعیین نیست.");
                        }
                    }
                }
            } catch (Exception e) {
                out.put("ok", false);
                out.put("authorizationKnown", false);
                out.put("stage", diagnosticStage);
                out.put("initialAckCode", initialAckForError);
                out.put("timedOut", e instanceof java.net.SocketTimeoutException);
                out.put("exceptionType", e.getClass().getSimpleName());
                out.put("message", safeMessage(e));
            } finally {
                if (socket != null) {
                    // The SSP1126 reference client sends Dispose and closes after this
                    // inquiry. It does not wait for a final 17 for processing code 390000.
                    try { send(socket, base("000001").packMac()); } catch (Exception ignored) {}
                    try { socket.close(); } catch (Exception ignored) {}
                }
            }
            call.resolve(out);
        });
    }

    @PluginMethod
    public void purchase(PluginCall call) {
        final String host = call.getString("host", "").trim();
        final Integer port = call.getInt("port");
        final Object rawAmount = call.getData().opt("amountRials");
        final Long amount = rawAmount instanceof Number
                ? ((Number) rawAmount).longValue()
                : (rawAmount == null ? null : parseLongOrNull(String.valueOf(rawAmount)));
        final String reference = call.getString("referenceData", "");
        final String terminalId = call.getString("terminalId", "");
        if (!validHost(host) || port == null || port < 1 || port > 65535) {
            call.resolve(purchaseValidationError("validate_request", "IP یا پورت معتبر نیست."));
            return;
        }
        if (amount == null || amount < 1 || amount > 999999999999L) {
            call.resolve(purchaseValidationError("validate_amount", "مبلغ ریالی برای ارسال به کارت‌خوان معتبر نیست."));
            return;
        }
        executor.execute(() -> {
            try {
                TxResult result = runPurchase(host, port, amount, reference, terminalId);
                call.resolve(result.toJs());
            } catch (Exception e) {
                JSObject out = purchaseValidationError("plugin_exception", safeMessage(e));
                out.put("timedOut", e instanceof java.net.SocketTimeoutException);
                out.put("outcomeUnknown", true);
                out.put("exceptionType", e.getClass().getSimpleName());
                call.resolve(out);
            }
        });
    }

    private static JSObject purchaseValidationError(String stage, String message) {
        JSObject out = new JSObject();
        out.put("ok", false);
        out.put("stage", stage);
        out.put("requestSent", false);
        out.put("outcomeUnknown", false);
        out.put("message", message);
        return out;
    }

    private static Long parseLongOrNull(String value) {
        try { return Long.parseLong(value); } catch (Exception ignored) { return null; }
    }

    private static boolean validHost(String host) {
        if (host == null || !host.matches("^\\d{1,3}(?:\\.\\d{1,3}){3}$")) return false;
        for (String p : host.split("\\.")) {
            try { int n = Integer.parseInt(p); if (n < 0 || n > 255) return false; }
            catch (Exception e) { return false; }
        }
        return true;
    }

    private static Socket open(String rawHost, int port, int timeout) throws Exception {
        String[] parts = rawHost.split("\\.");
        String host = Integer.parseInt(parts[0]) + "." + Integer.parseInt(parts[1]) + "." + Integer.parseInt(parts[2]) + "." + Integer.parseInt(parts[3]);
        Socket socket = new Socket();
        socket.connect(new InetSocketAddress(host, port), timeout);
        socket.setTcpNoDelay(true);
        return socket;
    }

    private static TxResult runConnectionTest(String host, int port) {
        TxResult result = new TxResult();
        Socket socket = null;
        try {
            // SSP1126 terminals may accept TCP immediately after a partial prior
            // session but ignore the first request until their PC-POS service recovers.
            // The public reference client measured a 1500 ms recovery gap after partial
            // sessions on 10.063 firmware; apply the conservative gap before this
            // diagnostic handshake (also useful after a previous timed-out test).
            Thread.sleep(1500L);
            result.stage = "connect";
            socket = open(host, port, 5000);
            socket.setSoTimeout(3000);
            result.stage = "send_test_request";
            byte[] testRequest = base("410000").str(49, "364").packMac();
            send(socket, testRequest);
            result.stage = "wait_initial_ack";
            Iso r15;
            try {
                r15 = receive(socket, 3000);
            } catch (java.net.SocketTimeoutException firstTimeout) {
                // A single retry is safe here: 410000 is a non-financial connection
                // inquiry, not a purchase or payment command.
                try { socket.close(); } catch (Exception ignored) {}
                socket = null;
                Thread.sleep(500L);
                result.stage = "reconnect_after_initial_timeout";
                socket = open(host, port, 5000);
                socket.setSoTimeout(3000);
                result.stage = "retry_initial_ack";
                send(socket, testRequest);
                r15 = receive(socket, 3000);
            }
            result.responseProc = r15.get(3);
            result.responseCode = r15.get(39);
            result.initialAckProc = result.responseProc;
            result.initialAckCode = result.responseCode;
            result.terminalId = r15.get(41);
            if (!"15".equals(r15.get(39))) throw protocolError("پاسخ شروع آزمون SSP1126 معتبر نیست.", r15);
            String tid = r15.get(41);
            result.stage = "wait_test_result";
            Iso r3 = receive(socket, 10000);
            result.responseProc = r3.get(3);
            result.responseCode = r3.get(39);
            result.testResultProc = result.responseProc;
            result.testResultCode = result.responseCode;
            if (!"410003".equals(r3.get(3))) throw protocolError("پاسخ مرحله دوم آزمون SSP1126 معتبر نیست.", r3);
            result.stage = "send_test_ack";
            Iso ack = base("000004");
            if (tid != null && !tid.isEmpty()) ack.str(41, tid);
            send(socket, ack.packMac());
            result.stage = "wait_final_ack";
            Iso r17 = receive(socket, 10000);
            result.responseProc = r17.get(3);
            result.responseCode = r17.get(39);
            result.finalAckProc = result.responseProc;
            result.finalAckCode = result.responseCode;
            if (!"17".equals(r17.get(39))) throw protocolError("پایان آزمون SSP1126 تأیید نشد.", r17);
            // Preserve the terminal's raw DE39 (normally 17 here); never replace it with a synthetic success code.
            result.ok = true;
            result.stage = "completed";
            result.message = "ارتباط و مکالمه پروتکل SSP1126 با کارت‌خوان موفق بود.";
        } catch (Exception e) {
            result.ok = false;
            result.timedOut = e instanceof java.net.SocketTimeoutException;
            result.message = safeMessage(e);
        } finally {
            if (socket != null) {
                try { send(socket, base("000001").packMac()); } catch (Exception ignored) {}
                try { socket.close(); } catch (Exception ignored) {}
            }
        }
        return result;
    }

    private static TxResult runPurchase(String host, int port, long amount, String reference, String terminalId) {
        TxResult result = new TxResult();
        boolean requestSent = false;
        Socket socket = null;
        try {
            result.stage = "connect";
            socket = open(host, port, 5000);
            socket.setSoTimeout(120000);
            result.stage = "build_purchase_request";
            // Ordinary PC-starter purchase: match the reference client exactly.
            // DE24/DE25 override and DE63 are reserved for identified purchaseId flows;
            // do not set them for a normal sale. base("000000") supplies DE25=14.
            Iso request = base("000000").num(4, String.format(Locale.US, "%012d", amount))
                    .str(46, "300").str(49, "364").str(57, "1.4.3.0");
            if (reference != null && !reference.isEmpty()) request.str(56, reference);
            if (terminalId != null && !terminalId.isEmpty()) request.str(41, terminalId);
            result.stage = "send_purchase_request";
            requestSent = true;
            result.requestSent = true;
            send(socket, request.packMac());
            result.stage = "wait_initial_ack";
            Iso accepted = receive(socket, 10000);
            result.responseProc = accepted.get(3);
            result.responseCode = accepted.get(39);
            result.terminalId = accepted.get(41);
            if (!"15".equals(result.responseCode)) {
                result.stage = "initial_ack_rejected";
                result.outcomeUnknown = false;
                result.message = responseText(result.responseCode);
                return result;
            }
            result.stage = "wait_financial_result";
            Iso financial = receive(socket, 120000);
            result.responseProc = financial.get(3);
            result.responseCode = financial.get(39);
            result.financialResponseCode = result.responseCode;
            if (!"000008".equals(result.responseProc)) {
                result.outcomeUnknown = true;
                throw protocolError("پاسخ مالی کارت‌خوان با قالب مورد انتظار مطابقت ندارد.", financial);
            }
            result.rrn = financial.get(37);
            result.traceNumber = financial.get(11);
            result.approvalCode = financial.get(38);
            result.cardMask = financial.get(62);
            result.amount = financial.get(6);
            result.transactionDate = financial.get(46);
            // Complete the SSP1126 acknowledgement even for a declined financial response.
            result.stage = "send_financial_ack";
            Iso ack = base("000004");
            if (result.terminalId != null && !result.terminalId.isEmpty()) ack.str(41, result.terminalId);
            send(socket, ack.packMac());
            result.stage = "wait_final_ack";
            Iso done = receive(socket, 10000);
            result.responseProc = done.get(3);
            result.finalResponseCode = done.get(39);
            if (!"17".equals(done.get(39))) {
                result.outcomeUnknown = true;
                result.stage = "invalid_final_ack";
                result.message = "تأیید نهایی کارت‌خوان معتبر نبود؛ وضعیت تراکنش نامشخص است.";
            } else if (!"00".equals(result.responseCode)) {
                result.outcomeUnknown = false;
                result.stage = "declined";
                result.message = responseText(result.responseCode);
            } else {
                String expectedAmount = String.format(Locale.US, "%012d", amount);
                if (result.amount == null || !expectedAmount.equals(result.amount)) {
                    result.outcomeUnknown = true;
                    result.stage = "amount_mismatch";
                    result.message = "کارت‌خوان پاسخ موفق داده اما مبلغ برگشتی با مبلغ درخواستی برابر نیست؛ فاکتور ثبت نشد.";
                } else {
                    result.ok = true;
                    result.outcomeUnknown = false;
                    result.stage = "completed";
                    result.message = "پرداخت توسط کارت‌خوان تأیید شد.";
                }
            }
        } catch (Exception e) {
            if (requestSent && !"initial_ack_rejected".equals(result.stage)) result.outcomeUnknown = true;
            result.timedOut = e instanceof java.net.SocketTimeoutException;
            result.message = safeMessage(e);
        } finally {
            if (socket != null) {
                if (requestSent) {
                    try { send(socket, base("000001").packMac()); } catch (Exception ignored) {}
                }
                try { socket.close(); } catch (Exception ignored) {}
            }
        }
        if (result.message == null || result.message.isEmpty()) result.message = result.ok ? "پرداخت توسط کارت‌خوان تأیید شد." : responseText(result.responseCode);
        return result;
    }

    private static Exception protocolError(String message, Iso iso) {
        String rc = iso.get(39);
        return new Exception(message + (rc == null ? "" : " کد پاسخ: " + rc));
    }

    private static String responseText(String rc) {
        if (rc == null) return "پاسخ معتبر از کارت‌خوان دریافت نشد.";
        switch (rc) {
            case "00": return "تراکنش موفق";
            case "07": return "مجوز انجام این نوع تراکنش برای پایانه صادر نشده است.";
            case "51": return "موجودی کارت کافی نیست.";
            case "55": return "رمز کارت نامعتبر است.";
            case "61": return "مبلغ از سقف مجاز بیشتر است.";
            case "68": case "99": return "پاسخ کارت‌خوان در زمان مقرر دریافت نشد؛ نتیجه را قبل از تلاش مجدد بررسی کنید.";
            case "97": return "ارتباط کارت‌خوان با مرکز پرداخت برقرار نیست.";
            case "98": return "تراکنش توسط کاربر لغو شد.";
            default: return "کارت‌خوان کد پاسخ " + rc + " را برگرداند.";
        }
    }

    private static Iso base(String proc) {
        String time = new SimpleDateFormat("HHmmss", Locale.US).format(new Date());
        String date = new SimpleDateFormat("MMdd", Locale.US).format(new Date());
        return new Iso().str(3, proc).str(12, time).str(13, date).str(25, "14");
    }

    private static void send(Socket socket, byte[] bytes) throws Exception {
        OutputStream out = socket.getOutputStream(); out.write(bytes); out.flush();
    }

    private static Iso receive(Socket socket, int timeout) throws Exception {
        socket.setSoTimeout(timeout);
        InputStream in = socket.getInputStream();
        int a = in.read(), b = in.read();
        if (a < 0 || b < 0) throw new EOFException("کارت‌خوان ارتباط را بست.");
        int length = (a << 8) | b;
        if (length < 7 || length > 65535) throw new Exception("طول پاسخ کارت‌خوان نامعتبر است.");
        byte[] frame = readExact(in, length);
        if (frame.length < 7) throw new Exception("قاب پاسخ کارت‌خوان ناقص است.");
        byte[] iso = Arrays.copyOfRange(frame, 5, frame.length);
        if (!verifyMac(iso)) throw new Exception("اعتبارسنجی MAC پاسخ SSP1126 ناموفق بود.");
        return Iso.unpack(iso);
    }

    private static byte[] readExact(InputStream in, int n) throws Exception {
        byte[] out = new byte[n]; int off = 0;
        while (off < n) { int got = in.read(out, off, n - off); if (got < 0) throw new EOFException("پاسخ کارت‌خوان ناقص است."); off += got; }
        return out;
    }

    private static boolean verifyMac(byte[] raw) throws Exception {
        if (raw.length < 8) return false;
        byte[] body = Arrays.copyOf(raw, raw.length - 8);
        byte[] received = Arrays.copyOfRange(raw, raw.length - 8, raw.length);
        return Arrays.equals(received, mac(body));
    }

    private static byte[] mac(byte[] body) throws Exception {
        int pad = (8 - (body.length % 8)) % 8;
        byte[] input = Arrays.copyOf(body, body.length + pad);
        Cipher cipher = Cipher.getInstance("DES/CBC/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(MAC_KEY, "DES"), new IvParameterSpec(MAC_IV));
        byte[] encrypted = cipher.doFinal(input);
        return Arrays.copyOfRange(encrypted, encrypted.length - 8, encrypted.length);
    }

    private static final class Iso {
        private final String[] values = new String[65];
        private final byte[][] binary = new byte[65][];
        Iso str(int field, String value) { values[field] = value; return this; }
        Iso num(int field, String value) { values[field] = value; return this; }
        String get(int field) { return values[field]; }

        byte[] packMac() throws Exception {
            binary[64] = new byte[8];
            byte[] raw = pack();
            byte[] m = mac(Arrays.copyOf(raw, raw.length - 8));
            System.arraycopy(m, 0, raw, raw.length - 8, 8);
            return raw;
        }

        byte[] pack() throws Exception {
            int bitmap = 8;
            byte[] bits = new byte[8];
            for (int f = 2; f <= 64; f++) if (values[f] != null || binary[f] != null) bits[(f - 1) / 8] |= (byte)(0x80 >> ((f - 1) % 8));
            java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
            writeBcd(out, "0300", 4); out.write(bits);
            for (int f = 2; f <= 64; f++) {
                if ((bits[(f - 1) / 8] & (0x80 >> ((f - 1) % 8))) == 0) continue;
                String v = values[f] == null ? "" : values[f];
                if (f == 64) { out.write(binary[64]); continue; }
                if (f == 3 || f == 4 || f == 6 || f == 11 || f == 12 || f == 13 || f == 24 || f == 25) {
                    int len = f == 4 || f == 6 ? 12 : (f == 3 ? 6 : (f == 11 || f == 12 ? 6 : (f == 13 ? 4 : (f == 24 ? 3 : 2))));
                    writeBcd(out, v, len);
                } else if (f == 41) writeAsciiFixed(out, v, 8);
                else if (f == 37) writeAsciiFixed(out, v, 12);
                else if (f == 38) writeAsciiFixed(out, v, 6);
                else if (f == 39) writeAsciiFixed(out, v, 2);
                else if (f == 49) writeAsciiFixed(out, v, 3);
                else if (f >= 46 && f <= 63) writeVarAscii(out, v);
                else throw new Exception("ISO field not supported: " + f);
            }
            return out.toByteArray();
        }

        static Iso unpack(byte[] raw) throws Exception {
            Iso msg = new Iso(); int off = 0;
            if (raw.length < 10) throw new Exception("پیام ISO کارت‌خوان کوتاه است.");
            if ((raw[0] & 255) != 0x03 || (raw[1] & 255) != 0x00) throw new Exception("شناسه پیام ISO کارت‌خوان معتبر نیست.");
            off += 2; byte[] bitmap = Arrays.copyOfRange(raw, off, off + 8); off += 8;
            for (int f = 2; f <= 64; f++) {
                if ((bitmap[(f - 1) / 8] & (0x80 >> ((f - 1) % 8))) == 0) continue;
                int len;
                if (f == 2) {
                    len = readBcd(raw, off, 2); off += 1;
                    int bytes = (len + 1) / 2;
                    if (off + bytes > raw.length) throw new Exception("فیلد کارت پاسخ ناقص است.");
                    msg.values[f] = readBcdString(raw, off, len); off += bytes; continue;
                }
                else if (f == 3) len = 6;
                else if (f == 4 || f == 6) len = 12;
                else if (f == 11 || f == 12) len = 6;
                else if (f == 13) len = 4;
                else if (f == 24) len = 3;
                else if (f == 25) len = 2;
                else if (f == 37) len = 12;
                else if (f == 38) len = 6;
                else if (f == 39) len = 2;
                else if (f == 41) len = 8;
                else if (f == 49) len = 3;
                else if (f >= 46 && f <= 63) { len = readBcd(raw, off, 3); off += 2; }
                else if (f == 52 || f == 64) len = 8;
                else if (f == 53) len = 16;
                else throw new Exception("فیلد پاسخ ISO پشتیبانی‌نشده: " + f);
                if (off + ((f == 3 || f == 4 || f == 6 || f == 11 || f == 12 || f == 13 || f == 24 || f == 25) ? (len + 1) / 2 : len) > raw.length) throw new Exception("داده پاسخ ISO ناقص است.");
                if (f == 3 || f == 4 || f == 6 || f == 11 || f == 12 || f == 13 || f == 24 || f == 25) {
                    msg.values[f] = readBcdString(raw, off, len); off += (len + 1) / 2;
                } else {
                    msg.values[f] = new String(raw, off, len, StandardCharsets.ISO_8859_1).replaceAll("[\\x00 ]+$", "");
                    off += len;
                }
            }
            return msg;
        }

        private static void writeBcd(java.io.ByteArrayOutputStream out, String value, int digits) throws Exception {
            String s = value == null ? "" : value;
            if (!s.matches("\\d*") || s.length() > digits) throw new Exception("مقدار عددی فیلد ISO نامعتبر است.");
            s = String.format(Locale.US, "%0" + digits + "d", s.isEmpty() ? 0 : Long.parseLong(s));
            if ((s.length() & 1) == 1) s = "0" + s;
            for (int i = 0; i < s.length(); i += 2) out.write(((s.charAt(i)-'0') << 4) | (s.charAt(i+1)-'0'));
        }
        private static String readBcdString(byte[] raw, int off, int digits) {
            StringBuilder s = new StringBuilder();
            int bytes = (digits + 1) / 2;
            for (int i = 0; i < bytes; i++) { int v = raw[off+i] & 255; s.append((v >> 4) & 15).append(v & 15); }
            String out = s.toString(); return digits < out.length() ? out.substring(out.length()-digits) : out;
        }
        private static int readBcd(byte[] raw, int off, int digits) {
            String s = readBcdString(raw, off, digits); try { return Integer.parseInt(s); } catch (Exception e) { return 0; }
        }
        private static void writeAsciiFixed(java.io.ByteArrayOutputStream out, String value, int len) {
            byte[] b = (value == null ? "" : value).getBytes(StandardCharsets.ISO_8859_1);
            out.write(b, 0, Math.min(b.length, len));
            for (int i = b.length; i < len; i++) out.write(0x20);
        }
        private static void writeVarAscii(java.io.ByteArrayOutputStream out, String value) throws Exception {
            byte[] b = (value == null ? "" : value).getBytes(StandardCharsets.ISO_8859_1);
            if (b.length > 999) throw new Exception("فیلد متنی ISO بیش از حد طولانی است.");
            writeBcd(out, String.format(Locale.US, "%03d", b.length), 3);
            out.write(b);
        }
    }

    private static String safeMessage(Exception e) {
        return e.getMessage() == null ? "خطای ارتباط با کارت‌خوان." : e.getMessage();
    }

    private static final class TxResult {
        boolean ok = false;
        boolean outcomeUnknown = false;
        boolean timedOut = false;
        boolean requestSent = false;
        String stage, responseProc;
        String responseCode, financialResponseCode, finalResponseCode, rrn, traceNumber, approvalCode, cardMask, terminalId, amount, transactionDate, message;
        String initialAckProc, initialAckCode, testResultProc, testResultCode, finalAckProc, finalAckCode;
        JSObject toJs() {
            JSObject o = new JSObject();
            o.put("ok", ok); o.put("responseCode", responseCode);
            o.put("financialResponseCode", financialResponseCode);
            o.put("finalResponseCode", finalResponseCode);
            o.put("requestSent", requestSent);
            o.put("rrn", rrn);
            o.put("traceNumber", traceNumber); o.put("approvalCode", approvalCode);
            o.put("cardMask", cardMask); o.put("terminalId", terminalId);
            o.put("amount", amount); o.put("transactionDate", transactionDate);
            o.put("message", message == null ? "" : message);
            o.put("stage", stage == null ? "" : stage);
            o.put("responseProc", responseProc == null ? "" : responseProc);
            o.put("initialAckProc", initialAckProc == null ? "" : initialAckProc);
            o.put("initialAckCode", initialAckCode == null ? "" : initialAckCode);
            o.put("testResultProc", testResultProc == null ? "" : testResultProc);
            o.put("testResultCode", testResultCode == null ? "" : testResultCode);
            o.put("finalAckProc", finalAckProc == null ? "" : finalAckProc);
            o.put("finalAckCode", finalAckCode == null ? "" : finalAckCode);
            o.put("timedOut", timedOut); o.put("outcomeUnknown", outcomeUnknown);
            return o;
        }
    }
}