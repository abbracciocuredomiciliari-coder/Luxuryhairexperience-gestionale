// Carico preventivo scritto a mano — 3 articoli, 17 pz, €291.
const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const ARTICOLI = [
  ['9010-17', 'Articolo', 'Accessori', 6, 1550],
  ['9003', 'Articolo', 'Accessori', 6, 1800],
  ['2876', 'Articolo', 'Accessori', 5, 1800],
];

const prezzoVendita = (c) => Math.floor(c * 2.562 / 100) * 100 + 90;
const dry = process.argv.includes('--dry');
for (const [cod, nome, cat, q, costo] of ARTICOLI)
  console.log(`${cod.padEnd(10)} q.${q} costo €${(costo / 100).toFixed(2)} vendita €${(prezzoVendita(costo) / 100).toFixed(2)}`);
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
  for (const [cod, nome, cat, q, costo] of ARTICOLI) {
    const doc = {
      nome: nome + ' · ' + cod, categoria: cat, descrizione: '',
      codiceBarra: cod, prezzoCent: pv(costo), prezzoAcquistoCent: costo,
      giacenzaMinima: 0, attivo: true, vendibileOnline: false, note: 'Carico preventivo a mano 29/11',
    };
    const esiste = await P.findOne({ codiceBarra: cod });
    if (esiste) { await P.updateOne({ _id: esiste._id }, { $set: { ...doc, giacenza: q } }); console.log('aggiornato', cod); }
    else { await P.insertOne({ ...doc, giacenza: q, barcodes: [], immagine: { nome: '', tipo: '', dati: '' }, createdAt: new Date() }); console.log('nuovo', cod, 'q.' + q); }
  }
  console.log('FATTO');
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
