import { Response, NextFunction } from 'express';
import AuditLog from '../models/AuditLog';
import { AuthRequest, opAttivo } from './auth';

// ── Registro movimentazioni credenziali ────────────────────────────────────
// Traccia OGNI chiamata API fatta da operatore identificato (token PIN) o dal
// titolare (sessione gestionale admin): cosa ha fatto, consultato o tentato.
// Mai dati sensibili: pin, password, token, segreti e payload grandi vengono
// mascherati/troncati prima di finire nel registro.

// Endpoint ignorati: polling automatico e traffico macchina (ponte stampante,
// sito pubblico, notifiche) — non sono azioni di una persona.
const SKIP_PREFIX = ['/api/notifications', '/api/printer/next', '/api/printer/agent', '/api/public', '/api/printer/jobs'];

const SEZIONI: Record<string, string> = {
  auth: 'Accessi', operators: 'Operatori', clients: 'Clienti', appointments: 'Agenda',
  products: 'Articoli', sales: 'Vendite', cash: 'Cassa', printer: 'Stampante RT',
  orders: 'Ordini', suppliers: 'Fornitori', services: 'Listino', stats: 'Statistiche',
  commercialista: 'Commercialista', cards: 'Card', salon: 'Impostazioni',
  passkey: 'Sblocco passkey', media: 'Media sito', backup: 'Backup', lux: 'Assistente',
  consultations: 'Consulenze', movimentazioni: 'Registro movimenti', whatsapp: 'WhatsApp',
  barcodes: 'Codici a barre',
};

const VERBO: Record<string, string> = {
  GET: 'ha consultato', POST: 'ha eseguito in', PUT: 'ha modificato', PATCH: 'ha modificato', DELETE: 'ha eliminato da',
};

// Azioni parlanti per gli endpoint chiave
const AZIONI: [RegExp, string][] = [
  [/^POST \/api\/auth\/login/, 'ha fatto login al gestionale'],
  [/^POST \/api\/operators\/identify/, 'si è identificato col PIN'],
  [/^POST \/api\/passkey\//, 'ha tentato lo sblocco passkey'],
  [/^POST \/api\/sales\/[^/]+\/storno/, 'ha stornato una vendita'],
  [/^PATCH \/api\/sales\/[^/]+\/metodo/, 'ha cambiato il metodo di incasso'],
  [/^POST \/api\/printer\/enqueue/, 'ha accodato uno scontrino alla RT'],
  [/^POST \/api\/printer\/annullo/, 'ha chiesto il VOID fiscale'],
  [/^POST \/api\/printer\/cortesia/, 'ha stampato uno scontrino di cortesia'],
  [/^POST \/api\/printer\/chiusura/, 'ha chiesto lettura/chiusura fiscale'],
  [/^POST \/api\/products\/[^/]+\/uso/, 'ha scaricato un prodotto (uso salone)'],
  [/^POST \/api\/products\/[^/]+\/carico/, 'ha caricato merce a magazzino'],
  [/^DELETE \/api\/appointments/, 'ha annullato un appuntamento'],
  [/^POST \/api\/clients/, 'ha creato/modificato una cliente'],
  [/^POST \/api\/cash/, 'ha registrato un movimento di cassa'],
];

const RISERVATE = /pin|pass|token|secret|hash|jwt|dati|immagine|foto|authorization|elevation|cookie/i;

const pulisci = (o: any, depth = 0): any => {
  if (o == null || depth > 3) return o;
  if (Array.isArray(o)) return o.slice(0, 8).map(x => pulisci(x, depth + 1));
  if (typeof o === 'object') {
    const out: any = {};
    for (const [k, v] of Object.entries(o)) out[k] = RISERVATE.test(k) ? '***' : pulisci(v, depth + 1);
    return out;
  }
  if (typeof o === 'string' && o.length > 120) return o.slice(0, 120) + '…';
  return o;
};

export function auditMovimenti(req: AuthRequest, res: Response, next: NextFunction) {
  const full = '/api' + req.path;
  if (req.method === 'OPTIONS' || req.method === 'HEAD' || SKIP_PREFIX.some(p => full.startsWith(p))) return next();

  // Al login PIN il token non c'è ancora: il nome lo prendo dalla risposta
  let nomeDaLogin: string | null = null;
  if (req.method === 'POST' && (req.path === '/operators/identify' || req.path === '/auth/login')) {
    const orig = res.json.bind(res);
    res.json = (body: any) => {
      nomeDaLogin = body?.op?.nome || body?.user?.nome || body?.user?.name || null;
      return orig(body);
    };
  }

  res.on('finish', () => {
    try {
      const op = opAttivo(req);
      const operatore = nomeDaLogin || op?.nome || (req.userRole === 'admin' ? 'TITOLARE' : 'non identificato');
      const origine = op || nomeDaLogin ? 'touch' : 'gestionale';
      const chiave = `${req.method} ${full}`;
      const spec = AZIONI.find(([re]) => re.test(chiave));
      const sezione = SEZIONI[full.split('/')[2]] || full.split('/')[2] || 'API';
      const azione = spec ? spec[1] : `${VERBO[req.method] || req.method} ${sezione}`;
      let dettagli = '';
      try {
        const parti: any = {};
        if (req.body && Object.keys(req.body).length) parti.body = pulisci(req.body);
        if (req.query && Object.keys(req.query).length) parti.query = pulisci(req.query);
        if (Object.keys(parti).length) dettagli = JSON.stringify(parti).slice(0, 400);
      } catch { /* noop */ }
      AuditLog.create({
        operatore, origine, metodo: req.method, path: full.slice(0, 200), azione,
        dettagli, esito: res.statusCode, ip: String(req.ip || ''),
      }).catch(() => {});
    } catch { /* il log non deve mai bloccare la risposta */ }
  });
  next();
}
