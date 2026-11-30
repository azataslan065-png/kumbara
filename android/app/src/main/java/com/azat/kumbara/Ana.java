package com.azat.kumbara;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/* Kumbara kabuğu. İki ayrı APK, tek kod tabanı (bkz. app/build.gradle productFlavors):
     kasa → Kumbara      → kumbara.html      (bakiye görünümü)
     bank → Kumbara Bank → kumbara-bank.html (işlem ekleme / yönetim)
   Hangi sayfanın açılacağını BuildConfig.SAYFA söyler. Sayfa APK'ya gömülüdür: site yayında olmasa da
   uygulama kendi kopyasından açılır (bkz. ver()); Firebase verisi için internet gerekir. */
public class Ana extends Activity {
    private static final String EV = "azataslan065-png.github.io", YOL = "/kumbara/";
    private static final String ADRES = "https://" + EV + YOL + BuildConfig.SAYFA;
    private static final String ZEMIN = "#0F3B3A";
    private WebView w;

    @Override protected void onCreate(Bundle b) {
        super.onCreate(b);
        if (Build.VERSION.SDK_INT >= 28) getWindow().getAttributes().layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        w = new WebView(this);
        w.setBackgroundColor(Color.parseColor(ZEMIN));
        setContentView(w);
        WebSettings s = w.getSettings();
        Yakinlastirma.kur(w);   // iki parmakla yakınlaştırma kapalı (bkz. Yakinlastirma)
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);   // kur önbelleği localStorage'da
        s.setAllowFileAccess(false);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setDisplayZoomControls(false);
        s.setUserAgentString(s.getUserAgentString() + " KumbaraApp/" + BuildConfig.VERSION_CODE);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        w.setHorizontalScrollBarEnabled(false);
        Indirme.kur(w, this);   // Bank'taki JSON/CSV yedeği (bkz. Indirme)
        if (Build.VERSION.SDK_INT >= 26) w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        w.setWebViewClient(new WebViewClient() {
            @Override public void onPageCommitVisible(WebView v, String u) { super.onPageCommitVisible(v, u); Yakinlastirma.engelle(v); }
            @Override public void onPageFinished(WebView v, String u) { super.onPageFinished(v, u); Yakinlastirma.engelle(v); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (!r.isForMainFrame()) return false;
                Uri u = r.getUrl(); String p = u.getPath();
                if (EV.equals(u.getHost()) && p != null && p.startsWith(YOL)) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return ver(r); }
        });
        w.loadUrl(acilis(getIntent()));
        Magaza.denetle(this);   // güncelleme varsa Uygulama Merkezi'ne yönlendirir (bkz. Magaza)
    }

    /* Bank'tan gelen bağlantı: kumbarabagla://bagla?kod=XXXX → sayfa #bagla=XXXX ile açılır ve o kumbaraya bağlanır (bkz. kasa.js). */
    private String acilis(Intent i) {
        try {
            Uri d = i == null ? null : i.getData();
            if (d != null && "kumbarabagla".equals(d.getScheme())) {
                String kod = d.getQueryParameter("kod");
                if (kod != null && kod.matches("[0-9A-Za-z-]{12,14}")) return ADRES + "#bagla=" + kod;
            }
        } catch (Exception ignored) { }
        return ADRES;
    }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); String a = acilis(i); if (!a.equals(ADRES)) w.loadUrl(a); }

    /* Sayfanın kendisi ve görselleri APK içinden verilir; Firebase ve kur servisi ağdan gelir. */
    private WebResourceResponse ver(WebResourceRequest r) {
        try {
            Uri u = r.getUrl();
            if (!"GET".equalsIgnoreCase(r.getMethod()) || !EV.equals(u.getHost())) return null;
            String p = u.getPath();
            if (p == null || !p.startsWith(YOL)) return null;
            String ad = p.substring(YOL.length());
            if (ad.isEmpty()) ad = BuildConfig.SAYFA;
            if (ad.contains("..") || ad.startsWith("/")) return null;
            String tur = ad.endsWith(".html") ? "text/html"
                       : ad.endsWith(".js") ? "text/javascript"
                       : ad.endsWith(".png") ? "image/png"
                       : ad.endsWith(".json") ? "application/json" : null;
            if (tur == null) return null;
            InputStream in = getAssets().open(ad);
            Map<String, String> hd = new HashMap<>();
            hd.put("Cache-Control", "no-store");
            return new WebResourceResponse(tur, tur.startsWith("image/") ? null : "utf-8", 200, "OK", hd, in);
        } catch (Exception e) { return null; }
    }

    /* Yazı girilen bir uygulama (tutar, not): tam ekran yok, klavye açılınca sayfa düzgün küçülsün. */
    @Override public void onBackPressed() {
        if (w.canGoBack()) w.goBack(); else finish();
    }

    @Override protected void onPause() { super.onPause(); w.onPause(); }
    @Override protected void onResume() { super.onResume(); w.onResume(); Magaza.denetle(this); }
    @Override protected void onDestroy() { if (w != null) w.destroy(); super.onDestroy(); }
}
