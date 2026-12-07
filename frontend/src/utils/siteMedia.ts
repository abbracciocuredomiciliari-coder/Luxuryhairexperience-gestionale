import { useEffect, useState } from 'react';
import api from '../api';

// Posizioni media del sito pubblico: ogni slot ha chiave stabile, tipo,
// etichetta, gruppo (sezione del sito) e contenuto di default.
// L'API /public/media restituisce le sostituzioni caricate dal gestionale:
// chiave assente → si usa il default; chiave presente → file caricato.
export interface MediaSlotDef {
  key: string;
  kind: 'image' | 'video';
  group: string;
  label: string;
  url: string;
  poster?: string;
  caption?: string;
}

export const MEDIA_SLOTS: MediaSlotDef[] = [
  // ── Hero (testata home) ──
  { key: 'hero_video', kind: 'video', group: 'Testata home', label: 'Video principale (triptych)', url: '/assets/luxury-montaggio.mp4', poster: '/assets/luxury-129870-foto-2.jpg' },
  { key: 'hero_poster', kind: 'image', group: 'Testata home', label: 'Sfondo poster', url: '/assets/luxury-129878-foto-2.jpg' },
  { key: 'hero_photo', kind: 'image', group: 'Testata home', label: 'Foto in evidenza', url: '/assets/luxury-129878-foto-2.jpg' },
  // ── Servizi ──
  { key: 'servizio_1', kind: 'image', group: 'Servizi', label: 'Taglio & styling', url: '/assets/luxury-129876-foto-1.jpg' },
  { key: 'servizio_2', kind: 'image', group: 'Servizi', label: 'Colore & luce', url: '/assets/luxury-129870-foto-2.jpg' },
  { key: 'servizio_3', kind: 'image', group: 'Servizi', label: 'Onde & movimento', url: '/assets/luxury-129878-foto-2.jpg' },
  // ── I nostri lavori ──
  { key: 'lavori_porta_video', kind: 'image', group: 'I nostri lavori', label: 'Anteprima "Guarda i video"', url: '/assets/luxury-129870.jpg' },
  { key: 'lavori_porta_foto', kind: 'image', group: 'I nostri lavori', label: 'Anteprima "Guarda le foto"', url: '/assets/luxury-129874-foto-1.jpg' },
  { key: 'gv_1', kind: 'video', group: 'Galleria · Video', label: 'Video 1 — Riflessi', url: '/assets/luxury-129870.mp4', poster: '/assets/luxury-129870.jpg', caption: 'Riflessi che conquistano.' },
  { key: 'gv_2', kind: 'video', group: 'Galleria · Video', label: 'Video 2 — Luce', url: '/assets/luxury-129874.mp4', poster: '/assets/luxury-129874.jpg', caption: 'Luce ai tuoi capelli.' },
  { key: 'gv_3', kind: 'video', group: 'Galleria · Video', label: 'Video 3 — Taglio', url: '/assets/luxury-129876.mp4', poster: '/assets/luxury-129876.jpg', caption: 'Il taglio che ti racconta.' },
  { key: 'gv_4', kind: 'video', group: 'Galleria · Video', label: 'Video 4 — Onde', url: '/assets/luxury-129878.mp4', poster: '/assets/luxury-129878.jpg', caption: 'Onde di luce.' },
  { key: 'gf_1', kind: 'image', group: 'Galleria · Foto', label: 'Foto 1 — Riflessi A', url: '/assets/luxury-129870-foto-1.jpg', caption: 'Riflessi che conquistano.' },
  { key: 'gf_2', kind: 'image', group: 'Galleria · Foto', label: 'Foto 2 — Riflessi B', url: '/assets/luxury-129870-foto-2.jpg', caption: 'Riflessi che conquistano.' },
  { key: 'gf_3', kind: 'image', group: 'Galleria · Foto', label: 'Foto 3 — Luce A', url: '/assets/luxury-129874-foto-1.jpg', caption: 'Luce ai tuoi capelli.' },
  { key: 'gf_4', kind: 'image', group: 'Galleria · Foto', label: 'Foto 4 — Luce B', url: '/assets/luxury-129874-foto-2.jpg', caption: 'Luce ai tuoi capelli.' },
  { key: 'gf_5', kind: 'image', group: 'Galleria · Foto', label: 'Foto 5 — Taglio A', url: '/assets/luxury-129876-foto-1.jpg', caption: 'Il taglio che ti racconta.' },
  { key: 'gf_6', kind: 'image', group: 'Galleria · Foto', label: 'Foto 6 — Taglio B', url: '/assets/luxury-129876-foto-2.jpg', caption: 'Il taglio che ti racconta.' },
  { key: 'gf_7', kind: 'image', group: 'Galleria · Foto', label: 'Foto 7 — Onde A', url: '/assets/luxury-129878-foto-1.jpg', caption: 'Onde di luce.' },
  { key: 'gf_8', kind: 'image', group: 'Galleria · Foto', label: 'Foto 8 — Onde B', url: '/assets/luxury-129878-foto-2.jpg', caption: 'Onde di luce.' },
  // ── Armocromia ──
  { key: 'armocromia', kind: 'image', group: 'Armocromia', label: 'Foto sezione colore', url: '/assets/luxury-129870-foto-2.jpg' },
  // ── La nostra squadra ──
  { key: 'squadra_gruppo', kind: 'image', group: 'La nostra squadra', label: 'Foto di gruppo (tutta la squadra insieme)', url: '' },
];

export interface MediaOverride { kind: 'image' | 'video'; url: string; poster?: string; caption?: string }
export type MediaMap = Record<string, MediaOverride>;

export function useSiteMedia() {
  const [ov, setOv] = useState<MediaMap>({});
  useEffect(() => { api.get('/public/media').then(r => setOv(r.data || {})).catch(() => {}); }, []);
  const slot = (key: string): MediaSlotDef & MediaOverride => {
    const d = MEDIA_SLOTS.find(s => s.key === key)!;
    const o = ov[key];
    return o ? { ...d, ...o, url: o.url || d.url, poster: o.poster ?? d.poster, caption: o.caption ?? d.caption } : d;
  };
  return { slot, overrides: ov };
}

// /uploads è proxato a quello dell'API (vite.config): gli URL restano relativi.
// Se il sito verrà servito da un dominio diverso dall'API, basta cambiare qui.
const API_ORIGIN = (import.meta as any).env?.VITE_API_ORIGIN || '';
export const mediaSrc = (url?: string) => (url && url.startsWith('/uploads') ? `${API_ORIGIN}${url}` : url || '');
