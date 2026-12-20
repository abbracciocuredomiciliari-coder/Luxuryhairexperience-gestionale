import { useTouchOp } from './TouchShell';

// Cassa touch — movimenti, entrata/uscita, chiusura (in costruzione, passo 4)
export default function TouchCassa() {
  const { op } = useTouchOp();
  return (
    <div className="touch-stub">
      <h2>▤ Cassa</h2>
      <p className="muted">Quadro cassa, entrata/uscita e chiusura — in costruzione.</p>
      <p className="muted">I movimenti saranno registrati a nome di: <b>{op.nome}</b></p>
    </div>
  );
}
