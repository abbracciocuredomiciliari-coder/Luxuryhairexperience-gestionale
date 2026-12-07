// Deploy Luxury su VPS Aruba via SSH (credenziali in backend/.env.deploy)
//
// Uso:
//   node deploy.cjs            → build + pacchetto + upload + restart PM2
//   node deploy.cjs --setup    → primo avvio: installa il server (node/mongo/nginx)
//   node deploy.cjs --setup luxuryhairexperience.it   → setup + HTTPS sul dominio
//
// backend/.env.deploy:
//   ARUBA_HOST=<ip vps>   ARUBA_USER=root   ARUBA_PASSWORD=<...>
const { Client } = require('ssh2');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const envFile = path.join(__dirname, 'backend', '.env.deploy');
if (!fs.existsSync(envFile)) {
  console.error('Manca backend/.env.deploy — copia backend/.env.deploy.example e compila IP/password del VPS.');
  process.exit(1);
}
const env = Object.fromEntries(
  fs.readFileSync(envFile, 'utf8')
    .split(/\r?\n/).filter(l => l.includes('=') && !l.startsWith('#'))
    .map(l => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
);
const { ARUBA_HOST, ARUBA_PORT, ARUBA_USER, ARUBA_PASSWORD } = env;
const REMOTE = env.ARUBA_REMOTE_PATH || '/var/www/luxury-backend';
const PM2 = env.ARUBA_PM2_NAME || 'luxury-backend';
const PKG = path.join(__dirname, 'deploy-pkg.tar.gz');

const args = process.argv.slice(2);
const setupMode = args.includes('--setup');
const domain = args.find(a => !a.startsWith('-'));

const conn = new Client();
const log = (...a) => console.log(...a);

function execRemote(cmd) {
  return new Promise((resolve, reject) => {
    conn.exec(`bash -lc ${JSON.stringify(cmd)}`, (err, stream) => {
      if (err) return reject(err);
      let out = '';
      stream.on('data', d => { out += d; process.stdout.write(d); });
      stream.stderr.on('data', d => process.stderr.write(d));
      stream.on('close', code => code === 0 ? resolve(out) : reject(new Error(`exit ${code}: ${cmd}`)));
    });
  });
}

function upload(localFile, remoteFile) {
  return new Promise((resolve, reject) => {
    conn.sftp((err, sftp) => {
      if (err) return reject(err);
      sftp.fastPut(localFile, remoteFile, e => e ? reject(e) : resolve());
    });
  });
}

conn.on('ready', async () => {
  try {
    log('SSH connessa a', ARUBA_HOST);

    if (setupMode) {
      log('── SETUP SERVER (una tantum) ──');
      await upload(path.join(__dirname, 'deploy', 'setup-server.sh'), '/tmp/setup-server.sh');
      await execRemote(`sed -i 's/\r$//' /tmp/setup-server.sh && bash /tmp/setup-server.sh ${domain || ''}`);
      log('── Setup completato ──');
    }

    // Build locale
    log('── Build backend ──');
    execSync('npm run build', { cwd: path.join(__dirname, 'backend'), stdio: 'inherit' });
    log('── Build frontend ──');
    execSync('npm run build', { cwd: path.join(__dirname, 'frontend'), stdio: 'inherit' });

    // Pacchetto: backend (src+dist+manifest) + frontend/dist. La .env e
    // uploads/ restano sul server (mai sovrascritti).
    log('── Pacchetto ──');
    if (fs.existsSync(PKG)) fs.unlinkSync(PKG);
    execSync('tar -czf deploy-pkg.tar.gz backend/src backend/dist backend/package.json backend/package-lock.json frontend/dist', { cwd: __dirname });
    log(`   ${(fs.statSync(PKG).size / 1024 / 1024).toFixed(1)} MB`);

    log('── Upload e installazione ──');
    await upload(PKG, '/tmp/deploy-pkg.tar.gz');
    await execRemote(`mkdir -p ${REMOTE}`);
    await execRemote(`tar -xzf /tmp/deploy-pkg.tar.gz -C ${REMOTE}`);
    if (!fs.existsSync(path.join(__dirname, 'backend', 'package-lock.json')))
      throw new Error('backend/package-lock.json mancante');
    await execRemote(`cd ${REMOTE}/backend && npm ci --omit=dev`);
    await execRemote(`test -f ${REMOTE}/backend/.env || echo "ATTENZIONE: ${REMOTE}/backend/.env mancante — lancia prima: node deploy.cjs --setup"`);

    // Seed idempotente (admin + listino) — non duplica
    await execRemote(`cd ${REMOTE}/backend && node dist/seed.js || true`);

    await execRemote(`pm2 describe ${PM2} >/dev/null 2>&1 && pm2 restart ${PM2} --update-env || pm2 start ${REMOTE}/backend/dist/index.js --name ${PM2}`);
    await execRemote('pm2 save');
    await execRemote(`pm2 describe ${PM2} | grep -E "status|uptime" | head -2`);

    log('DEPLOY_OK — Luxury online.');
  } catch (e) {
    console.error('DEPLOY FALLITO:', e.message || e);
    process.exitCode = 1;
  } finally { conn.end(); }
});
conn.on('error', e => { console.error('Errore SSH:', e.message); process.exit(1); });
conn.connect({
  host: ARUBA_HOST, port: Number(ARUBA_PORT || 22),
  username: ARUBA_USER, password: ARUBA_PASSWORD,
  readyTimeout: 30000,
});
