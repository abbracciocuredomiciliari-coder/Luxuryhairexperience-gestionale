import { Link, useNavigate } from 'react-router-dom';
import CallFab from './CallFab';

const VOCI: { to: string; label: string; key: string }[] = [
  { to: '/', label: 'Home', key: 'home' },
  { to: '/prenota', label: 'Prenota', key: 'prenota' },
  { to: '/shop', label: 'Shop', key: 'shop' },
  { to: '/cartella', label: 'La mia cartella', key: 'cartella' },
];

export default function SiteHeader({ attivo }: { attivo: string }) {
  const nav = useNavigate();
  return (
    <header className="site-header">
      <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
        <button type="button" aria-label="Torna indietro"
          onClick={() => ((window.history.state?.idx ?? 0) > 0 ? nav(-1) : nav('/'))}
          style={{ background: 'none', border: 0, color: 'inherit', fontSize: 18, cursor: 'pointer', padding: '4px 6px' }}>←</button>
        <Link to="/" className="logo" style={{ textDecoration: 'none' }}>LUXURY HAIR EXPERIENCE</Link>
      </div>
      <nav className="site-nav">
        {VOCI.map(v => <Link key={v.key} to={v.to} className={v.key === attivo ? 'on' : ''}>{v.label}</Link>)}
        <Link to="/gestionale/login" style={{ fontSize: 11, color: '#a8c7b8' }}>Area riservata</Link>
      </nav>
      <CallFab />
    </header>
  );
}
