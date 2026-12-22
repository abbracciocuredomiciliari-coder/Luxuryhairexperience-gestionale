import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret';

export interface AuthRequest extends Request {
  userId?: string;
  userRole?: string;
  clientId?: string;
  op?: { id: string; nome: string; permessi: string[]; cc?: string[] } | null;
}

// Token interni (admin/staff)
export function requireAuth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ message: 'Token mancante' });
  try {
    const payload = jwt.verify(token, JWT_SECRET) as any;
    if (payload.type === 'client') return res.status(403).json({ message: 'Accesso riservato allo staff' });
    req.userId = payload.sub;
    req.userRole = payload.role;
    next();
  } catch {
    return res.status(401).json({ message: 'Token non valido' });
  }
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction) {
  if (req.userRole !== 'admin') return res.status(403).json({ message: 'Solo admin' });
  next();
}

// Ruoli ammessi: admin accede sempre; gli altri solo se nella lista.
export function requireRole(...roles: string[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (req.userRole === 'admin' || roles.includes(req.userRole || '')) return next();
    return res.status(403).json({ message: 'Ruolo non autorizzato' });
  };
}

// ── Passkey funzioni protette ──────────────────────────────────────────────
// Il gestionale resta aperto con l'utente admin unico: le funzioni riservate
// (prezzi, scorte, cassa, report, contatti clienti) richiedono uno "sblocco"
// con passkey → token JWT elevato inviato come header x-elevation (8h).
// passkeyVersion nel DB invalida tutti gli sblocchi quando la passkey cambia.
import SalonConfig from '../models/SalonConfig';

let pvCache = { pv: 0, ts: 0, configurata: true };
export const invalidatePvCache = () => { pvCache.ts = 0; };

async function passkeyState() {
  if (Date.now() - pvCache.ts < 20_000) return pvCache;
  const cfg = await SalonConfig.findOne().lean();
  pvCache = { pv: cfg?.passkeyVersion || 1, ts: Date.now(), configurata: !!cfg?.passkeyHash };
  return pvCache;
}

async function checkElev(req: Request): Promise<boolean> {
  const st = await passkeyState();
  if (!st.configurata) return true; // passkey non ancora impostata → tutto aperto
  const t = String(req.headers['x-elevation'] || '');
  try {
    const p = jwt.verify(t, JWT_SECRET) as any;
    return p.type === 'elev' && p.pv === st.pv;
  } catch { return false; }
}

// Dopo requireAuth: blocca con 403 se la funzione richiede la passkey
export async function requireElevated(req: AuthRequest, res: Response, next: NextFunction) {
  if (await checkElev(req)) return next();
  return res.status(403).json({ message: 'Funzione protetta da passkey', locked: true });
}

// Per endpoint che restano aperti ma mascherano dati sensibili (contatti)
export function isElevated(req: Request) { return checkElev(req); }

// ── Operatore cassa touch: token personale (header x-operator) ──────────────
// Il PIN personale (assegnato dal titolare) identifica l'operatore → JWT con
// permessi valido un turno (12h). 'master' nei permessi = nessun limite.
// I lucchetti stealth (cassa completa, vendite da battere) restano SOLO
// elevazione passkey: nessun token operatore li apre.
export const signOp = (op: { _id: any; nome: string; permessi?: string[]; condividiClienti?: any[] }) =>
  jwt.sign({ type: 'op', opId: String(op._id), nome: op.nome, permessi: op.permessi || [], cc: (op.condividiClienti || []).map(String) }, JWT_SECRET, { expiresIn: '12h' });

// Legge l'eventuale token operatore senza bloccare: popola req.op
export function opAttivo(req: AuthRequest) {
  if (req.op !== undefined) return req.op;
  req.op = null;
  const t = String(req.headers['x-operator'] || '');
  if (t) {
    try {
      const p = jwt.verify(t, JWT_SECRET) as any;
      if (p.type === 'op' && p.opId) req.op = { id: String(p.opId), nome: String(p.nome || ''), permessi: p.permessi || [], cc: p.cc || [] };
    } catch { /* token op scaduto o non valido */ }
  }
  return req.op;
}

// Se un operatore è identificato (token PIN personale) valgono i SUOI permessi:
// 'master' = nessun limite, altrimenti serve la spunta specifica — anche sulla
// postazione gestionale. Senza operatore: admin (titolare) passa, poi lo
// sblocco passkey, altrimenti 403.
export function requirePower(perm: string) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const op = opAttivo(req);
    if (op) {
      if (op.permessi.includes('master') || op.permessi.includes(perm)) return next();
      return res.status(403).json({ message: 'Funzione non autorizzata per questo operatore', opDenied: true });
    }
    // Token operatore presente ma scaduto/non valido: NON ricade su admin —
    // l'operatore deve ri-identificarsi col PIN.
    if (req.headers['x-operator']) {
      return res.status(403).json({ message: 'Sessione operatore scaduta — reinserisci il PIN', opDenied: true, opExpired: true });
    }
    if (req.userRole === 'admin') return next();
    if (await checkElev(req)) return next();
    return res.status(403).json({ message: 'Funzione non autorizzata per questo operatore', opDenied: true });
  };
}

// Come requirePower ma basta UNA delle spunte (es. 'vendita' o 'rt_emetti'
// per accodare scontrini alla RT — chi incassa emette, chi ha rt_emetti ristampa).
export function requireAnyPower(...perms: string[]) {
  return async (req: AuthRequest, res: Response, next: NextFunction) => {
    const op = opAttivo(req);
    if (op) {
      if (op.permessi.includes('master') || perms.some(p => op.permessi.includes(p))) return next();
      return res.status(403).json({ message: 'Funzione non autorizzata per questo operatore', opDenied: true });
    }
    if (req.headers['x-operator']) {
      return res.status(403).json({ message: 'Sessione operatore scaduta — reinserisci il PIN', opDenied: true, opExpired: true });
    }
    if (req.userRole === 'admin') return next();
    if (await checkElev(req)) return next();
    return res.status(403).json({ message: 'Funzione non autorizzata per questo operatore', opDenied: true });
  };
}

// Token clienti (link magico cartella) — solo accesso alla propria cartella
export function requireClient(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) return res.status(401).json({ message: 'Link di accesso mancante' });
  try {
    const payload = jwt.verify(token, JWT_SECRET) as any;
    if (payload.type !== 'client') return res.status(403).json({ message: 'Token non valido' });
    req.clientId = payload.sub;
    next();
  } catch {
    return res.status(401).json({ message: 'Link scaduto o non valido' });
  }
}

export const signUser = (id: string, role: string) =>
  jwt.sign({ sub: id, role }, JWT_SECRET, { expiresIn: '24h' });

export const signClient = (clientId: string) =>
  jwt.sign({ sub: clientId, type: 'client' }, JWT_SECRET, { expiresIn: '30d' });
