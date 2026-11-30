/* ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
   KASA (2026-11-30) · Kumbara'nın kişisel ve şifreli veri katmanı
   Kullanıcı: "Kumbara başka bir kullanıcı tarafından kullanılacağı için kişi kendi birikimlerini kendisi yönetmelidir; bunu admin
   dahil kimse göremez ve değiştiremez … hesap veya şifre kurulumu olmaz sadece ekrana dokun giriş yap".
   · Her kişinin bir KASASI var. Kasa, ilk açılışta telefonda üretilen 12 haneli bir YEDEK KODUNDAN türetilir:
       kasa adresi  = SHA-256("kumbara-id-v1|" + kod)   (veritabanında yalnızca bu adresi bilen kendi kasasını okuyabilir)
       şifre anahtarı = PBKDF2(kod, 150.000 tur) → AES-GCM 256
     Bütün birikim verisi (para birimleri, işlemler, kumbaralar, tekrarlar, ayarlar) telefonda ŞİFRELENİP tek parça yazılır.
     Firebase konsolundan bakan (yönetici dahil) yalnızca anlamsız karakterler görür; kod olmadan okunamaz, değiştirilemez.
   · Giriş: ekrana dokun. Kod telefonda saklanır, bir daha sorulmaz. Yedek kodu yalnızca yeni telefonda bir kez girilir.
   · Kumbara (görüntüleme) ile Kumbara Bank aynı kasayı açar: Bank'taki "Kumbara'yı bağla" kodu Kumbara uygulamasına iletir.
   · Sayfalardaki eski Firebase kullanımı bozulmasın diye KASA.ref(...) aynı arayüzü (on/once/child/push/set/update/remove) sunar.
   ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */
(function(){
  'use strict';
  var TEST = /\/test\//.test(location.pathname);
  var KOK = TEST ? 'kasalar_test' : 'kasalar';
  var LS_KOD = 'kumbara:' + (TEST ? 'test:' : '') + 'kod';
  var ALFABE = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  var BOLUMLER = ['currencies', 'entries', 'pots', 'recurring', 'settings'];

  var ls = {
    al: function(k){ try { return localStorage.getItem(k); } catch (e) { return null; } },
    yaz: function(k, v){ try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} }
  };
  var te = new TextEncoder(), td = new TextDecoder();
  function hex(buf){ return Array.prototype.map.call(new Uint8Array(buf), function(b){ return ('0' + b.toString(16)).slice(-2); }).join(''); }
  function b64(buf){ var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i += 0x8000) s += String.fromCharCode.apply(null, a.subarray(i, i + 0x8000)); return btoa(s); }
  function unb64(s){ var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function sha(t){ return crypto.subtle.digest('SHA-256', te.encode(t)).then(hex); }
  function kodTemizle(k){ return String(k || '').toUpperCase().replace(/[^0-9A-Z]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1'); }
  function kodGecerli(k){ k = kodTemizle(k); return k.length === 12 && k.split('').every(function(c){ return ALFABE.indexOf(c) !== -1; }); }
  function kodYaz(k){ k = kodTemizle(k); return k.slice(0, 4) + '-' + k.slice(4, 8) + '-' + k.slice(8, 12); }
  function kodUret(){ var r = crypto.getRandomValues(new Uint8Array(12)), s = ''; for (var i = 0; i < 12; i++) s += ALFABE[r[i] % ALFABE.length]; return s; }

  var K = { kod: null, id: null, ozet: null, anahtar: null, ref: null };
  var durum = { yuklendi: false, veri: bos() }, dinleyici = [], durumDinleyici = [], sonYazilan = null, bekleyen = null, yaziliyor = Promise.resolve();
  function bos(){ var o = {}; BOLUMLER.forEach(function(b){ o[b] = {}; }); return o; }
  function kopya(v){ return v == null ? v : JSON.parse(JSON.stringify(v)); }

  function anahtarHazirla(kod){
    kod = kodTemizle(kod);
    return Promise.all([sha('kumbara-id-v1|' + kod), sha('kumbara-ozet-v1|' + kod),
      crypto.subtle.importKey('raw', te.encode(kod), 'PBKDF2', false, ['deriveKey']).then(function(ham){
        return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: te.encode('kumbara-kasa-v1'), iterations: 150000, hash: 'SHA-256' }, ham, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
      })]).then(function(r){ return { kod: kod, id: r[0].slice(0, 32), ozet: r[1].slice(0, 32), anahtar: r[2] }; });
  }
  function sifrele(nesne){
    var iv = crypto.getRandomValues(new Uint8Array(12));
    return crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv }, K.anahtar, te.encode(JSON.stringify(nesne))).then(function(ct){ return { iv: b64(iv), ct: b64(ct) }; });
  }
  function coz(v){
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(v.iv) }, K.anahtar, unb64(v.ct)).then(function(p){ return JSON.parse(td.decode(p)); });
  }

  /* ── yol işlemleri (ör. "entries/-Nabc/amount") ── */
  function parca(yol){ return String(yol || '').split('/').filter(Boolean); }
  function oku(yol){ return parca(yol).reduce(function(o, k){ return o == null ? undefined : o[k]; }, durum.veri); }
  function sabitle(v){   // firebase.database.ServerValue.TIMESTAMP → şimdiki zaman (her şey telefonda)
    if (v && typeof v === 'object') { if (v['.sv'] === 'timestamp') return Date.now(); Object.keys(v).forEach(function(k){ v[k] = sabitle(v[k]); }); }
    return v;
  }
  function yaz(yol, v){
    var p = parca(yol); if (!p.length) return;
    var o = durum.veri; for (var i = 0; i < p.length - 1; i++) { if (!o[p[i]] || typeof o[p[i]] !== 'object') o[p[i]] = {}; o = o[p[i]]; }
    if (v == null) delete o[p[p.length - 1]]; else o[p[p.length - 1]] = sabitle(kopya(v));
  }
  function bildir(){ dinleyici.forEach(function(d){ try { d.cb(snap(d.yol)); } catch (e) { console.error(e); } }); }
  function snap(yol){ var v = kopya(oku(yol)); if (v && typeof v === 'object' && !Object.keys(v).length) v = null; return { key: parca(yol).slice(-1)[0] || null, val: function(){ return v === undefined ? null : v; }, exists: function(){ return v != null; } }; }

  // değişiklikler biriktirilir, kısa aralıkla tek seferde şifrelenip yazılır
  function kaydet(){
    if (bekleyen) return bekleyen.p;
    var coz1, ret1, p = new Promise(function(a, b){ coz1 = a; ret1 = b; });
    bekleyen = { p: p };
    setTimeout(function(){
      bekleyen = null;
      yaziliyor = yaziliyor.then(function(){
        return sifrele(durum.veri).then(function(s){
          sonYazilan = s.ct;
          return K.ref.set({ ozet: K.ozet, iv: s.iv, ct: s.ct, t: firebase.database.ServerValue.TIMESTAMP });
        });
      }).then(coz1, function(e){ ret1(e); });
    }, 250);
    return p;
  }

  var pushSay = 0;
  function pushKey(){ var t = Date.now().toString(36); return '-K' + ('00000000' + t).slice(-9) + (pushSay++ % 1296).toString(36) + Math.random().toString(36).slice(2, 8); }

  function ref(yol){
    var p = parca(yol); if (p.length && /^kumbara/.test(p[0])) p = p.slice(1);   // "kumbara/entries" → "entries"
    var y = p.join('/');
    var r = {
      key: p.slice(-1)[0] || null,
      child: function(c){ return ref(y + '/' + c); },
      orderByChild: function(){ return r; }, limitToLast: function(){ return r; },
      on: function(tur, cb){ if (tur !== 'value') return cb; dinleyici.push({ yol: y, cb: cb }); if (durum.yuklendi) setTimeout(function(){ cb(snap(y)); }, 0); return cb; },
      off: function(tur, cb){ dinleyici = dinleyici.filter(function(d){ return !(d.yol === y && (!cb || d.cb === cb)); }); },
      once: function(){ return KASA.hazir.then(function(){ return snap(y); }); },
      set: function(v){ yaz(y, v); bildir(); return kaydet(); },
      update: function(o){ Object.keys(o || {}).forEach(function(k){ yaz(y + '/' + k, o[k]); }); bildir(); return kaydet(); },
      remove: function(){ yaz(y, null); bildir(); return kaydet(); },
      push: function(v){
        var k = pushKey(), alt = ref(y + '/' + k);
        var pr = v === undefined ? Promise.resolve() : alt.set(v);
        pr.key = k; pr.ref = alt; return pr;
      }
    };
    return r;
  }

  /* ── açma / oluşturma ── */
  var hazirCoz; var hazir = new Promise(function(a){ hazirCoz = a; });
  function durumDegisti(){ durumDinleyici.forEach(function(f){ try { f(KASA.durum()); } catch (e) {} }); }
  function ac(kod, yeni){
    return anahtarHazirla(kod).then(function(k){
      K.kod = k.kod; K.id = k.id; K.ozet = k.ozet; K.anahtar = k.anahtar;
      K.ref = firebase.database().ref(KOK + '/' + K.id);
      return K.ref.once('value').then(function(sn){
        var v = sn.val();
        if (!v && !yeni) throw new Error('kasa-yok');
        if (v && v.ct) return coz(v).then(function(d){ durum.veri = Object.assign(bos(), d || {}); });
        durum.veri = bos();
        return sifrele(durum.veri).then(function(s){ sonYazilan = s.ct; return K.ref.set({ ozet: K.ozet, iv: s.iv, ct: s.ct, t: firebase.database.ServerValue.TIMESTAMP }); });
      }).then(function(){
        ls.yaz(LS_KOD, K.kod);
        durum.yuklendi = true;
        // başka cihazdan (ör. Bank) gelen değişiklikler
        K.ref.on('value', function(sn){
          var v = sn.val(); if (!v || !v.ct || v.ct === sonYazilan || bekleyen) return;
          coz(v).then(function(d){ durum.veri = Object.assign(bos(), d || {}); bildir(); }, function(){});
        });
        if (hazirCoz) { hazirCoz(); hazirCoz = null; }
        durumDegisti(); bildir();
        return K.kod;
      });
    });
  }

  var KASA = window.KASA = {
    test: TEST,
    hazir: hazir,
    kodGecerli: kodGecerli,
    kodYaz: kodYaz,
    durum: function(){ return durum.yuklendi ? 'hazir' : (ls.al(LS_KOD) ? 'aciliyor' : 'yok'); },
    kod: function(){ return K.kod ? kodYaz(K.kod) : null; },
    degisince: function(f){ durumDinleyici.push(f); },
    // ilk açılış: ekrana dokununca yeni kasa
    olustur: function(){ return ac(kodUret(), true); },
    // yeni telefonda yedek kodu ya da Bank'tan gelen bağlantı
    baglan: function(kod){ if (!kodGecerli(kod)) return Promise.reject(new Error('kod-gecersiz')); return ac(kod, false); },
    // daha önce açılmış telefonda kendiliğinden açılış
    otomatik: function(){ var k = ls.al(LS_KOD); return k ? ac(k, false) : Promise.resolve(null); },
    ref: ref,
    db: function(){ return { ref: ref }; },
    // Kumbara (görüntüleme) uygulamasına bağlantı adresi
    baglantiAdresi: function(){ return K.kod ? 'kumbarabagla://bagla?kod=' + encodeURIComponent(K.kod) + (TEST ? '&test=1' : '') : null; },
    // tek seferlik: eski ortak defterden (kumbara/…) bu kasaya aktarım (yalnızca adreste #eskiTasi varsa sayfa sunar)
    eskiAktar: function(){
      var eski = TEST ? 'kumbara_test' : 'kumbara';
      return firebase.database().ref(eski).once('value').then(function(sn){
        var v = sn.val() || {}, n = 0;
        BOLUMLER.forEach(function(b){ if (v[b]) { durum.veri[b] = Object.assign({}, v[b], durum.veri[b]); n += Object.keys(v[b]).length; } });
        bildir(); return kaydet().then(function(){ return n; });
      });
    }
  };
})();
