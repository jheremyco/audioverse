import { useState } from 'react';
import { useStore } from '../state/store';

const STEPS = [
  { title: 'Bienvenido a AUDIOVERSE', text: 'Un estudio para convertir pistas ya separadas en una experiencia espacial 8D/16D. Usa auriculares para escuchar el modo binaural.' },
  { title: '1 · Crea un proyecto', text: 'Pulsa «Crear nuevo proyecto», ponle nombre y arrastra tus pistas (voz, coros, batería…). Puedes renombrarlas, colorearlas y reordenarlas.' },
  { title: '2 · Edita en la línea de tiempo', text: 'Cada pista muestra su forma de onda real. Arrastra la barra superior de una región para desplazarla. Clic en la regla mueve el cursor; arrastrar selecciona una región.' },
  { title: '3 · Asigna movimientos', text: 'En el inspector (pestaña Movimiento) añade giros, órbitas, barridos… Aparecen como clips en la banda inferior de la pista: arrastra sus bordes para cambiar la duración.' },
  { title: '4 · Automatiza con keyframes', text: 'Abre un carril «Autom.» (azimut, elevación, distancia, volumen o paneo) y haz clic para crear puntos. Clic derecho cambia la curva. Ctrl+Z deshace.' },
  { title: '5 · Escucha, compara y exporta', text: 'Espacio reproduce. El botón A/B compara original y procesado. El visualizador muestra las posiciones reales del motor. «Exportar» genera un WAV/MP3 binaural.' },
];

export function Tutorial() {
  const show = useStore((s) => s.showTutorial);
  const setShow = useStore((s) => s.setShowTutorial);
  const [i, setI] = useState(0);
  if (!show) return null;
  const s = STEPS[i];
  const close = () => {
    setShow(false);
    setI(0);
  };
  return (
    <div className="tutorial" role="dialog" aria-label="Tutorial">
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <b className="gradtext" style={{ fontSize: 15 }}>{s.title}</b>
        <span className="dots">
          {STEPS.map((_, k) => (
            <i key={k} className={k === i ? 'on' : ''} />
          ))}
        </span>
      </div>
      <p className="muted" style={{ lineHeight: 1.6, margin: '0 0 14px' }}>{s.text}</p>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <button className="btn ghost sm" onClick={close}>
          Saltar
        </button>
        <div className="row" style={{ gap: 6 }}>
          {i > 0 && (
            <button className="btn sm" onClick={() => setI(i - 1)}>
              Anterior
            </button>
          )}
          {i < STEPS.length - 1 ? (
            <button className="btn primary sm" onClick={() => setI(i + 1)}>
              Siguiente
            </button>
          ) : (
            <button className="btn primary sm" onClick={close}>
              Empezar
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
