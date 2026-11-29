package com.azat.kumbara;

import android.app.Activity;
import android.content.ContentValues;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import java.io.OutputStream;

/* YEDEK İNDİRME (Kumbara Bank'taki "JSON indir" / "CSV indir").
   Sayfa dosyayı Blob + <a download> ile veriyor; WebView blob: adresini kendi başına indiremez.
   Burada: indirme isteği yakalanır → sayfada blob base64'e çevrilir → Android dosyayı İndirilenler'e yazar. */
final class Indirme {
    private final Activity a;

    Indirme(Activity a) { this.a = a; }

    /* DownloadListener'dan gelen blob: adresini sayfada okuyup geri gönderen betik. */
    static String betik(String url, String ad, String tur) {
        return "(function(){try{fetch(" + q(url) + ").then(function(r){return r.blob()}).then(function(b){"
             + "var fr=new FileReader();fr.onload=function(){KumbaraIndir.kaydet(" + q(ad) + "," + q(tur) + ",fr.result)};"
             + "fr.onerror=function(){KumbaraIndir.hata()};fr.readAsDataURL(b)})"
             + ".catch(function(){KumbaraIndir.hata()})}catch(e){KumbaraIndir.hata()}})()";
    }

    private static String q(String s) {
        return "\"" + (s == null ? "" : s.replace("\\", "\\\\").replace("\"", "\\\"")) + "\"";
    }

    @JavascriptInterface
    public void kaydet(String ad, String tur, String dataUrl) {
        try {
            int v = dataUrl.indexOf(",");
            byte[] veri = Base64.decode(dataUrl.substring(v + 1), Base64.DEFAULT);
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues cv = new ContentValues();
                cv.put(MediaStore.Downloads.DISPLAY_NAME, ad);
                cv.put(MediaStore.Downloads.MIME_TYPE, tur == null || tur.isEmpty() ? "application/octet-stream" : tur);
                cv.put(MediaStore.Downloads.IS_PENDING, 1);
                Uri u = a.getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
                if (u == null) { bildir("Dosya kaydedilemedi."); return; }
                try (OutputStream o = a.getContentResolver().openOutputStream(u)) { o.write(veri); }
                cv.clear(); cv.put(MediaStore.Downloads.IS_PENDING, 0);
                a.getContentResolver().update(u, cv, null, null);
                bildir(ad + " İndirilenler'e kaydedildi");
            } else {
                java.io.File d = new java.io.File(
                    Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS), ad);
                try (java.io.FileOutputStream o = new java.io.FileOutputStream(d)) { o.write(veri); }
                bildir(ad + " İndirilenler'e kaydedildi");
            }
        } catch (Exception e) {
            bildir("Dosya kaydedilemedi.");
        }
    }

    @JavascriptInterface
    public void hata() { bildir("Dosya kaydedilemedi."); }

    private void bildir(final String m) {
        a.runOnUiThread(() -> Toast.makeText(a, m, Toast.LENGTH_LONG).show());
    }

    /* Ad verilmediyse adresten türet. */
    static String ad(String url, String onerilen) {
        if (onerilen != null && !onerilen.isEmpty()) return onerilen;
        String s = url == null ? "" : url;
        int i = s.lastIndexOf('/');
        s = i >= 0 ? s.substring(i + 1) : s;
        return s.isEmpty() ? ("kumbara-" + System.currentTimeMillis()) : s;
    }

    static void kur(WebView w, Activity a) {
        final Indirme in = new Indirme(a);
        w.addJavascriptInterface(in, "KumbaraIndir");
        w.setDownloadListener((url, ua, disp, tur, uzunluk) -> {
            String ad = ad(url, dosyaAdi(disp));
            if (url != null && url.startsWith("blob:")) {
                w.evaluateJavascript(betik(url, ad, tur), null);
            } else {
                try { a.startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, Uri.parse(url))); }
                catch (Exception e) { in.hata(); }
            }
        });
    }

    /* Content-Disposition: attachment; filename="x.csv" */
    private static String dosyaAdi(String disp) {
        if (disp == null) return null;
        java.util.regex.Matcher m = java.util.regex.Pattern
            .compile("filename\\*?=\"?(?:UTF-8'')?([^\";]+)", java.util.regex.Pattern.CASE_INSENSITIVE).matcher(disp);
        return m.find() ? m.group(1).trim() : null;
    }
}
