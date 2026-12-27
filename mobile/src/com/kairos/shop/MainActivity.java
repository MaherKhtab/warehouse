package com.kairos.shop;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.IOException;
import org.json.JSONObject;

/** نافذة واحدة: شاشة الربط (assets/setup.html)، ثم تطبيق المحل نفسه بملء الشاشة. */
public final class MainActivity extends Activity {
  private static final String HOME = "http://localhost:" + Tunnel.PORT + "/";
  private static final String SETUP = "file:///android_asset/setup.html";
  private static final int CAMERA = 1;
  private static final int FILE = 2;

  private final Tunnel tunnel = new Tunnel();
  private SharedPreferences saved;
  private WebView web;
  private PermissionRequest wantsCamera;
  private ValueCallback<Uri[]> wantsFile;

  @Override
  protected void onCreate(Bundle state) {
    super.onCreate(state);
    saved = getSharedPreferences("shop", MODE_PRIVATE);
    web = new WebView(this);
    web.setBackgroundColor(getColor(R.color.night));
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setSupportMultipleWindows(false);
    CookieManager.getInstance().setAcceptCookie(true);
    // شبكة المحل بلا إنترنت: التطبيق متصل ما دام يصل إلى جهاز المحل
    web.setNetworkAvailable(true);
    web.addJavascriptInterface(new Bridge(), "KairosPhone");
    web.setWebViewClient(new Pages());
    web.setWebChromeClient(new Chrome());
    if (saved.contains("host")) connect(saved.getString("host", ""), saved.getInt("port", 0));
    else web.loadUrl(SETUP);
  }

  private void connect(String host, int port) {
    try {
      tunnel.open(host, port);
      web.loadUrl(HOME);
    } catch (IOException e) {
      web.loadUrl(SETUP + "#busy");
    }
  }

  /** ما تستدعيه الصفحات. شاشة الربط وحدها تبحث وتربط؛ وتطبيق المحل يطبع فقط. */
  private final class Bridge {
    @JavascriptInterface
    public void find() {
      new Thread(() -> {
        String found;
        try {
          found = Finder.find().toString();
        } catch (Exception e) {
          found = "[]";
        }
        String result = found;
        runOnUiThread(() -> { if (onSetup()) web.evaluateJavascript("found(" + result + ")", null); });
      }).start();
    }

    /** يربط بعنوان بعد التأكد أن تطبيق كايروس يجيب منه. */
    @JavascriptInterface
    public void use(String host, int port) {
      new Thread(() -> {
        JSONObject shop = host.matches("[0-9.]{7,15}") && port > 1024 && port < 65536 ? Finder.probe(host, port, 4000) : null;
        runOnUiThread(() -> {
          if (!onSetup()) return;
          if (shop == null) {
            web.evaluateJavascript("refused()", null);
            return;
          }
          saved.edit().putString("host", host).putInt("port", port).apply();
          connect(host, port);
        });
      }).start();
    }

    @JavascriptInterface
    public String last() {
      return saved.getInt("port", 0) + "";
    }

    @JavascriptInterface
    public void print() {
      runOnUiThread(() -> ((PrintManager) getSystemService(PRINT_SERVICE)).print("كايروس", web.createPrintDocumentAdapter("كايروس"), new PrintAttributes.Builder().build()));
    }
  }

  private boolean onSetup() {
    return web.getUrl() != null && web.getUrl().startsWith(SETUP);
  }

  private final class Pages extends WebViewClient {
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      Uri url = request.getUrl();
      if (url.toString().startsWith(HOME)) return false;
      if (!request.isForMainFrame()) return false;
      // واتساب والاتصال والبريد والروابط الخارجية في تطبيقاتها
      String scheme = url.getScheme();
      if ("https".equals(scheme) || "tel".equals(scheme) || "mailto".equals(scheme) || "whatsapp".equals(scheme)) {
        try {
          startActivity(new Intent(Intent.ACTION_VIEW, url));
        } catch (ActivityNotFoundException ignored) {
          // لا تطبيق يفتحه على هذا الهاتف
        }
      }
      return true;
    }

    @Override
    public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
      // جهاز المحل مغلق أو تغيّر عنوانه: شاشة الربط تبحث عنه وحدها
      if (request.isForMainFrame() && request.getUrl().toString().startsWith(HOME)) view.loadUrl(SETUP + "#lost");
    }

    @Override
    public void onPageFinished(WebView view, String url) {
      if (url.startsWith(HOME)) view.evaluateJavascript("window.print=function(){KairosPhone.print()}", null);
    }
  }

  private final class Chrome extends WebChromeClient {
    @Override
    public void onPermissionRequest(PermissionRequest request) {
      boolean camera = false;
      for (String r : request.getResources()) camera |= PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(r);
      if (!camera || !request.getOrigin().toString().startsWith("http://localhost:" + Tunnel.PORT)) {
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
      try {
        startActivityForResult(params.createIntent(), FILE);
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

  @Override
  public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    if (code == CAMERA) answerCamera(results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED);
  }

  @Override
  protected void onActivityResult(int code, int result, Intent data) {
    if (code != FILE || wantsFile == null) return;
    wantsFile.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
    wantsFile = null;
  }

  @Override
  @SuppressWarnings("deprecation")
  public void onBackPressed() {
    if (!onSetup() && web.canGoBack()) {
      web.goBack();
      return;
    }
    if (onSetup()) {
      finish();
      return;
    }
    new AlertDialog.Builder(this)
        .setItems(new CharSequence[] {"ابقَ في التطبيق", "اربطه بجهاز آخر", "خروج"}, (d, which) -> {
          if (which == 1) web.loadUrl(SETUP);
          else if (which == 2) finish();
        })
        .show();
  }

  @Override
  protected void onPause() {
    CookieManager.getInstance().flush(); // يبقى مسجلاً الدخول ولو أغلق النظام التطبيق
    super.onPause();
  }

  @Override
  protected void onDestroy() {
    tunnel.close();
    web.destroy();
    super.onDestroy();
  }
}
