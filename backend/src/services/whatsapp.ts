import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import QRCode from 'qrcode';

// Ponte WhatsApp del salone: il numero del salone si accoppia a questo servizio
// come "dispositivo collegato" (Baileys = protocollo WhatsApp Web, nessun
// browser). La sessione resta in wa-auth/ — sopravvive ai deploy e ai restart.
//
// ATTENZIONE: canale non ufficiale — WhatsApp può scollegare/bannare il numero.
// I promemorie partono solo quando stato === 'online'.
//
// .env opzionali:
//   WA_AUTH_DIR   cartella sessione (default <backend>/wa-auth)
//   WA_DISABILITA=1   spegne il ponte (niente connessione, niente promemorie)

const AUTH_DIR = process.env.WA_AUTH_DIR || path.join(__dirname, '..', '..', 'wa-auth');
const SPENTO = process.env.WA_DISABILITA === '1';

export type WaStato = 'spento' | 'avvio' | 'attesa_qr' | 'online' | 'caduto' | 'scollegato';
let stato: WaStato = SPENTO ? 'spento' : 'avvio';
let qrCorrente = '';
let sock: any = null;
let tentativo = 0;
let timerRiconn: ReturnType<typeof setTimeout> | null = null;
let generazione = 0;        // i socket morti non devono emettere eventi
let connettendo = false;    // una connessione alla volta (altrimenti 440 conflict)

// Il backend è CommonJS mentre Baileys è ESM-only: import dinamico via Function.
const importEsm = (m: string): Promise<any> => (new Function('m', 'return import(m)'))(m);

export const waStato = () => ({ stato, qr: stato === 'attesa_qr' ? qrCorrente : '' });
export const waAttivo = () => stato === 'online' && !!sock;

// Numero italiano → jid WhatsApp. Accetta "3933152715", "+39 333 1234567",
// "0039 333..." e rifiuta numeri non plausibili.
export const waJid = (tel: string): string | null => {
  let n = String(tel || '').replace(/\D/g, '');
  if (n.startsWith('00')) n = n.slice(2);
  // Nazionale italiana: ≤10 cifre che iniziano per 3 — il prefisso +39 va AGGIUNTO
  // anche quando il numero stesso inizia per 39 (es. 393 315 2715).
  if (n.length <= 10 && n.startsWith('3')) n = '39' + n;
  return n.length >= 11 && n.length <= 13 ? `${n}@s.whatsapp.net` : null;
};

async function connetti() {
  if (connettendo) return;
  connettendo = true;
  const mia = ++generazione;
  try {
    console.log('[whatsapp] connessione…');
    const B = await importEsm('@whiskeysockets/baileys');
    const { state, saveCreds } = await B.useMultiFileAuthState(AUTH_DIR);
    let version;
    try {
      // fetch della versione WA Web: se pende (rete VPS) si va avanti col fallback
      ({ version } = await Promise.race([
        B.fetchLatestBaileysVersion(),
        new Promise((_, rj) => setTimeout(() => rj(new Error('timeout')), 8000)),
      ]) as any);
    } catch {
      version = [2, 3000, 1027934701]; // fallback noto — il fetch può fallire offline
    }
    const P = await importEsm('pino');
    const logger = P.default({ level: 'warn' });
    console.log('[whatsapp] socket su versione', version.join('.'));

    const s = B.makeWASocket({
      version,
      logger,
      auth: state,
      emitOwnEvents: false,
      markOnlineOnConnect: false,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
    });
    if (mia !== generazione) { try { s.end?.(); } catch { /* morto prima di nascere */ } return; }
    sock = s;

    s.ev.on('creds.update', saveCreds);
    s.ev.on('connection.update', (u: any) => {
      if (mia !== generazione || sock !== s) return;  // eventi di un socket già sostituito
      const { connection, lastDisconnect, qr } = u || {};
      if (qr) { qrCorrente = qr; stato = 'attesa_qr'; }
      if (connection === 'open') {
        stato = 'online'; qrCorrente = ''; tentativo = 0;
        console.log('[whatsapp] numero del salone collegato — promemorie attivi');
      }
      if (connection === 'close') {
        sock = null;
        const code = lastDisconnect?.error?.output?.statusCode;
        const motivo = lastDisconnect?.error?.message || lastDisconnect?.error?.data?.reason || '';
        console.log(`[whatsapp] close: codice=${code} ${motivo}`);
        const loggedOut = code === B.DisconnectReason.loggedOut || code === 401;
        if (loggedOut) {
          stato = 'scollegato'; qrCorrente = '';
          console.log('[whatsapp] sessione revocata — serve nuova scansione QR (pagina WhatsApp)');
          return; // niente riconnessione: va ri-accoppiato
        }
        stato = 'caduto';
        const attesa = Math.min(5000 * ++tentativo, 60000);
        console.log(`[whatsapp] connessione caduta — riprovo tra ${attesa / 1000}s`);
        timerRiconn = setTimeout(() => connetti().catch(e => console.error('[whatsapp] riconnessione:', e.message)), attesa);
      }
    });
  } finally {
    connettendo = false;
  }
}

export async function avviaWhatsApp() {
  if (SPENTO) { console.log('[whatsapp] disabilitato (WA_DISABILITA=1)'); return; }
  try {
    fs.mkdirSync(AUTH_DIR, { recursive: true });
    await connetti();
  } catch (e: any) {
    stato = 'caduto';
    console.error('[whatsapp] avvio fallito:', e.message);
  }
}

// Invio testo. Lancia errore se non collegato o numero non valido.
// Baileys 7 gestisce internamente la mappatura numero↔LID: si invia SEMPRE
// al jid telefono (@s.whatsapp.net) — mandare diretto al @lid bypassa la
// sessione e il destinatario resta su 'in attesa del messaggio'.
// onWhatsApp serve solo a validare il numero e scaldare la mappatura LID.
export async function waInvia(telefono: string, testo: string): Promise<void> {
  if (!waAttivo()) throw new Error('WhatsApp non collegato (stato: ' + stato + ')');
  const jid = waJid(telefono);
  if (!jid) throw new Error('Numero non valido: ' + telefono);
  const [chk] = await sock.onWhatsApp(jid).catch(() => [null]);
  if (chk && chk.exists === false) throw new Error('Numero non registrato su WhatsApp');
  await sock.sendMessage(jid, { text: testo });
}

export async function waQrPng(): Promise<string> {
  return qrCorrente ? QRCode.toDataURL(qrCorrente, { width: 320, margin: 1 }) : '';
}

// Scollega il numero e ripulisce la sessione → al prossimo avvio serve nuovo QR.
export async function waDisconnetti(): Promise<void> {
  generazione++;                       // zittisce gli handler del socket corrente
  try { await sock?.logout(); } catch { /* già giù */ }
  try { sock?.end?.(); } catch { /* noop */ }
  sock = null;
  if (timerRiconn) clearTimeout(timerRiconn);
  try { fs.rmSync(AUTH_DIR, { recursive: true, force: true }); } catch { /* noop */ }
  stato = 'scollegato'; qrCorrente = '';
}

// Forza una riconnessione (dopo scollega → rigenera il QR per nuovo pairing).
export async function waRiavvia(): Promise<void> {
  generazione++;
  if (timerRiconn) clearTimeout(timerRiconn);
  try { sock?.end?.(); } catch { /* noop */ }
  sock = null; stato = 'avvio'; qrCorrente = ''; tentativo = 0;
  await connetti();
}

// Token link cartella: riusa quello del cliente se valido, altrimenti lo ruota.
export function assicuraTokenCartella(client: any): string {
  if (!client.accessToken || !client.accessTokenScade || client.accessTokenScade < new Date()) {
    client.accessToken = crypto.randomBytes(24).toString('hex');
    client.accessTokenScade = new Date(Date.now() + 30 * 24 * 3600 * 1000);
  }
  return client.accessToken;
}

// ── Messaggi automatici (conferma prenotazione, auguri) ──────────

const SITE = process.env.PUBLIC_SITE_URL || 'https://www.luxuryhairexperience.it';
const giornoIt = (d: Date) => d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long' });
const oraIt = (d: Date) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });

// Link magico alla cartella pubblica (con appuntamento evidenziato se passato).
const linkCartella = async (client: any, appId?: any): Promise<string> => {
  assicuraTokenCartella(client);
  await client.save();
  return `${SITE}/cartella?t=${client.accessToken}${appId ? `&a=${appId}` : ''}`;
};

// Conferma di prenotazione — affianca la mail del sito e copre le clienti
// senza email (la maggior parte lascia solo il telefono). Fire-and-forget:
// il chiamante non attende e gli errori restano solo nel log.
export async function waConfermaPrenotazione(client: any, app: any, servizio: string, operatore?: string): Promise<void> {
  try {
    if (!waAttivo() || !client?.phone) return;
    const link = await linkCartella(client, app?._id);
    const testo =
      `Ciao ${client.firstName}! ✂️ La tua prenotazione da *Luxury Hair Experience* è registrata\n\n` +
      `📅 ${giornoIt(new Date(app.data))} alle ${oraIt(new Date(app.data))}\n` +
      `💇 ${servizio}${operatore ? ` — con ${operatore}` : ''}` +
      (app.prezzo ? `\n💶 € ${(app.prezzo / 100).toFixed(2).replace('.', ',')}` : '') +
      `\n\nDa qui puoi confermare, avvisare di un ritardo o annullare (un tocco):\n${link}`;
    await waInvia(client.phone, testo);
    console.log(`[whatsapp] conferma prenotazione → ${client.firstName} ${client.lastName}`);
  } catch (e: any) {
    console.error(`[whatsapp] conferma fallita per ${client?.phone}:`, e.message);
  }
}

// Auguri + buono "piega gratuita" via WhatsApp — stesso regalo della mail
// di compleanno, ma arriva anche a chi non ha lasciato l'email.
export async function waAuguriCompleanno(client: any): Promise<boolean> {
  try {
    if (!waAttivo() || !client?.phone) return false;
    const link = await linkCartella(client);
    const testo =
      `Tantissimi auguri ${client.firstName}! 🎂✨\n` +
      `Lo staff di *Luxury Hair Experience* ti abbraccia!\n\n` +
      `Per festeggiare ti regaliamo una *PIEGA GRATUITA* 🎁\n` +
      `Codice buono: *${client.buonoCompleanno?.codice || '—'}*\n\n` +
      `Mostra il codice in cassa — vale entro il mese del tuo compleanno.\n` +
      `Lo trovi sempre nella tua cartella personale:\n${link}`;
    await waInvia(client.phone, testo);
    console.log(`[whatsapp] auguri+buono → ${client.firstName} ${client.lastName}`);
    return true;
  } catch (e: any) {
    console.error(`[whatsapp] auguri falliti per ${client?.phone}:`, e.message);
    return false;
  }
}
