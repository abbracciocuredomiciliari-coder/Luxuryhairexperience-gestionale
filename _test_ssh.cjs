const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');
const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, 'backend', '.env.deploy'), 'utf8')
    .split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const mjs = `
print('=== TUTTE LE VENDITE: numero | data | totale | operatori sulle righe ===');
db.sales.find({numero:{$gte:60}},{numero:1,createdAt:1,totaleCent:1,'righe.operatore':1,'righe.descrizione':1}).sort({numero:1}).forEach(s=>{
  const ops=[...new Set(s.righe.map(r=>r.operatore||'').filter(Boolean))];
  print(s.numero+' | '+s.createdAt.toISOString().slice(0,10)+' | EUR '+(s.totaleCent/100)+' | op: '+(ops.join(', ')||'(nessuno)'));
});`;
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
