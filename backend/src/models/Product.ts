import mongoose from 'mongoose';

// Articolo boutique: catalogo, prezzo vendita e giacenza.
// Prezzi in centesimi per importi esatti.
const productSchema = new mongoose.Schema({
  nome: { type: String, required: true },
  // vendita = articolo boutique venduto al cliente · consumo = prodotto
  // parrucchiere usato in salone (scarico uso, mai in vendita)
  tipo: { type: String, enum: ['vendita', 'consumo'], default: 'vendita' },
  categoria: { type: String, default: 'Boutique' },
  codice: { type: String, default: '' },              // codice articolo fornitore (es. 010C02+)
  fornitore: { type: mongoose.Schema.Types.ObjectId, ref: 'Supplier' },
  descrizione: { type: String, default: '' },
  codiceBarra: { type: String },                    // EAN/UPC — assente = nessun codice (indice sparse)
  barcodes: { type: [String], default: [] },        // codici alternativi (es. EAN etichetta fornitore)
  prezzoCent: { type: Number, required: true, default: 0 },      // prezzo VENDITA cliente (sito+gestionale)
  prezzoAcquistoCent: { type: Number, default: 0 },               // costo negozio — solo interno, utile
  giacenza: { type: Number, default: 0 },
  giacenzaMinima: { type: Number, default: 0 },
  attivo: { type: Boolean, default: true },
  // Vendita online sul sito pubblico (/shop)
  vendibileOnline: { type: Boolean, default: false },
  immagine: {
    nome: { type: String, default: '' },
    tipo: { type: String, default: '' },
    dati: { type: String, default: '' },      // base64, max ~300KB
  },
  note: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now },
});

// Barcode univoco ma opzionale (sparse: i vuoti non collidono)
productSchema.index({ codiceBarra: 1 }, { unique: true, sparse: true });
productSchema.index({ barcodes: 1 });

export default mongoose.model('Product', productSchema);
