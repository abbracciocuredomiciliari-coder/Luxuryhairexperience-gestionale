import nodemailer from 'nodemailer';

// Invio email transazionali. Configurazione via .env:
//   SMTP_HOST, SMTP_PORT (default 465 = SSL, 587 = STARTTLS), SMTP_USER, SMTP_PASS
//   SMTP_FROM  mittente mostrato ai clienti (default = SMTP_USER)
//   NOTIFY_EMAIL  casella del salone che riceve le notifiche (default = SMTP_FROM)
// Se SMTP non è configurato le mail vengono saltate (log in console) — il sito resta funzionante.

const HOST = process.env.SMTP_HOST || '';
const PORT = Number(process.env.SMTP_PORT || 465);
const USER = process.env.SMTP_USER || '';
const PASS = process.env.SMTP_PASS || '';
const FROM = process.env.SMTP_FROM || USER;
const NOTIFY = process.env.NOTIFY_EMAIL || FROM;
const SITE = process.env.PUBLIC_SITE_URL || 'https://www.luxuryhairexperience.it';

let transporter: nodemailer.Transporter | null = null;
if (HOST && USER && PASS) {
  transporter = nodemailer.createTransport({
    host: HOST, port: PORT, secure: PORT === 465,
    auth: { user: USER, pass: PASS },
    connectionTimeout: 10000,
  });
} else {
  console.log('[mailer] SMTP non configurato — email disabilitate');
}

export const mailAttiva = () => !!transporter;

const invia = async (to: string, subject: string, html: string) => {
  if (!transporter || !to) return;
  try {
    await transporter.sendMail({ from: `"Luxury Hair Experience" <${FROM}>`, to, subject, html });
    console.log(`[mailer] → ${to}: ${subject}`);
  } catch (e: any) {
    console.error(`[mailer] errore invio a ${to}:`, e.message);
  }
};

const euro = (c: number) => `€ ${(c / 100).toFixed(2).replace('.', ',')}`;
const dataIt = (d: Date) => d.toLocaleDateString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const oraIt = (d: Date) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const esc = (s: string) => String(s || '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]!));

const cornice = (titolo: string, corpo: string) => `
<div style="font-family:Georgia,serif;max-width:560px;margin:0 auto;border:1px solid #e5d9c8;border-radius:12px;overflow:hidden">
  <div style="background:#1d1712;color:#e8d5b0;padding:20px 28px">
    <div style="font-size:11px;letter-spacing:3px">LUXURY</div>
    <div style="font-size:20px;letter-spacing:1px">HAIR EXPERIENCE</div>
  </div>
  <div style="padding:26px 28px;color:#3a2f24;font-size:15px;line-height:1.55">
    <h2 style="font-size:19px;margin:0 0 14px">${titolo}</h2>
    ${corpo}
    <p style="margin-top:26px;font-size:12px;color:#8a7c67">Luxury Hair Experience — <a href="${SITE}" style="color:#8a7c67">${SITE.replace(/^https?:\/\//, '')}</a></p>
  </div>
</div>`;

// ── Prenotazioni ─────────────────────────────────────────────────

export const mailPrenCliente = (p: { to: string; nome: string; servizio: string; operatore: string; data: Date; fine: Date; prezzoCent?: number; linkCartella: string }) =>
  invia(p.to, `Prenotazione confermata — ${p.servizio} ${dataIt(p.data)}`, cornice(
    `Ciao ${esc(p.nome)}, la tua prenotazione è confermata`,
    `<table style="border-collapse:collapse;width:100%">
      <tr><td style="padding:6px 0;color:#8a7c67;width:110px">Servizio</td><td><b>${esc(p.servizio)}</b></td></tr>
      <tr><td style="padding:6px 0;color:#8a7c67">Giorno</td><td>${dataIt(p.data)}</td></tr>
      <tr><td style="padding:6px 0;color:#8a7c67">Orario</td><td>dalle ${oraIt(p.data)} alle ${oraIt(p.fine)}</td></tr>
      <tr><td style="padding:6px 0;color:#8a7c67">Operatore</td><td>${esc(p.operatore)}</td></tr>
      ${p.prezzoCent ? `<tr><td style="padding:6px 0;color:#8a7c67">Prezzo</td><td>${euro(p.prezzoCent)}</td></tr>` : ''}
    </table>
    <p style="margin-top:18px"><a href="${p.linkCartella}" style="background:#1d1712;color:#e8d5b0;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block">La mia cartella</a></p>
    <p style="font-size:13px;color:#8a7c67">Dal link puoi vedere appuntamenti e ordini e annullare se necessario.</p>`));

export const mailPrenSalone = (p: { cliente: string; email: string; telefono?: string; servizio: string; operatore: string; data: Date; fine: Date }) =>
  invia(NOTIFY, `Nuova prenotazione sito — ${dataIt(p.data)} ${oraIt(p.data)}`, cornice(
    'Nuova prenotazione dal sito',
    `<table style="border-collapse:collapse;width:100%">
      <tr><td style="padding:6px 0;color:#8a7c67;width:110px">Cliente</td><td><b>${esc(p.cliente)}</b></td></tr>
      <tr><td style="padding:6px 0;color:#8a7c67">Contatti</td><td>${esc(p.email)}${p.telefono ? ` · ${esc(p.telefono)}` : ''}</td></tr>
      <tr><td style="padding:6px 0;color:#8a7c67">Servizio</td><td>${esc(p.servizio)}</td></tr>
      <tr><td style="padding:6px 0;color:#8a7c67">Quando</td><td>${dataIt(p.data)} ${oraIt(p.data)}–${oraIt(p.fine)}</td></tr>
      <tr><td style="padding:6px 0;color:#8a7c67">Operatore</td><td>${esc(p.operatore)}</td></tr>
    </table>`));

// ── Ordini shop ──────────────────────────────────────────────────

interface RigaMail { descrizione: string; quantita: number; prezzoCent: number }
const righeHtml = (righe: RigaMail[]) =>
  `<table style="border-collapse:collapse;width:100%">${righe.map(r =>
    `<tr><td style="padding:5px 0;border-bottom:1px solid #efe6d8">${esc(r.descrizione)}</td>
     <td style="padding:5px 0;border-bottom:1px solid #efe6d8;text-align:right;white-space:nowrap">${r.quantita} × ${euro(r.prezzoCent)}</td></tr>`).join('')}
  </table>`;

export const mailOrdCliente = (p: { to: string; nome: string; numero: number; righe: RigaMail[]; totaleCent: number; consegna: string; indirizzo?: string; linkCartella?: string }) =>
  invia(p.to, `Ordine n. ${p.numero} ricevuto — Luxury Hair Experience`, cornice(
    `Grazie ${esc(p.nome)}, il tuo ordine n. ${p.numero} è registrato`,
    `${righeHtml(p.righe)}
    <p style="text-align:right;font-size:16px"><b>Totale ${euro(p.totaleCent)}</b></p>
    <p>${p.consegna === 'domicilio'
      ? `Consegna a domicilio${p.indirizzo ? ` — <b>${esc(p.indirizzo)}</b>` : ''}. Ti contatteremo per concordare la consegna.`
      : 'Ritiro in salone. Ti avviseremo quando l\'ordine è pronto.'}</p>
    ${p.linkCartella ? `<p style="margin-top:16px"><a href="${p.linkCartella}" style="background:#1d1712;color:#e8d5b0;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block">La mia cartella</a></p>` : ''}
    <p style="font-size:13px;color:#8a7c67">Pagamento al ritiro o alla consegna. Conserva il numero ordine: con la tua email puoi verificarne lo stato dallo shop.</p>`));

export const mailOrdSalone = (p: { numero: number; cliente: string; email: string; telefono?: string; righe: RigaMail[]; totaleCent: number; consegna: string; indirizzo?: string; note?: string }) =>
  invia(NOTIFY, `Nuovo ordine sito n. ${p.numero} — ${euro(p.totaleCent)}`, cornice(
    `Nuovo ordine online n. ${p.numero}`,
    `<table style="border-collapse:collapse;width:100%">
      <tr><td style="padding:6px 0;color:#8a7c67;width:110px">Cliente</td><td><b>${esc(p.cliente)}</b></td></tr>
      <tr><td style="padding:6px 0;color:#8a7c67">Contatti</td><td>${esc(p.email)}${p.telefono ? ` · ${esc(p.telefono)}` : ''}</td></tr>
      <tr><td style="padding:6px 0;color:#8a7c67">Consegna</td><td><b>${p.consegna === 'domicilio' ? `DOMICILIO${p.indirizzo ? ` — ${esc(p.indirizzo)}` : ''}` : 'Ritiro in salone'}</b></td></tr>
    </table>
    <div style="margin-top:12px">${righeHtml(p.righe)}</div>
    <p style="text-align:right;font-size:16px"><b>Totale ${euro(p.totaleCent)}</b></p>
    ${p.note ? `<p style="font-size:13px;color:#8a7c67">Note: ${esc(p.note)}</p>` : ''}`));

// ── Auguri di compleanno ─────────────────────────────────────────
// Buono piega gratuita: la cliente lo mostra in cassa, il personale lo spunta
// come utilizzato sulla cartella. Valido entro il mese del compleanno.
export const mailAuguriCompleanno = (p: { to: string; nome: string; codice: string }) =>
  invia(p.to, `🎂 Buon compleanno ${p.nome}! Una piega in regalo per te — Luxury Hair Experience`, cornice(
    `Tantissimi auguri ${esc(p.nome)}! 🎉`,
    `<p>Per festeggiare il tuo compleanno ti regaliamo <b>una piega gratuita</b> in salone:</p>
    <div style="background:linear-gradient(135deg,#6f1146,#a02868);border:2px solid #d4af37;border-radius:14px;padding:18px 24px;text-align:center;margin:18px 0">
      <div style="font-size:12px;letter-spacing:2px;color:#f0c75e">IL TUO BUONO REGALO</div>
      <div style="font-family:Georgia,serif;font-size:22px;color:#fdf6e7;margin:8px 0">PIEGA GRATUITA</div>
      <div style="font-size:24px;font-weight:bold;color:#f0c75e;letter-spacing:1px">${esc(p.codice)}</div>
    </div>
    <p style="font-size:13px">Mostra questo codice in cassa — valido <b>entro il mese del tuo compleanno</b>.<br>
    Prenota la tua piega su <a href="${SITE}/prenota" style="color:#7d1d4e">${SITE.replace(/^https?:\/\//, '')}/prenota</a> o al 351 417 5117.</p>
    <p style="font-size:13px;color:#8a7c67">Con affetto,<br>lo staff di Luxury Hair Experience ✂️</p>`));

// ── Buono spesa da reso/cambio ────────────────────────────────────
export const mailBuonoNegozio = (p: { to: string; nome: string; codice: string; importoCent: number; descrizione?: string }) =>
  invia(p.to, `Il tuo buono di ${euro(p.importoCent)} — Luxury Hair Experience`, cornice(
    `Ecco il tuo buono spesa${p.nome ? `, ${esc(p.nome)}` : ''}`,
    `<p>Per il reso di <b>${esc(p.descrizione || 'un articolo')}</b> ti abbiamo emesso un credito da spendere in negozio:</p>
    <div style="background:linear-gradient(135deg,#6f1146,#a02868);border:2px solid #d4af37;border-radius:14px;padding:18px 24px;text-align:center;margin:18px 0">
      <div style="font-size:12px;letter-spacing:2px;color:#f0c75e">BUONO SPESA</div>
      <div style="font-family:Georgia,serif;font-size:22px;color:#fdf6e7;margin:8px 0">${euro(p.importoCent)}</div>
      <div style="font-size:24px;font-weight:bold;color:#f0c75e;letter-spacing:1px">${esc(p.codice)}</div>
    </div>
    <p style="font-size:13px">Mostra il codice in cassa su <b>abbigliamento e servizi</b> — vale anche solo in parte: quello che non usi resta sul buono per la prossima volta.<br>
    Prenota su <a href="${SITE}/prenota" style="color:#7d1d4e">${SITE.replace(/^https?:\/\//, '')}/prenota</a> o al 351 417 5117.</p>
    <p style="font-size:13px;color:#8a7c67">Ti aspettiamo,<br>lo staff di Luxury Hair Experience ✂️</p>`));

// ── Accesso cartella ─────────────────────────────────────────────

export const mailLinkCartella = (to: string, nome: string, link: string) =>
  invia(to, 'Il tuo link personale — Luxury Hair Experience', cornice(
    `Ciao ${esc(nome)},`,
    `<p>Ecco il tuo link riservato per accedere alla cartella personale (appuntamenti, ordini, armocromia):</p>
    <p style="margin-top:18px"><a href="${link}" style="background:#1d1712;color:#e8d5b0;padding:10px 20px;border-radius:8px;text-decoration:none;display:inline-block">Apri la mia cartella</a></p>
    <p style="font-size:13px;color:#8a7c67">Il link è personale e vale 30 giorni — non condividerlo.</p>`));
