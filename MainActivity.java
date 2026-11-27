package com.ghaith.world;

import android.app.Activity;
import android.content.ClipData;
import android.content.DialogInterface;
import android.content.Intent;
import android.hardware.biometrics.BiometricPrompt;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.view.View;
import android.view.WindowManager;
import android.webkit.*;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.util.HashMap;

public class MainActivity extends Activity {
  static final String BASE = "https://kefalimdj.github.io/ghaith/";
  private WebView web;
  private ValueCallback<Uri[]> pick;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    web = new WebView(this);
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    web.setWebViewClient(new WebViewClient() {
      /* ملفات التطبيق تقرأ من داخل APK */
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        String url = r.getUrl().toString();
        if (!url.startsWith(BASE)) return null;
        String name = r.getUrl().getPath().substring("/ghaith/".length());
        if (name.length() == 0) name = "index.html";
        String type = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "application/javascript"
            : name.endsWith(".css") ? "text/css" : name.endsWith(".png") ? "image/png" : "application/json";
        try {
          return new WebResourceResponse(type, "UTF-8", getAssets().open(name));
        } catch (java.io.IOException e) {
          return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
              new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
        }
      }
      /* منع مغادرة التطبيق إلى أي صفحة أخرى */
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        String url = r.getUrl().toString();
        /* زر الخروج في لوحة الوالدين (بعد إدخال الرمز) */
        if (r.isForMainFrame() && url.equals(BASE + "exit-app")) {
          leave();
          return true;
        }
        /* زر 🚪 في واجهة الطفل: لا يخرج إلا ببصمة مسجلة في الهاتف */
        if (r.isForMainFrame() && url.equals(BASE + "bio-exit")) {
          fingerprint();
          return true;
        }
        return r.isForMainFrame() && !url.startsWith(BASE);
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (pick != null) pick.onReceiveValue(null);
        pick = cb;
        Intent i = new Intent(Intent.ACTION_GET_CONTENT);
        i.addCategory(Intent.CATEGORY_OPENABLE);
        String[] accept = p.getAcceptTypes();
        boolean video = accept.length > 0 && accept[0].startsWith("video");
        i.setType(video ? "video/*" : "*/*");
        if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
        try { startActivityForResult(i, 1); }
        catch (Exception e) { pick = null; return false; }
        return true;
      }
    });
    web.loadUrl(BASE);
    /* تثبيت الشاشة: يطلب أندرويد تأكيد الوالد */
    web.postDelayed(new Runnable() {
      @Override public void run() {
        try { startLockTask(); } catch (Exception e) { }
      }
    }, 1500);
  }

  private void leave() {
    try { stopLockTask(); } catch (Exception e) { }
    finishAndRemoveTask();
  }

  private void say(CharSequence text) {
    Toast.makeText(this, text, Toast.LENGTH_LONG).show();
  }

  private void fingerprint() {
    if (Build.VERSION.SDK_INT < 28) {
      say("البصمة غير متاحة. استعمل الرمز ثم زر الخروج.");
      return;
    }
    try {
      new BiometricPrompt.Builder(this)
          .setTitle("خروج الوالدين")
          .setDescription("ضع إصبعك على مستشعر البصمة")
          .setNegativeButton("إلغاء", getMainExecutor(), new DialogInterface.OnClickListener() {
            @Override public void onClick(DialogInterface dialog, int which) { }
          })
          .build()
          .authenticate(new CancellationSignal(), getMainExecutor(), new BiometricPrompt.AuthenticationCallback() {
            @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult result) {
              leave();
            }
            @Override public void onAuthenticationError(int code, CharSequence message) {
              say(message + "\nيمكنك استعمال الرمز ثم زر الخروج.");
            }
          });
    } catch (Exception e) {
      say("تعذر تشغيل البصمة. استعمل الرمز ثم زر الخروج.");
    }
  }

  @Override protected void onActivityResult(int request, int result, Intent data) {
    if (request != 1 || pick == null) return;
    Uri[] out = null;
    if (result == RESULT_OK && data != null) {
      ClipData clip = data.getClipData();
      if (clip != null) {
        out = new Uri[clip.getItemCount()];
        for (int i = 0; i < out.length; i++) out[i] = clip.getItemAt(i).getUri();
      } else if (data.getData() != null) out = new Uri[] { data.getData() };
    }
    pick.onReceiveValue(out);
    pick = null;
  }

  @Override public void onWindowFocusChanged(boolean focus) {
    super.onWindowFocusChanged(focus);
    if (focus) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        | View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION);
  }

  @Override public void onBackPressed() {
    web.evaluateJavascript("dispatchEvent(new PopStateEvent('popstate'))", null);
  }

  @Override protected void onPause() { super.onPause(); web.onPause(); }
  @Override protected void onResume() { super.onResume(); web.onResume(); }
}
