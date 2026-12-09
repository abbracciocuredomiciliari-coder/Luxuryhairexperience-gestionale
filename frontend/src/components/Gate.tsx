import { usePasskey } from '../context/Passkey';

// Avvolge una funzione protetta: senza passkey mostra il pannello con
// lucchetto; con la passkey mostra il contenuto normale.
export default function Gate({ children, label }: { children: React.ReactNode; label?: string }) {
  const { elev, chiedi } = usePasskey();
  if (elev) return <>{children}</>;
  return (
    <div className="mPanel" style={{ textAlign: 'center', padding: 48 }}>
      <div style={{ fontSize: 44, marginBottom: 10 }}>🔒</div>
      <h3 style={{ marginBottom: 6 }}>{label || 'Area riservata'}</h3>
      <p className="muted" style={{ maxWidth: 380, margin: '0 auto 18px' }}>
        Questa funzione è protetta dalla passkey. Solo chi la conosce può accedere.
      </p>
      <button className="btn" onClick={() => chiedi()}>Sblocca con passkey</button>
    </div>
  );
}
