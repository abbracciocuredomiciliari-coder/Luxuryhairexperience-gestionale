// Configura SMTP Aruba sul VPS e testa l'invio reale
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
const PM2 = env.ARUBA_PM2_NAME || 'luxury-backend';
const ENVFILE = `${REMOTE}/backend/.env`;

const conn = new Client();
const execRemote = cmd => new Promise((resolve, reject) => {
  conn.exec(`bash -lc ${JSON.stringify(cmd)}`, (err, stream) => {
    if (err) return reject(err);
    let out = '';
    stream.on('data', d => { out += d; process.stdout.write(d); });
    stream.stderr.on('data', d => process.stderr.write(d));
    stream.on('close', code => code === 0 ? resolve(out) : reject(new Error(`exit ${code}`)));
  });
});

conn.on('ready', async () => {
  try {
    // 1. Aggiorna/aggiungi le variabili SMTP nell'.env (senza mostrare la password)
    const set = (k, v) => `(grep -q '^${k}=' ${ENVFILE} && sed -i 's|^${k}=.*|${k}=${v}|' ${ENVFILE}) || echo '${k}=${v}' >> ${ENVFILE}`;
    await execRemote([
      set('SMTP_HOST', 'smtps.aruba.it'),
      set('SMTP_PORT', '465'),
      set('SMTP_USER', 'info@luxuryhairexperience.it'),
      set('SMTP_PASS', 'Luxury2026!'),
      set('SMTP_FROM', 'info@luxuryhairexperience.it'),
      set('NOTIFY_EMAIL', 'info@luxuryhairexperience.it,luxuryhairexperience1@gmail.com'),
      `grep -c '^SMTP_' ${ENVFILE}`,
    ].join(' && '));

    // 2. Riavvio backend con env aggiornato
    await execRemote(`pm2 restart ${PM2} --update-env && sleep 2 && pm2 logs ${PM2} --lines 15 --nostream`);

    conn.end();
    process.exit(0);
  } catch (e) {
    console.error('ERRORE:', e.message);
    conn.end();
    process.exit(1);
  }
}).on('error', e => { console.error('SSH error:', e.message); process.exit(1); })
  .connect({ host: ARUBA_HOST, port: ARUBA_PORT || 22, username: ARUBA_USER, password: ARUBA_PASSWORD });
