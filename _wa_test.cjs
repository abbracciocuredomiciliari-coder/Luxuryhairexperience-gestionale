// Test invio WhatsApp con la sessione esistente sul server.
// Uso (sul server): pm2 stop luxury-backend && cd /var/www/luxury-backend/backend && node /tmp/_wa_test.cjs ; pm2 start luxury-backend
const AUTH = '/var/www/luxury-backend/backend/wa-auth';
const NUMERI = ['3933152715', '3491591807', '3316023575', '3294025121'];

(async () => {
  const B = await import('@whiskeysockets/baileys');
  const { state, saveCreds } = await B.useMultiFileAuthState(AUTH);
  const { version } = await B.fetchLatestBaileysVersion();
  const P = await import('pino');
  const logger = P.default({ level: 'warn' });
  const sock = B.makeWASocket({ version, logger, auth: state, emitOwnEvents: false, markOnlineOnConnect: false });
  sock.ev.on('creds.update', saveCreds);
  sock.ev.on('connection.update', async (u) => {
    if (u.qr) console.log('QR (sessione non valida?)');
    if (u.connection === 'open') {
      console.log('OPEN — provo i numeri');
      for (const n of NUMERI) {
        let num = n.replace(/\D/g, '');
        if (num.startsWith('00')) num = num.slice(2);
        if (num.length <= 10 && num.startsWith('3')) num = '39' + num;
        const jid = num + '@s.whatsapp.net';
        try {
          const [chk] = await sock.onWhatsApp(jid);
          console.log(`onWhatsApp ${jid}:`, JSON.stringify(chk));
        } catch (e) { console.log(`onWhatsApp ${jid} ERRORE:`, e.message); }
      }
      try {
        const r = await sock.sendMessage('393933152715@s.whatsapp.net', { text: 'test baileys da server (PN)' });
        console.log('SEND PN OK:', JSON.stringify(r?.key || r));
      } catch (e) {
        console.log('SEND PN ERRORE:', e.message, '| data:', JSON.stringify(e.data || e.output || ''));
      }
      try {
        const r = await sock.sendMessage('177760844697741@lid', { text: 'test baileys da server (LID)' });
        console.log('SEND LID OK:', JSON.stringify(r?.key || r));
      } catch (e) {
        console.log('SEND LID ERRORE:', e.message, '| data:', JSON.stringify(e.data || e.output || ''));
      }
      setTimeout(() => process.exit(0), 3000);
    }
    if (u.connection === 'close') {
      console.log('CLOSE', u.lastDisconnect?.error?.output?.statusCode, u.lastDisconnect?.error?.message);
      setTimeout(() => process.exit(1), 2000);
    }
  });
  setTimeout(() => { console.log('timeout 60s'); process.exit(2); }, 60000);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
