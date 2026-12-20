import { useTouchOp } from './TouchShell';

// Appuntamenti touch — colonna per operatore (in costruzione, passo 2)
export default function TouchAppuntamenti() {
  const { op } = useTouchOp();
  return (
    <div className="touch-stub">
      <h2>◷ Appuntamenti</h2>
      <p className="muted">Agenda del giorno a colonne per operatore — in costruzione.</p>
      <p className="muted">Operatore alla cassa: <b>{op.nome}</b></p>
    </div>
  );
}
