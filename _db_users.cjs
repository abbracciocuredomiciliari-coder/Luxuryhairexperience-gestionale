// node _db_users.cjs list → elenca utenti login gestionale
const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');
const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, 'backend', '.env.deploy'), 'utf8')
    .split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const conn = new Client();
conn.on('ready', () => {
  const script = `db.users.find({}, {name:1, email:1, role:1}).forEach(u => print(u._id, "|", u.name, "|", u.email, "|", u.role))`;
  const cmd = `mongosh luxury_gestionale --quiet --eval '${script}'`;
  conn.exec(`bash -lc ${JSON.stringify(cmd)}`, (err, stream) => {
    if (err) { console.error(err); conn.end(); return; }
    stream.on('data', d => process.stdout.write(d));
    stream.stderr.on('data', d => process.stderr.write(d));
    stream.on('close', () => conn.end());
  });
});
conn.on('error', e => console.error('Errore SSH:', e.message));
conn.connect({ host: env.ARUBA_HOST, port: Number(env.ARUBA_PORT || 22), username: env.ARUBA_USER, password: env.ARUBA_PASSWORD, readyTimeout: 30000 });
