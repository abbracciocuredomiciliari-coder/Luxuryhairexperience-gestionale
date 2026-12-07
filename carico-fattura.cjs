// Carico fattura fornitore nel catalogo Boutique (una tantum, da riga di comando).
// Dati letti dalla foto della bolla del 29/11/2026: codice, quantità, costo.
// Prezzo vendita = costo × 2,10 (ricarico 110%: 100% utile + 10% margine sconto)
// arrotondato alla cifra ,90 — IVA 22% inclusa.
//
// Uso: node carico-fattura.cjs          → carica/aggiorna
//      node carico-fattura.cjs --dry    → mostra cosa farebbe, senza scrivere
const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

// [codice fornitore (=barcode), descrizione pulita, quantità, costo in centesimi]
const ARTICOLI = [
  ['MAG4327', 'Top Jadea', 2, 565],
  ['PANML5602372', 'Pantalone Intenso', 6, 949],
  ['PAN2753', 'Pantalone Chika Girl', 10, 1049],
  ['PAN2736PR', 'Pantalone Chika Girl', 4, 1149],
  ['PANP2475', 'Pantalone Chika Girl', 5, 1099],
  ['PANP3163111', 'Pantalone Chika Girl', 3, 1699],
  ['PAN35778421', 'Pantalone Buclè', 2, 1299],
  ['PAN21005', 'Pantalone Chika Girl', 6, 1049],
  ['GIA29052', 'Giacca 30 Intenso', 2, 3999],
  ['MAGDILBTTTA26', 'Maglia A859571 Chika', 11, 1199],
  ['GON21202', 'Gonna Chika Girl', 3, 1199],
  ['CAM20615', 'Camicia Chika Girl', 1, 1199],
  ['MAG67348', 'Maglia Fyr', 5, 899],
  ['MAG77196', 'Maglia Fyr', 10, 1299],
  ['MAG64296', 'Maglia Fyr', 8, 1199],
  ['GIA53761', 'Giacca Chika Girl', 5, 1249],
  ['MAG5869', 'Maglia Fyr', 2, 1299],
  ['MAGL6590', 'Maglia Fyr', 2, 1299],
  ['GON5685', 'Gonna Disclosure', 6, 1199],
  ['GIA3040', 'Giacca Intenso', 2, 4999],
  ['VES33823', 'Abito Chika Girl', 7, 1249],
  ['GON13307', 'Gonna Chika Girl', 4, 749],
  ['MAGL6363', 'Maglia Chika Girl', 4, 1249],
  ['CAM4552', 'Camicia Chika Girl', 4, 1199],
  ['MAG93708', 'Maglia Chika Girl', 4, 949],
  ['MAG12928', 'Maglia Chika Girl', 3, 899],
  ['GIA26687TR', 'Giacca Chika Girl', 4, 1699],
  ['VES16381', 'Abito Chika Girl', 7, 1499],
  ['VES5728', 'Abito Chika Girl', 1, 1699],
  ['GIA5553', 'Cappotto Baronetto Chika', 2, 1849],
  ['GIA5457', 'Giacca Chika Girl', 8, 1762],   // bolla: 2×15,00 + 6×18,49 → media
  ['MAG5670', 'Maglia Chika Girl', 4, 1749],
  ['MAG5765', 'Maglia Chika Girl', 3, 1699],
  ['MAGGAERY26', 'Maglia A67767 Chika', 3, 1699],
  ['MAGISABEL26', 'Maglia A23825 Chika', 3, 1299],
  ['MAG16265', 'Maglia Chika Girl', 2, 1099],
  ['BOR85621', 'Borsa donna', 5, 1299],
];

// Ricarico: costo +110% sull'imponibile, poi + IVA 22% → costo × 2,562 → cifra ,90
const prezzoVendita = (costoCent) => Math.floor(costoCent * 2.562 / 100) * 100 + 90;
const dry = process.argv.includes('--dry');

// Anteprima locale
let totPezzi = 0, totCosto = 0;
for (const [cod, nome, q, costo] of ARTICOLI) {
  totPezzi += q; totCosto += costo * q;
  console.log(`${cod.padEnd(14)} ${(nome + ' · ' + cod).padEnd(40)} q.${q}  costo €${(costo / 100).toFixed(2)}  vendita €${(prezzoVendita(costo) / 100).toFixed(2)}`);
}
console.log(`\n${ARTICOLI.length} articoli · ${totPezzi} pezzi · costo totale €${(totCosto / 100).toFixed(2)} (bolla: €2.141,71 / 163 pz)`);
if (dry) process.exit(0);

const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, 'backend', '.env.deploy'), 'utf8')
    .split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);

const remoto = `
const mongoose = require('mongoose');
const ARTICOLI = ${JSON.stringify(ARTICOLI)};
const pv = c => Math.floor(c * 2.562 / 100) * 100 + 90;
(async () => {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/luxury_gestionale');
  const P = mongoose.connection.collection('products');
  let nuovi = 0, agg = 0;
  for (const [cod, nome, q, costo] of ARTICOLI) {
    const doc = {
      nome: nome + ' · ' + cod, categoria: 'Abbigliamento', descrizione: '',
      codiceBarra: cod, prezzoCent: pv(costo), prezzoAcquistoCent: costo,
      giacenzaMinima: 0, attivo: true, vendibileOnline: false, note: 'Carico fattura 29/11/2026',
    };
    const esiste = await P.findOne({ codiceBarra: cod });
    if (esiste) {
      // ri-carico idempotente: aggiorna prezzo/costo e imposta la giacenza a q (non la somma)
      await P.updateOne({ _id: esiste._id }, { $set: { ...doc, giacenza: q } });
      agg++; console.log('aggiornato', cod, 'q.' + q);
    } else {
      await P.insertOne({ ...doc, giacenza: q, immagine: { nome: '', tipo: '', dati: '' }, createdAt: new Date() });
      nuovi++; console.log('nuovo', cod, 'q.' + q);
    }
  }
  console.log('FATTO:', nuovi, 'nuovi,', agg, 'aggiornati');
  process.exit(0);
})().catch(e => { console.error('ERRORE', e.message); process.exit(1); });
`;

const b64 = Buffer.from(remoto).toString('base64');
const conn = new Client();
conn.on('ready', () => {
  conn.exec(`bash -lc ${JSON.stringify(`cd /var/www/luxury-backend/backend && echo ${b64} | base64 -d > carico.js && node -r dotenv/config carico.js dotenv_config_path=.env && rm carico.js`)}`, (err, stream) => {
    if (err) { console.error(err.message); conn.end(); process.exit(1); }
    stream.on('data', d => process.stdout.write(d));
    stream.stderr.on('data', d => process.stderr.write(d));
    stream.on('close', code => { conn.end(); process.exit(code || 0); });
  });
}).on('error', e => { console.error('SSH error:', e.message); process.exit(1); })
  .connect({ host: env.ARUBA_HOST, port: env.ARUBA_PORT || 22, username: env.ARUBA_USER, password: env.ARUBA_PASSWORD });
