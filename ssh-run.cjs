// Esegue un comando remoto sul VPS Luxury: node ssh-run.cjs "comando"
const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');

const env = Object.fromEntries(
  fs.readFileSync(path.join(__dirname, 'backend', '.env.deploy'), 'utf8')
    .split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const cmd = process.argv[2];
if (!cmd) { console.error('Uso: node ssh-run.cjs "comando"'); process.exit(1); }

const conn = new Client();
conn.on('ready', () => {
  conn.exec(`bash -lc ${JSON.stringify(cmd)}`, (err, stream) => {
    if (err) { console.error(err.message); conn.end(); process.exit(1); }
    stream.on('data', d => process.stdout.write(d));
    stream.stderr.on('data', d => process.stderr.write(d));
    stream.on('close', code => { conn.end(); process.exit(code || 0); });
  });
}).on('error', e => { console.error('SSH error:', e.message); process.exit(1); })
  .connect({ host: env.ARUBA_HOST, port: env.ARUBA_PORT || 22, username: env.ARUBA_USER, password: env.ARUBA_PASSWORD });
