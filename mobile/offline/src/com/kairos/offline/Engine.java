package com.kairos.offline;

import android.annotation.SuppressLint;
import android.content.Context;
import android.os.Build;
import android.provider.Settings;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayDeque;
import java.util.Map;
import java.util.TimeZone;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

/** محرك Node وفيه خادم التطبيق وقاعدته. واحد لكل عملية، ويبقى يعمل ولو أُعيد إنشاء النافذة. */
final class Engine {
  interface Listener {
    void changed();
  }

  private static final int RESTART = 75;
  private static final long NEEDED = 450L * 1024 * 1024;
  private static Engine instance;

  private final Context app;
  private final ArrayDeque<String> log = new ArrayDeque<>();
  private Listener listener;
  private boolean running;
  private volatile String state = "start";
  private volatile int percent;
  private volatile String message = "";
  private volatile String origin;

  private Engine(Context context) {
    app = context.getApplicationContext();
  }

  static synchronized Engine get(Context context) {
    if (instance == null) instance = new Engine(context);
    return instance;
  }

  void listen(Listener l) {
    listener = l;
  }

  String origin() {
    return origin;
  }

  String status() {
    try {
      return new JSONObject().put("state", state).put("percent", percent).put("message", message).toString();
    } catch (org.json.JSONException e) {
      return "{}";
    }
  }

  String log() {
    synchronized (log) {
      return String.join("\n", log);
    }
  }

  private void note(String line) {
    synchronized (log) {
      log.add(line);
      while (log.size() > 200) log.remove();
    }
  }

  private void set(String to, String text) {
    state = to;
    message = text;
    Listener l = listener;
    if (l != null) l.changed();
  }

  /** يبدأ إن لم يكن يعمل. */
  synchronized void start() {
    if (running) return;
    running = true;
    set("start", "");
    new Thread(this::run, "engine").start();
  }

  private void run() {
    try {
      JSONObject config = new JSONObject(asset("engine.json"));
      if (!config.getString("signer").equals(signer())) throw new Foreign();
      File site = unpack(config.getString("site"));
      // استعادة نسخة احتياطية تعيد التشغيل على البيانات الجديدة
      while (serve(config, site) == RESTART) note("restart");
      if (!"failed".equals(state)) set("failed", "توقف التطبيق فجأة. بياناتك محفوظة؛ حاول مجدداً.");
    } catch (Exception e) {
      note(String.valueOf(e));
      set("failed", e instanceof Full || e instanceof Foreign ? e.getMessage() : "بياناتك محفوظة. حاول مجدداً، وإن تكرر أرسل التقرير.");
    } finally {
      origin = null;
      synchronized (this) {
        running = false;
      }
    }
  }

  private static final class Full extends IOException {
    Full() {
      super("مساحة الهاتف لا تكفي. أفرغ نصف غيغابايت ثم حاول مجدداً.");
    }
  }

  /** نسخة عدّلها أحد ووقّعها بمفتاحه: قد تسرق بيانات صاحب المحل أو تتجاوز التفعيل. */
  private static final class Foreign extends IOException {
    Foreign() {
      super("هذه نسخة معدّلة من التطبيق وليست من كايروس. احذفها واطلب النسخة الأصلية من كايروس. بياناتك تبقى إن حفظت نسخة احتياطية.");
    }
  }

  /** بصمة شهادة من وقّع هذه النسخة. */
  @SuppressLint("PackageManagerGetSignatures")
  @SuppressWarnings("deprecation")
  private String signer() throws Exception {
    android.content.pm.PackageManager pm = app.getPackageManager();
    android.content.pm.Signature[] s = Build.VERSION.SDK_INT >= 28
        ? pm.getPackageInfo(app.getPackageName(), android.content.pm.PackageManager.GET_SIGNING_CERTIFICATES).signingInfo.getApkContentsSigners()
        : pm.getPackageInfo(app.getPackageName(), android.content.pm.PackageManager.GET_SIGNATURES).signatures;
    return s != null && s.length == 1 ? sha256(s[0].toByteArray()) : "";
  }

  private static String sha256(byte[] bytes) throws Exception {
    StringBuilder hex = new StringBuilder();
    for (byte b : MessageDigest.getInstance("SHA-256").digest(bytes)) hex.append(String.format(java.util.Locale.ROOT, "%02x", b));
    return hex.toString();
  }

  /** هوية عتاد الهاتف (وحدة حماية المحتوى): تبقى بعد إعادة ضبط المصنع وفي «المساحة الثانية». فارغة حيث لا توجد. */
  private String hardware() {
    android.media.MediaDrm drm = null;
    try {
      drm = new android.media.MediaDrm(new java.util.UUID(0xEDEF8BA979D64ACEL, 0xA3C827DCD51D21EDL));
      byte[] id = drm.getPropertyByteArray(android.media.MediaDrm.PROPERTY_DEVICE_UNIQUE_ID);
      if (id == null || id.length < 8) return "";
      byte[] salt = "kairos-hardware:".getBytes(StandardCharsets.UTF_8);
      byte[] all = java.util.Arrays.copyOf(salt, salt.length + id.length);
      System.arraycopy(id, 0, all, salt.length, id.length);
      return sha256(all);
    } catch (Exception | LinkageError e) {
      note("no hardware id");
      return "";
    } finally {
      if (drm != null) {
        if (Build.VERSION.SDK_INT >= 28) drm.close();
        else release(drm);
      }
    }
  }

  @SuppressWarnings("deprecation")
  private static void release(android.media.MediaDrm drm) {
    drm.release();
  }

  private String asset(String name) throws IOException {
    try (InputStream in = app.getAssets().open(name)) {
      StringBuilder text = new StringBuilder();
      InputStreamReader reader = new InputStreamReader(in, StandardCharsets.UTF_8);
      char[] part = new char[4096];
      for (int n; (n = reader.read(part)) > 0; ) text.append(part, 0, n);
      return text.toString();
    }
  }

  /** يفك ملفات التطبيق مرة لكل إصدار في مجلد مؤقت، ولا يعتمدها إلا كاملة. بيانات الزبون في مجلد آخر لا يُمس. */
  private File unpack(String version) throws IOException {
    File home = new File(app.getFilesDir(), "program");
    File done = new File(home, version);
    if (done.isDirectory()) return done;
    set("unpack", "");
    delete(home);
    File part = new File(home, version + ".part");
    if (!part.mkdirs()) throw new IOException("mkdir " + part);
    if (part.getUsableSpace() < NEEDED) throw new Full();
    byte[] buffer = new byte[65536];
    String root = part.getCanonicalPath() + File.separator;
    try (InputStream raw = app.getAssets().open("site.zip"); ZipInputStream zip = new ZipInputStream(new java.io.BufferedInputStream(raw, 65536))) {
      long total = Math.max(1, raw.available());
      int last = -1;
      for (ZipEntry e; (e = zip.getNextEntry()) != null; ) {
        File to = new File(part, e.getName());
        if (!to.getCanonicalPath().startsWith(root)) throw new IOException("bad entry");
        if (e.isDirectory()) continue;
        File dir = to.getParentFile();
        if (dir != null && !dir.isDirectory() && !dir.mkdirs()) throw new IOException("mkdir " + dir);
        try (FileOutputStream out = new FileOutputStream(to)) {
          for (int n; (n = zip.read(buffer)) > 0; ) out.write(buffer, 0, n);
        }
        int now = (int) (100 - 100L * raw.available() / total);
        if (now != last) {
          last = now;
          percent = now;
          set("unpack", "");
        }
      }
    }
    if (!part.renameTo(done)) throw new IOException("rename " + part);
    set("start", "");
    return done;
  }

  private static void delete(File f) {
    File[] inside = f.listFiles();
    if (inside != null) for (File x : inside) delete(x);
    f.delete();
  }

  /** بصمة الهاتف: معرّف يعطيه أندرويد لهذا التطبيق وحده، لا تغيّره إعادة التثبيت. يُرسل مجزّأً لا كما هو. */
  @SuppressLint("HardwareIds")
  private String device() throws Exception {
    String id = Settings.Secure.getString(app.getContentResolver(), Settings.Secure.ANDROID_ID);
    if (id == null || id.length() < 8) throw new IOException("no device id");
    return sha256(("kairos-android:" + id).getBytes(StandardCharsets.UTF_8));
  }

  private int serve(JSONObject config, File site) throws Exception {
    String libs = app.getApplicationInfo().nativeLibraryDir;
    File root = app.getFilesDir();
    File openssl = new File(site, "openssl.cnf");
    ProcessBuilder b = new ProcessBuilder(libs + "/libnode.so", "--max-old-space-size=384", "--disable-sigusr1", new File(site, "phone.cjs").getPath());
    b.directory(new File(site, "site"));
    b.redirectErrorStream(true);
    Map<String, String> env = b.environment();
    env.put("LD_LIBRARY_PATH", libs);
    env.put("HOME", root.getPath());
    env.put("TMPDIR", app.getCacheDir().getPath());
    env.put("TZ", TimeZone.getDefault().getID());
    // المحرك مبني لمسارات تطبيق آخر: إعدادات التشفير والشهادات من ملفاتنا
    env.put("OPENSSL_CONF", openssl.getPath());
    env.put("SSL_CERT_FILE", new File(site, "cert.pem").getPath());
    env.put("NODE_COMPILE_CACHE", new File(app.getCacheDir(), "node").getPath());
    env.put("KAIROS_ROOT", root.getPath());
    env.put("KAIROS_SITE", new File(site, "site").getPath());
    env.put("KAIROS_PORT", String.valueOf(config.getInt("port")));
    env.remove("NODE_OPTIONS");
    env.put("DESKTOP_DEVICE_ID", device());
    env.put("DESKTOP_HARDWARE_ID", hardware());
    env.put("DESKTOP_DEVICE_NAME", Build.MANUFACTURER + " " + Build.MODEL);
    env.put("DESKTOP_SERVER", config.getString("server"));
    env.put("DESKTOP_PUBLIC_KEY", config.getString("publicKey"));
    note("android " + Build.VERSION.SDK_INT + ", " + Build.MANUFACTURER + " " + Build.MODEL + ", site " + site.getName());
    origin = null;
    set("start", "");
    Process p = b.start();
    // stdin يبقى مفتوحاً: إغلاقه مع التطبيق يعني للمحرك أن يغلق القاعدة ويخرج
    try (OutputStream in = p.getOutputStream(); BufferedReader out = new BufferedReader(new InputStreamReader(p.getInputStream(), StandardCharsets.UTF_8))) {
      for (String line; (line = out.readLine()) != null; ) {
        if (line.startsWith("KAIROS_READY ")) {
          origin = line.substring(13).trim();
          set("ready", "");
        } else if (line.startsWith("KAIROS_ERROR ")) set("failed", line.substring(13).trim() + ". بياناتك محفوظة.");
        note(line);
      }
    }
    int code = p.waitFor();
    note("exit " + code);
    origin = null;
    return code;
  }
}
