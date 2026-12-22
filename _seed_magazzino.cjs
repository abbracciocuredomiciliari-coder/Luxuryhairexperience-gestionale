// Carica sul server i prodotti a consumo della fattura DABOR FT3 3760/202
// (magazzino parrucchiere). Idempotente: salta i codici già presenti.
const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');
const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, 'backend', '.env.deploy'), 'utf8')
    .split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const ITEMS = [
  { codice: '010C02+',  nome: 'DIKSON COLOR TINTURA 120 ML',                    cat: 'Colore',      pz: 34, costo: 260 },
  { codice: '010C03+',  nome: 'DIKSON COLOR SUPERSCHIARENTE TINTURA 120 ML',    cat: 'Colore',      pz: 1,  costo: 260 },
  { codice: '010S060',  nome: 'DIKSOBLONDE DECOLORANTE 9 TONI KERATIN 500 G',   cat: 'Decoloranti', pz: 1,  costo: 725 },
  { codice: '010S052',  nome: 'DIKSON DECOLORANTE POLVERE 10 TONI VIOLA 500 GR',cat: 'Decoloranti', pz: 1,  costo: 861 },
  { codice: '01008541+',nome: 'PRIME COLOR MASK 3 IN 1',                        cat: 'Trattamento', pz: 2,  costo: 696 },
  { codice: '014090544',nome: 'JOC CREMA LISCIO ASSOLUTO SATIN SLEEK 200 ML',   cat: 'Trattamento', pz: 1,  costo: 766 },
  { codice: '021009',   nome: 'ASCIUGAMANI CARTA A SECCO 80 PZ 40X70 ROIAL',    cat: 'Monouso',     pz: 1,  costo: 630 },
  { codice: '02118',    nome: 'KIMONO MONOUSO TNT NERO',                        cat: 'Monouso',     pz: 20, costo: 55 },
  { codice: '0240501+', nome: 'OSSIGENO OXIDON CREMA 1000 ML',                  cat: 'Ossidanti',   pz: 3,  costo: 203 },
  { codice: '028031',   nome: 'ALLUMINIO X MECHES 15 CM 500 GR',                cat: 'Meches',      pz: 1,  costo: 450 },
  { codice: '0280232',  nome: 'ALLUMINIO X MECHES GOFFRATO 20 CM',              cat: 'Meches',      pz: 1,  costo: 680 },
  { codice: '0280140',  nome: 'MANTELLINA MONOUSO TNT JET CUP BOX 50 PZ',       cat: 'Monouso',     pz: 1,  costo: 450 },
  { codice: '0280501',  nome: 'OXIDON RIVELATORE 5 VOLUMI 1000 ML',             cat: 'Ossidanti',   pz: 1,  costo: 286 },
  { codice: '0487230',  nome: 'ACCA KAPPA PETTINE CON MANICO ART.7230',         cat: 'Accessori',   pz: 2,  costo: 350 },
  { codice: '055691+',  nome: 'HELEN SEWARD KAPETIL MASK 200 ML',               cat: 'Trattamento', pz: 1,  costo: 568 },
];
const mjs = `
const items = ${JSON.stringify(ITEMS)};
const sup = db.suppliers.findOne({ nome: /dabor/i });
if (!sup) { db.suppliers.insertOne({ nome: 'DABOR s.r.l.', attivo: true, createdAt: new Date() }); }
const supId = (sup || db.suppliers.findOne({ nome: /dabor/i }))._id;
let inseriti = 0, saltati = 0;
items.forEach(it => {
  const esiste = db.products.findOne({ tipo: 'consumo', codice: it.codice });
  if (esiste) { print('SALTA (già presente): ' + it.nome); saltati++; return; }
  db.products.insertOne({
    nome: it.nome, tipo: 'consumo', categoria: it.cat, codice: it.codice, fornitore: supId,
    prezzoCent: 0, prezzoAcquistoCent: it.costo, giacenza: it.pz, giacenzaMinima: 0,
    attivo: true, vendibileOnline: false, barcodes: [], createdAt: new Date(),
  });
  print('INSERITO: ' + it.nome + ' × ' + it.pz);
  inseriti++;
});
print('=== fatto: ' + inseriti + ' inseriti, ' + saltati + ' già presenti ===');`;
const b64 = Buffer.from(mjs).toString('base64');
const q = `echo ${b64} | base64 -d | mongosh --quiet mongodb://127.0.0.1:27017/luxury_gestionale`;
const conn = new Client();
conn.on('ready', () => {
  conn.exec('bash -lc ' + JSON.stringify(q), (err, s) => {
    if (err) { console.error('exec err', err.message); conn.end(); process.exit(1); }
    s.on('data', d => process.stdout.write(d)).on('close', () => { conn.end(); process.exit(0); });
    s.stderr.on('data', d => process.stderr.write(d));
  });
}).on('error', e => { console.error('SSH FAIL:', e.message); process.exit(1); })
  .connect({ host: env.ARUBA_HOST, port: Number(env.ARUBA_PORT || 22), username: env.ARUBA_USER, password: env.ARUBA_PASSWORD, readyTimeout: 15000 });
