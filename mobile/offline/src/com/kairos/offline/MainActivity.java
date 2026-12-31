package com.kairos.offline;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.util.Base64;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** نافذة التطبيق: شاشة البدء (assets/loading.html)، ثم التطبيق نفسه من الخادم الذي يعمل داخل الهاتف. */
public final class MainActivity extends Activity {
  private static final String LOADING = "file:///android_asset/loading.html";
  /** أقدم محرك عرض يرسم الواجهة كما هي. */
  private static final int CHROME = 111;
  private static final int CAMERA = 1;
  private static final int FILE = 2;
  private static final int SAVE = 3;

  private Engine engine;
  private WebView web;
  private String shown;
  private PermissionRequest wantsCamera;
  private ValueCallback<Uri[]> wantsFile;
  private String wantsSave;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    web = new WebView(this);
    web.setBackgroundColor(0xFF08132D);
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setSupportMultipleWindows(false);
    CookieManager.getInstance().setAcceptCookie(true);
    // الخادم على الهاتف نفسه: التطبيق «متصل» دائماً ولو انقطع الإنترنت
    web.setNetworkAvailable(true);
    web.addJavascriptInterface(new Bridge(), "KairosPhone");
    web.setWebViewClient(new Pages());
    web.setWebChromeClient(new Chrome());
    web.setDownloadListener((url, agent, disposition, type, size) -> save(url, disposition, type));
    engine = Engine.get(this);
    engine.listen(() -> runOnUiThread(this::refresh));
    web.loadUrl(LOADING);
    if (old()) Toast.makeText(this, "حدّث «Android System WebView» من متجر Play لتظهر الشاشات كما يجب", Toast.LENGTH_LONG).show();
    engine.start();
    refresh();
  }

  private boolean old() {
    java.util.regex.Matcher m = java.util.regex.Pattern.compile("Chrome/(\\d+)").matcher(web.getSettings().getUserAgentString());
    return m.find() && Integer.parseInt(m.group(1)) < CHROME;
  }

  /** يعرض التطبيق حين يجهز الخادم، وشاشة البدء حين يتوقف. */
  private void refresh() {
    if (isDestroyed()) return;
    String origin = engine.origin();
    if (origin != null) {
      if (origin.equals(shown)) return;
      shown = origin;
      web.loadUrl(origin + "/");
      return;
    }
    if (shown != null) {
      shown = null;
      web.loadUrl(LOADING);
      return;
    }
    if (loading()) web.evaluateJavascript("window.show&&show(" + engine.status() + ")", null);
  }

  private boolean loading() {
    return LOADING.equals(web.getUrl());
  }

  private boolean own(Uri url) {
    return shown != null && (url.toString().equals(shown) || url.toString().startsWith(shown + "/"));
  }

  private void openOutside(Uri url) {
    String scheme = url.getScheme();
    if (!"https".equals(scheme) && !"tel".equals(scheme) && !"mailto".equals(scheme) && !"whatsapp".equals(scheme)) return;
    try {
      startActivity(new Intent(Intent.ACTION_VIEW, url));
    } catch (ActivityNotFoundException e) {
      Toast.makeText(this, "لا يوجد تطبيق يفتح هذا الرابط", Toast.LENGTH_SHORT).show();
    }
  }

  /** ما تستدعيه الصفحات. */
  private final class Bridge {
    @JavascriptInterface
    public void ask() {
      runOnUiThread(MainActivity.this::refresh);
    }

    @JavascriptInterface
    public void retry() {
      engine.start();
    }

    /** يفتح قائمة المشاركة بسجل التشغيل: صاحب الهاتف يراه ويختار لمن يرسله. */
    @JavascriptInterface
    public void report() {
      runOnUiThread(() -> {
        if (!loading()) return;
        String log = engine.log();
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "تقرير كايروس\n" + log.substring(Math.max(0, log.length() - 12000)));
        startActivity(Intent.createChooser(send, "أرسل التقرير"));
      });
    }

    @JavascriptInterface
    public void print() {
      runOnUiThread(() -> ((PrintManager) getSystemService(PRINT_SERVICE)).print(getString(R.string.app_name), web.createPrintDocumentAdapter(getString(R.string.app_name)), new PrintAttributes.Builder().build()));
    }
  }

  private final class Pages extends WebViewClient {
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      if (own(request.getUrl()) || !request.isForMainFrame()) return false;
      openOutside(request.getUrl());
      return true;
    }

    @Override
    public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
      // التعرف على الكلام غير متاح داخل التطبيق: يُخفى بدل أن يفشل بعد الضغط
      view.evaluateJavascript("delete window.webkitSpeechRecognition;delete window.SpeechRecognition;window.print=function(){KairosPhone.print()}", null);
    }

    @Override
    public void onPageFinished(WebView view, String url) {
      if (own(Uri.parse(url))) view.evaluateJavascript("window.print=function(){KairosPhone.print()}", null);
      else refresh();
    }
  }

  private final class Chrome extends WebChromeClient {
    @Override
    public void onPermissionRequest(PermissionRequest request) {
      boolean camera = false;
      for (String r : request.getResources()) camera |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r);
      if (!camera || !own(request.getOrigin())) {
        request.deny();
        return;
      }
      wantsCamera = request;
      if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) answerCamera(true);
      else requestPermissions(new String[] {Manifest.permission.CAMERA}, CAMERA);
    }

    @Override
    public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> done, FileChooserParams params) {
      if (wantsFile != null) wantsFile.onReceiveValue(null);
      wantsFile = done;
      // أندرويد لا يعرف امتداد ‎.kairos: يُعرض كل ملف، والخادم يرفض ما ليس نسخة
      Intent pick = params.createIntent();
      for (String t : params.getAcceptTypes()) if (t.startsWith(".")) pick = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
      try {
        startActivityForResult(pick, FILE);
        return true;
      } catch (ActivityNotFoundException e) {
        wantsFile = null;
        return false;
      }
    }
  }

  private void answerCamera(boolean yes) {
    if (wantsCamera == null) return;
    if (yes) wantsCamera.grant(new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
    else wantsCamera.deny();
    wantsCamera = null;
  }

  /** حفظ ملف (نسخة احتياطية أو جدول): يختار صاحب الهاتف مكانه، ولو على Google Drive. */
  private void save(String url, String disposition, String type) {
    if (!url.startsWith("data:") && !own(Uri.parse(url))) {
      openOutside(Uri.parse(url));
      return;
    }
    wantsSave = url;
    String name = url.startsWith("data:") ? "Kairos.csv" : URLUtil.guessFileName(url, disposition, null);
    int at = disposition == null ? -1 : disposition.indexOf("filename=\"");
    if (at >= 0) name = disposition.substring(at + 10, disposition.indexOf('"', at + 10));
    Intent create = new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(url.startsWith("data:") ? "text/csv" : "application/octet-stream").putExtra(Intent.EXTRA_TITLE, name);
    try {
      startActivityForResult(create, SAVE);
    } catch (ActivityNotFoundException e) {
      wantsSave = null;
      Toast.makeText(this, "لا يمكن حفظ الملفات على هذا الهاتف", Toast.LENGTH_LONG).show();
    }
  }

  private void write(String url, Uri to) {
    String cookies = url.startsWith("data:") ? null : CookieManager.getInstance().getCookie(url);
    new Thread(() -> {
      boolean ok = false;
      try (InputStream in = read(url, cookies); OutputStream out = getContentResolver().openOutputStream(to, "w")) {
        byte[] buffer = new byte[65536];
        long all = 0;
        for (int n; (n = in.read(buffer)) > 0; all += n) out.write(buffer, 0, n);
        ok = all > 0;
      } catch (Exception ignored) {
        // تُعرض النتيجة أدناه
      }
      // ملف ناقص يبدو نسخة سليمة: يُحذف
      if (!ok) {
        try {
          android.provider.DocumentsContract.deleteDocument(getContentResolver(), to);
        } catch (Exception ignored) {
          // المكان لا يسمح بالحذف
        }
      }
      String said = ok ? "حُفظ الملف" : "لم يُحفظ الملف. حاول مجدداً";
      runOnUiThread(() -> Toast.makeText(this, said, Toast.LENGTH_LONG).show());
    }).start();
  }

  private static InputStream read(String url, String cookies) throws IOException {
    if (url.startsWith("data:")) {
      int comma = url.indexOf(',');
      String body = url.substring(comma + 1);
      byte[] bytes = url.substring(0, comma).endsWith(";base64") ? Base64.decode(Uri.decode(body), Base64.DEFAULT) : Uri.decode(body).getBytes(StandardCharsets.UTF_8);
      return new ByteArrayInputStream(bytes);
    }
    HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
    if (cookies != null) c.setRequestProperty("Cookie", cookies);
    c.setInstanceFollowRedirects(false);
    if (c.getResponseCode() != 200) throw new IOException("status " + c.getResponseCode());
    return c.getInputStream();
  }

  @Override
  public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    if (code == CAMERA) answerCamera(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
  }

  @Override
  protected void onActivityResult(int code, int result, Intent data) {
    if (code == FILE && wantsFile != null) {
      wantsFile.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
      wantsFile = null;
    } else if (code == SAVE && wantsSave != null) {
      if (result == RESULT_OK && data != null && data.getData() != null) write(wantsSave, data.getData());
      wantsSave = null;
    }
  }

  @Override
  @SuppressWarnings("deprecation")
  public void onBackPressed() {
    // يبقى الخادم جاهزاً: العودة إلى التطبيق فورية
    if (shown != null && web.canGoBack() && !LOADING.equals(previous())) web.goBack();
    else moveTaskToBack(true);
  }

  private String previous() {
    android.webkit.WebBackForwardList list = web.copyBackForwardList();
    return list.getCurrentIndex() < 1 ? LOADING : list.getItemAtIndex(list.getCurrentIndex() - 1).getUrl();
  }

  @Override
  protected void onPause() {
    CookieManager.getInstance().flush(); // يبقى مسجلاً الدخول ولو أغلق النظام التطبيق
    super.onPause();
  }

  @Override
  protected void onDestroy() {
    engine.listen(null);
    web.destroy();
    super.onDestroy();
  }
}
