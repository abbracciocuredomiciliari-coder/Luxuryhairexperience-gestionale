const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');
const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, 'backend', '.env.deploy'), 'utf8')
    .split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const { ARUBA_HOST, ARUBA_PORT, ARUBA_USER, ARUBA_PASSWORD } = env;
const script = `db.services.find({nome:/card|pacchett|promo|offerta|natale|abbonament/i},{nome:1,prezzo:1,descrizione:1,prezzoDa:1,categoria:1}).forEach(s=>print(s.nome,"| prezzo:",s.prezzo,"| da:",!!s.prezzoDa,"| cat:",s.categoria,"| note:",(s.descrizione||'').slice(0,80)))`;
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
