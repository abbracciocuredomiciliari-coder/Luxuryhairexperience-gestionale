import { useTouchOp } from './TouchShell';

// Vendite touch — tessere listino + carrello (in costruzione, passo 3)
export default function TouchVendite() {
  const { op } = useTouchOp();
  return (
    <div className="touch-stub">
      <h2>◍ Vendite</h2>
      <p className="muted">Tessere listino, carrello e incasso — in costruzione.</p>
      <p className="muted">Le vendite saranno registrate a nome di: <b>{op.nome}</b></p>
    </div>
  );
}
