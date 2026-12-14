const mongoose = require('mongoose');
const Product = require('./dist/models/Product').default;
(async () => {
  await mongoose.connect(process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/luxury_gestionale');
  const P = 'Preventivo 1038752 del 13/12/2026';
  const articoli = [
    // Preventivo 1038752 — tipologia non scritta: descrizione = codice fornitore + colore
    { nome: 'Articolo GJD33297', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore GJD33297 — mix colori', codiceBarra: '33297', barcodes: ['GJD33297'], prezzoCent: 5990, prezzoAcquistoCent: 2550, giacenza: 2, note: P },
    { nome: 'Articolo 25166', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore 25166 — mix colori', codiceBarra: '25166', barcodes: ['25166F'], prezzoCent: 5990, prezzoAcquistoCent: 2550, giacenza: 4, note: P },
    { nome: 'Articolo FJD0024', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore FJD0024 — mix', codiceBarra: '0024', barcodes: ['FJD0024'], prezzoCent: 1790, prezzoAcquistoCent: 700, giacenza: 2, note: P },
    { nome: 'Articolo M2570', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore M2570 — blue', codiceBarra: '2570', barcodes: ['M2570'], prezzoCent: 3990, prezzoAcquistoCent: 1750, giacenza: 6, note: P },
    { nome: 'Articolo M2575', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore M2575 — mix colori', codiceBarra: '2575', barcodes: ['M2575'], prezzoCent: 3490, prezzoAcquistoCent: 1450, giacenza: 5, note: P },
    { nome: 'Articolo 065', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore 065 — mix colori', codiceBarra: '065', barcodes: ['065P'], prezzoCent: 1990, prezzoAcquistoCent: 800, giacenza: 5, note: P },
    { nome: 'Maglia MI198', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore MI198 () — maglia/top', codiceBarra: '198', barcodes: ['MI198'], prezzoCent: 1990, prezzoAcquistoCent: 850, giacenza: 6, note: P },
    { nome: 'Articolo M086', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore M086 — mix colori', codiceBarra: '086', barcodes: ['M086'], prezzoCent: 2690, prezzoAcquistoCent: 1100, giacenza: 6, note: P },
    { nome: 'Articolo W705N', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore W705N — nero', codiceBarra: '705', barcodes: ['W705N'], prezzoCent: 1090, prezzoAcquistoCent: 450, giacenza: 1, note: P },
    { nome: 'Pantalone ecopelle 1840', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore 1840 — pantalone pelle mix colori', codiceBarra: '1840', barcodes: ['1840'], prezzoCent: 1090, prezzoAcquistoCent: 450, giacenza: 4, note: P },
    { nome: 'Articolo N2787', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore N2787 — mix colori', codiceBarra: '2787', barcodes: ['N2787'], prezzoCent: 3990, prezzoAcquistoCent: 1600, giacenza: 6, note: P },
    { nome: 'Articolo P63221-1', categoria: 'Abbigliamento', descrizione: 'Cod. fornitore P63221-1 — mix colori', codiceBarra: '632211', barcodes: ['P63221-1', 'P63221'], prezzoCent: 5990, prezzoAcquistoCent: 2550, giacenza: 2, note: P },
    // Fattura Siastore 202603431 — giacche, senza codice fornitore: codici interni 8801/8802
    { nome: 'Giacca da donna 100% poliestere', categoria: 'Abbigliamento', descrizione: 'Fattura Siastore 202603431 — modello €35', codiceBarra: '8801', barcodes: [], prezzoCent: 7990, prezzoAcquistoCent: 3500, giacenza: 2, note: 'Fattura Siastore 202603431 del 13/12/2026' },
    { nome: 'Giacca da donna 100% poliestere', categoria: 'Abbigliamento', descrizione: 'Fattura Siastore 202603431 — modello €32', codiceBarra: '8802', barcodes: [], prezzoCent: 6990, prezzoAcquistoCent: 3200, giacenza: 1, note: 'Fattura Siastore 202603431 del 13/12/2026' },
    // Fattura Erika Moda 580/2026 — senza codici: interni 8901-8907
    { nome: 'Sciarpa', categoria: 'Accessori', descrizione: 'Sciarpa — modello €3,50', codiceBarra: '8901', barcodes: [], prezzoCent: 890, prezzoAcquistoCent: 350, giacenza: 12, note: 'Fattura Erika Moda 580/2026 del 13/12/2026' },
    { nome: 'Sciarpa', categoria: 'Accessori', descrizione: 'Sciarpa — modello €4,00', codiceBarra: '8902', barcodes: [], prezzoCent: 990, prezzoAcquistoCent: 400, giacenza: 12, note: 'Fattura Erika Moda 580/2026 del 13/12/2026' },
    { nome: 'Cappello', categoria: 'Accessori', descrizione: 'Cappello — modello €5,00', codiceBarra: '8903', barcodes: [], prezzoCent: 1290, prezzoAcquistoCent: 500, giacenza: 4, note: 'Fattura Erika Moda 580/2026 del 13/12/2026' },
    { nome: 'Guanti', categoria: 'Accessori', descrizione: 'Guanti — modello €4,50', codiceBarra: '8904', barcodes: [], prezzoCent: 1090, prezzoAcquistoCent: 450, giacenza: 6, note: 'Fattura Erika Moda 580/2026 del 13/12/2026' },
    { nome: 'Guanti', categoria: 'Accessori', descrizione: 'Guanti — modello €4,00', codiceBarra: '8905', barcodes: [], prezzoCent: 990, prezzoAcquistoCent: 400, giacenza: 8, note: 'Fattura Erika Moda 580/2026 del 13/12/2026' },
    { nome: 'Sciarpa', categoria: 'Accessori', descrizione: 'Sciarpa — modello €4,00 (seconda)', codiceBarra: '8906', barcodes: [], prezzoCent: 990, prezzoAcquistoCent: 400, giacenza: 2, note: 'Fattura Erika Moda 580/2026 del 13/12/2026' },
    { nome: 'Sciarpa', categoria: 'Accessori', descrizione: 'Sciarpa — modello €3,00', codiceBarra: '8907', barcodes: [], prezzoCent: 790, prezzoAcquistoCent: 300, giacenza: 1, note: 'Fattura Erika Moda 580/2026 del 13/12/2026' },
  ];
  for (const a of articoli) {
    const dup = await Product.findOne({ $or: [{ codiceBarra: a.codiceBarra }, { barcodes: a.codiceBarra }] });
    if (dup) { console.log(`SALTO ${a.codiceBarra} (${a.nome}): codice già usato da "${dup.nome}"`); continue; }
    const p = await Product.create(a);
    console.log(`OK ${p.codiceBarra} | ${p.nome} | ${p.descrizione} | vend €${(p.prezzoCent/100).toFixed(2)} | acq €${(p.prezzoAcquistoCent/100).toFixed(2)} | giac ${p.giacenza}`);
  }
  await mongoose.disconnect();
})();
