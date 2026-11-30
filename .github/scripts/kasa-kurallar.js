// Kumbara Firebase kurallarına kişisel kasa düğümlerini (kasalar, kasalar_test) ekler; mevcut kuralların geri kalanına
// (ör. konsolda girilmiş gerçek yönetici UID'leri) DOKUNMAZ: önce yayındaki kurallar okunur, yalnızca bu düğümler değiştirilir.
// ESKI_KAPAT=evet ise eski ortak defter (kumbara, kumbara_test) okumaya kapatılır — yalnızca kök geçişinde kullanılır.
const admin = require('firebase-admin');
const fs = require('fs');
(async () => {
  admin.initializeApp({ credential: admin.credential.cert(JSON.parse(process.env.SA)), databaseURL: 'https://kumbara-4919d-default-rtdb.europe-west1.firebasedatabase.app' });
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
