// Uso: node _db_ops.cjs list          → elenca operatori (nome, permessi, pinSet)
//      node _db_ops.cjs master "Nome"  → assegna permesso master all'operatore
const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, 'backend', '.env.deploy'), 'utf8')
    .split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const { ARUBA_HOST, ARUBA_PORT, ARUBA_USER, ARUBA_PASSWORD } = env;
const REMOTE = env.ARUBA_REMOTE_PATH || '/var/www/luxury-backend';

const mode = process.argv[2] || 'list';
const name = process.argv[3] || '';

const script = mode === 'list'
  ? `db.operators.find({}, {nome:1, permessi:1, attivo:1, pinHash:1}).forEach(o => print(o._id, "|", o.nome, "| attivo:", o.attivo, "| pinSet:", !!o.pinHash, "| permessi:", JSON.stringify(o.permessi||[])))`
  : mode === 'create-master'
  ? `const e = db.operators.findOne({nome: ${JSON.stringify(name)}}); if (e) { print("esiste gia:", e._id); } else { db.operators.insertOne({nome: ${JSON.stringify(name)}, reparti: ["parrucchiere","estetica","unghie","altro"], attivo: true, prenotabile: false, mostraSito: false, permessi: ["master"], ordine: 0, descrizione: "", assenze: [], createdAt: new Date()}); print("creato"); }`
  : mode === 'master'
  ? `const r = db.operators.updateMany({nome: ${JSON.stringify(name)}}, {$set: {permessi: ["master"], attivo: true, prenotabile: false, mostraSito: false}}); print("matched:", r.matchedCount, "modified:", r.modifiedCount)`
  : `const r = db.operators.updateMany({nome: ${JSON.stringify(name)}}, {$set: {prenotabile: false, mostraSito: false}}); print("matched:", r.matchedCount, "modified:", r.modifiedCount)`;

const conn = new Client();
conn.on('ready', () => {
  const b64 = Buffer.from(script).toString('base64');
  const cmd = `echo ${b64} | base64 -d | mongosh luxury_gestionale --quiet`;
  conn.exec(`bash -lc ${JSON.stringify(cmd)}`, (err, stream) => {
    if (err) { console.error(err); conn.end(); return; }
    stream.on('data', d => process.stdout.write(d));
    stream.stderr.on('data', d => process.stderr.write(d));
    stream.on('close', () => conn.end());
  });
});
conn.on('error', e => console.error('Errore SSH:', e.message));
conn.connect({ host: ARUBA_HOST, port: Number(ARUBA_PORT || 22), username: ARUBA_USER, password: ARUBA_PASSWORD, readyTimeout: 30000 });
