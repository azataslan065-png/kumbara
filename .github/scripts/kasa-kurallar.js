// Kumbara Firebase kurallarına kişisel kasa düğümlerini (kasalar, kasalar_test) ekler; mevcut kuralların geri kalanına
// (ör. konsolda girilmiş gerçek yönetici UID'leri) DOKUNMAZ: önce yayındaki kurallar okunur, yalnızca bu düğümler değiştirilir.
// ESKI_KAPAT=evet ise eski ortak defter (kumbara, kumbara_test) okumaya kapatılır — yalnızca kök geçişinde kullanılır.
const admin = require('firebase-admin');
const fs = require('fs');
// Gizli değer yapıştırılırken özel anahtardaki \n'ler gerçek satır sonuna dönüşmüş olabilir: onararak oku
function anahtar(){
  let t = process.env.SA || '';
  try{ return JSON.parse(t); }catch(e){}
  const govde = (t.match(/-----BEGIN PRIVATE KEY-----([\s\S]*?)-----END PRIVATE KEY-----/) || [])[1];
  let duz = t.replace(/\r\n|\r|\n/g, '');
  if(govde != null){
    const b64 = govde.replace(/\\n/g, '').replace(/[^A-Za-z0-9+\/=]/g, '');
    const pem = '-----BEGIN PRIVATE KEY-----\\n' + b64.match(/.{1,64}/g).join('\\n') + '\\n-----END PRIVATE KEY-----\\n';
    duz = duz.replace(/-----BEGIN PRIVATE KEY-----[\s\S]*?-----END PRIVATE KEY-----(\\n)*/, pem);
  }
  return JSON.parse(duz);
}
(async () => {
  admin.initializeApp({ credential: admin.credential.cert(anahtar()), databaseURL: 'https://kumbara-4919d-default-rtdb.europe-west1.firebasedatabase.app' });
  const db = admin.database();
  const yayinda = await db.getRulesJSON();
  const depo = JSON.parse(fs.readFileSync('database.rules.json', 'utf8'));
  yayinda.rules = yayinda.rules || {};
  ['kasalar', 'kasalar_test'].forEach((k) => { yayinda.rules[k] = depo.rules[k]; });
  if (process.env.ESKI_KAPAT === 'evet') ['kumbara', 'kumbara_test'].forEach((k) => { if (yayinda.rules[k]) yayinda.rules[k]['.read'] = false; });
  await db.setRules(JSON.stringify(yayinda, null, 2));
  console.log('Kurallar yayınlandı. Düğümler: ' + Object.keys(yayinda.rules).join(', ') + (process.env.ESKI_KAPAT === 'evet' ? ' · eski defter okumaya kapatıldı' : ''));
  process.exit(0);
})().catch((e) => { console.log('::error::' + (e && e.message)); process.exit(1); });
