import mongoose from 'mongoose';

// Listino servizi prenotabili (il cliente li sceglie dal sito).
const serviceSchema = new mongoose.Schema({
  nome: { type: String, required: true },
  categoria: { type: String, default: 'Capelli' },
  reparto: { type: String, enum: ['parrucchiere', 'estetica', 'unghie', 'abbigliamento', 'altro'], default: 'parrucchiere' },
  durataMinuti: { type: Number, required: true, default: 60 },
  prezzo: { type: Number, required: true, default: 0 },
  prezzoDa: { type: Boolean, default: false },       // prezzo indicativo "da €X" (valutato in salone)
  descrizione: { type: String, default: '' },
  attivo: { type: Boolean, default: true },
  interno: { type: Boolean, default: false },      // servizi di sistema (es. Prenotazione libera): mai in listino
  ordine: { type: Number, default: 0 },
  createdAt: { type: Date, default: Date.now },
});

export default mongoose.model('Service', serviceSchema);
