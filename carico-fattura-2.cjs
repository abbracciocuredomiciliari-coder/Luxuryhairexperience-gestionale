// Carico seconda fornitura nel catalogo Boutique — bolle/preventivi del 29/11/2026.
// Prezzo vendita = costo +110% sull'imponibile + IVA 22% → costo × 2,562 → cifra ,90.
//
// Uso: node carico-fattura-2.cjs          → carica/aggiorna
//      node carico-fattura-2.cjs --dry    → anteprima senza scrivere
const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

// [codice (=barcode gestionale), descrizione, categoria, quantità, costo in centesimi]
const ARTICOLI = [
  // ── Ordine sciarpe/cappelli (bolla €171 / 39 pz) ──
  ['8003900028275', 'Cappello MZ26-390', 'Accessori', 9, 500],
  ['8003900012731', 'Espositore', 'Accessori', 6, 500],
  ['5501', 'Sciarpa', 'Accessori', 24, 400],
  // ── Fattura Leather Company 261-FE (€204 + IVA / 17 pz) ──
  ['LC001', 'Borsa in pelle Leather Company', 'Accessori', 17, 1200],
  // ── Preventivo 1008582 borse vera pelle (€490 / 17 pz) ──
  ['81340', 'Borsa vera pelle', 'Accessori', 1, 3500],
  ['522837', 'Borsa vera pelle', 'Accessori', 1, 3200],
  ['805230', 'Borsa vera pelle', 'Accessori', 1, 2500],
  ['808138', 'Borsa vera pelle', 'Accessori', 1, 3300],
  ['510217', 'Borsa vera pelle', 'Accessori', 2, 1200],
  ['518232', 'Borsa vera pelle', 'Accessori', 1, 2700],
  ['530033', 'Borsa vera pelle', 'Accessori', 3, 2800],
  ['533530', 'Borsa vera pelle', 'Accessori', 1, 2500],
  ['545635', 'Borsa vera pelle', 'Accessori', 1, 3000],
  ['548038', 'Borsa vera pelle', 'Accessori', 1, 3300],
  ['813037', 'Borsa vera pelle', 'Accessori', 1, 3200],
  ['536540', 'Borsa vera pelle', 'Accessori', 1, 3500],
  ['804345', 'Borsa vera pelle', 'Accessori', 1, 4000],
  ['542940', 'Borsa vera pelle', 'Accessori', 1, 3500],
  // ── Preventivo IsabellaRoma 1157132 maglie/maglioni (€170,80 / 23 pz) ──
  ['5010', 'Maglia', 'Abbigliamento', 4, 420],
  ['5081', 'Maglia', 'Abbigliamento', 1, 400],
  ['26807', 'Maglione', 'Abbigliamento', 3, 1000],
  ['52722', 'Maglione', 'Abbigliamento', 3, 450],
  ['0780', 'Maglione', 'Abbigliamento', 1, 1150],
  ['1550', 'Maglione', 'Abbigliamento', 1, 1250],
  ['1131a', 'Maglia', 'Abbigliamento', 1, 1050],
  ['3693y', 'Maglione', 'Abbigliamento', 2, 650],
  ['5279', 'Maglione', 'Abbigliamento', 3, 850],
  ['1183', 'Maglia', 'Abbigliamento', 1, 750],
  ['8573', 'Maglione', 'Abbigliamento', 2, 1000],
  ['22129', 'Maglione', 'Abbigliamento', 1, 600],
];

const prezzoVendita = (costoCent) => Math.floor(costoCent * 2.562 / 100) * 100 + 90;
const dry = process.argv.includes('--dry');

let totPezzi = 0, totCosto = 0;
for (const [cod, nome, cat, q, costo] of ARTICOLI) {
  totPezzi += q; totCosto += costo * q;
  console.log(`${cod.padEnd(14)} ${(nome + ' · ' + cod).padEnd(42)} ${cat.padEnd(13)} q.${q}  costo €${(costo / 100).toFixed(2)}  vendita €${(prezzoVendita(costo) / 100).toFixed(2)}`);
}
console.log(`\n${ARTICOLI.length} articoli · ${totPezzi} pezzi · costo totale €${(totCosto / 100).toFixed(2)} (atteso €1.035,80 / 96 pz)`);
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
  for (const [cod, nome, cat, q, costo] of ARTICOLI) {
    const doc = {
      nome: nome + ' · ' + cod, categoria: cat, descrizione: '',
      codiceBarra: cod, prezzoCent: pv(costo), prezzoAcquistoCent: costo,
      giacenzaMinima: 0, attivo: true, vendibileOnline: false, note: 'Carico fornitura 29/11/2026',
    };
    const esiste = await P.findOne({ codiceBarra: cod });
    if (esiste) {
      await P.updateOne({ _id: esiste._id }, { $set: { ...doc, giacenza: q } });
      agg++; console.log('aggiornato', cod, 'q.' + q);
    } else {
      await P.insertOne({ ...doc, giacenza: q, barcodes: [], immagine: { nome: '', tipo: '', dati: '' }, createdAt: new Date() });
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
