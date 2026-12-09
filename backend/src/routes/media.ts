import { Router } from 'express';
import path from 'path';
import fs from 'fs';
import multer from 'multer';
import SiteMedia from '../models/SiteMedia';
import { requireAuth, requireAdmin, requireElevated } from '../middleware/auth';

const router = Router();
const MEDIA_DIR = path.join(__dirname, '..', '..', 'uploads', 'media');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

const IMG_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif']);
const VID_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v']);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, MEDIA_DIR),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const safeKey = String(req.params.key || 'media').replace(/[^a-zA-Z0-9_-]/g, '');
    cb(null, `${safeKey}-${Date.now()}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 60 * 1024 * 1024 }, // video hero/galleria possono essere pesanti
});

function kindOf(filename: string): 'image' | 'video' | null {
  const ext = path.extname(filename).toLowerCase();
  if (IMG_EXT.has(ext)) return 'image';
  if (VID_EXT.has(ext)) return 'video';
  return null;
}

// GET /api/media — tutte le posizioni personalizzate (area riservata)
router.get('/', requireAuth, requireElevated, async (_req, res) => {
  res.json(await SiteMedia.find({}).sort({ key: 1 }));
});

// PUT /api/media/:key — carica/sostituisce il file di una posizione.
// Campi multipart: file (obbligatorio), poster (opzionale), caption.
router.put('/:key', requireAuth, requireAdmin, requireElevated,
  upload.fields([{ name: 'file', maxCount: 1 }, { name: 'poster', maxCount: 1 }]),
  async (req, res) => {
    const key = String(req.params.key || '').replace(/[^a-zA-Z0-9_-]/g, '');
    if (!key) return res.status(400).json({ message: 'Chiave non valida' });
    const files = (req.files || {}) as Record<string, Express.Multer.File[]>;
    const file = files.file?.[0];
    const poster = files.poster?.[0];
    if (!file) return res.status(400).json({ message: 'File mancante' });
    const kind = kindOf(file.filename);
    if (!kind) { fs.unlink(file.path, () => {}); return res.status(400).json({ message: 'Formato non supportato (immagini o video)' }); }
    if (poster && kindOf(poster.filename) !== 'image') {
      fs.unlink(file.path, () => {}); fs.unlink(poster.path, () => {});
      return res.status(400).json({ message: 'Il poster deve essere un\'immagine' });
    }

    const old = await SiteMedia.findOne({ key });
    const doc = await SiteMedia.findOneAndUpdate(
      { key },
      {
        key, kind,
        url: `/uploads/media/${file.filename}`,
        poster: poster ? `/uploads/media/${poster.filename}` : old?.poster || '',
        caption: req.body.caption !== undefined ? String(req.body.caption) : (old?.caption || ''),
        nome: file.originalname,
        updatedAt: new Date(),
      },
      { new: true, upsert: true },
    );
    // Rimuovi il file precedente (non serve più)
    for (const u of [old?.url, poster ? old?.poster : ''].filter(Boolean) as string[]) {
      const fp = path.join(MEDIA_DIR, path.basename(u));
      if (fp.startsWith(MEDIA_DIR)) fs.unlink(fp, () => {});
    }
    res.json(doc);
  });

// PATCH /api/media/:key — solo didascalia, senza ricaricare il file
router.patch('/:key', requireAuth, requireAdmin, requireElevated, async (req, res) => {
  const doc = await SiteMedia.findOneAndUpdate(
    { key: req.params.key },
    { caption: String(req.body.caption || ''), updatedAt: new Date() },
    { new: true },
  );
  if (!doc) return res.status(404).json({ message: 'Posizione non trovata' });
  res.json(doc);
});

// DELETE /api/media/:key — ripristina il media di default del sito
router.delete('/:key', requireAuth, requireAdmin, requireElevated, async (req, res) => {
  const doc = await SiteMedia.findOneAndDelete({ key: req.params.key });
  if (!doc) return res.status(404).json({ message: 'Posizione non trovata' });
  for (const u of [doc.url, doc.poster].filter(Boolean) as string[]) {
    const fp = path.join(MEDIA_DIR, path.basename(u));
    if (fp.startsWith(MEDIA_DIR)) fs.unlink(fp, () => {});
  }
  res.json({ ok: true });
});

export default router;
