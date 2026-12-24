import { Router } from 'express';
import { requirePower } from '../middleware/auth';
import { waStato, waQrPng, waInvia, waDisconnetti, waRiavvia, waJid } from '../services/whatsapp';
import { giroPromemorie } from '../jobs/promemorie';

const router = Router();
// Gestione del ponte: solo master (come Operatori/Sicurezza)
router.use(requirePower('master'));

// GET /api/whatsapp/stato — stato ponte + QR da scansionare (data-url PNG)
router.get('/stato', async (_req, res) => {
  res.json({ ...waStato(), qrPng: await waQrPng() });
});

// POST /api/whatsapp/test — messaggio di prova a un numero (testo opzionale)
router.post('/test', async (req, res) => {
  const { numero, testo } = req.body || {};
  if (!waJid(numero)) return res.status(400).json({ message: 'Numero non valido' });
  try {
    await waInvia(numero, testo || '✂️ Luxury Hair Experience — test del ponte WhatsApp. I promemoria appuntamento sono attivi.');
    res.json({ message: 'Messaggio di test inviato' });
  } catch (e: any) {
    res.status(502).json({ message: e.message || 'Invio fallito' });
  }
});

// POST /api/whatsapp/promemorie-ora — esegue subito il giro promemorie (test)
router.post('/promemorie-ora', async (_req, res) => {
  res.json(await giroPromemorie());
});

// POST /api/whatsapp/riavvia — riconnette il socket; dopo 'scollega' rigenera il QR
router.post('/riavvia', async (_req, res) => {
  await waRiavvia();
  res.json({ message: 'Riconnessione avviata' });
});

// POST /api/whatsapp/scollega — revoca il dispositivo e cancella la sessione
router.post('/scollega', async (_req, res) => {
  await waDisconnetti();
  res.json({ message: 'Numero scollegato — alla riconnessione servirà un nuovo QR' });
});

export default router;
