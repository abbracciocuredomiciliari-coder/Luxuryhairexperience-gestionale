import mongoose from 'mongoose';

// Posizione media del sito pubblico: chiave stabile (es. 'hero_video',
// 'gv_1', 'servizio_2') → file caricato. Il frontend unisce questi valori
// ai contenuti di default: chiave assente = media originale.
const siteMediaSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, index: true },
  kind: { type: String, enum: ['image', 'video'], required: true },
  url: { type: String, required: true },         // /uploads/media/<file>
  poster: { type: String, default: '' },          // opzionale, per i video
  caption: { type: String, default: '' },
  nome: { type: String, default: '' },            // nome file originale
  updatedAt: { type: Date, default: Date.now },
});

export default mongoose.model('SiteMedia', siteMediaSchema);
