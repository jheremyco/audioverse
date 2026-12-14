import { useStore } from '../state/store';
import { fmtDate, fmtTime } from '../util';
import { Icon, Logo } from './common';

export function Dashboard() {
  const projects = useStore((s) => s.projects);
  const setView = useStore((s) => s.setView);
  const open = useStore((s) => s.openProject);
  const current = useStore((s) => s.project);
  const userName = useStore((s) => s.settings.userName);
  const recent = projects.slice(0, 8);

  return (
    <div className="page">
      <section className="hero">
        <div className="row" style={{ gap: 14, marginBottom: 6 }}>
          <Logo size={46} />
          <div>
            <h1 className="gradtext">AUDIOVERSE</h1>
            <div className="dim" style={{ letterSpacing: '.25em', fontSize: 11, fontWeight: 700 }}>SPATIAL AUDIO STUDIO</div>
          </div>
        </div>
        <p style={{ marginTop: 18 }}>
          {userName ? `Hola, ${userName}. ` : ''}
          Importa tus pistas ya separadas (voz, coros, batería, bajo, instrumentos, efectos…), asigna a cada una su propio movimiento
          espacial 8D/16D, automatízalo con keyframes y escúchalo en auriculares con renderizado binaural HRTF en tiempo real.
          Exporta la mezcla binaural estéreo a WAV o MP3.
        </p>
        <p style={{ fontStyle: 'italic', color: '#c4b5fd' }}>Don't just listen. Experience sound in space.</p>
        <div className="row" style={{ marginTop: 22, gap: 12 }}>
          <button className="btn primary lg" onClick={() => setView('new')} data-tip="Asigna un nombre e importa tus pistas">
            <Icon.plus /> Crear nuevo proyecto
          </button>
          <button className="btn lg" onClick={() => setView('projects')}>
            <Icon.folder /> Abrir proyecto
          </button>
          {current && (
            <button className="btn lg" onClick={() => setView('studio')}>
              <Icon.studio /> Volver a «{current.name}»
            </button>
          )}
        </div>
        <HeroArt />
      </section>

      <div className="features">
        <div className="feature">
          <b>1 · Multipista</b>
          <span>Formas de onda reales, regiones desplazables, mute/solo, volumen, paneo y sincronía a nivel de muestra.</span>
        </div>
        <div className="feature">
          <b>2 · Movimiento espacial</b>
          <span>15 movimientos procedurales combinables + trayectorias personalizadas por keyframes.</span>
        </div>
        <div className="feature">
          <b>3 · Binaural HRTF</b>
          <span>Paneo estéreo, 3D equal-power o binaural HRTF para auriculares: tú eliges el motor.</span>
        </div>
        <div className="feature">
          <b>4 · Exportación real</b>
          <span>Render offline con el mismo motor: WAV 16/24/32-bit hasta 96 kHz y MP3 hasta 320 kbps.</span>
        </div>
      </div>

      <div className="section-title">
        <h2>Proyectos recientes</h2>
        <div className="row">
          <button className="btn sm" onClick={() => setView('library')}>
            <Icon.library /> Biblioteca de movimientos
          </button>
          <button className="btn sm" onClick={() => setView('settings')}>
            <Icon.settings /> Configuración
          </button>
        </div>
      </div>
      {recent.length === 0 ? (
        <div className="empty">
          Aún no tienes proyectos. Pulsa <b>Crear nuevo proyecto</b> para empezar.
        </div>
      ) : (
        <div className="projgrid">
          {recent.map((p) => (
            <div key={p.id} className="card projcard" onClick={() => open(p.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && open(p.id)}>
              <div className="name">{p.name}</div>
              <div className="meta">
                <span className="tag">{p.trackCount} pistas</span>
                <span className="tag">{fmtTime(p.duration, false)}</span>
              </div>
              <div className="dim" style={{ marginTop: 10, fontSize: 11 }}>Modificado: {fmtDate(p.updatedAt)}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function HeroArt() {
  return (
    <svg width="300" height="220" viewBox="0 0 300 220" style={{ position: 'absolute', right: 40, top: '50%', transform: 'translateY(-50%)', opacity: 0.85, pointerEvents: 'none' }}>
      <defs>
        <radialGradient id="hg" cx=".5" cy=".5" r=".5">
          <stop offset="0" stopColor="#8b5cf6" stopOpacity=".5" />
          <stop offset="1" stopColor="#8b5cf6" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="150" cy="110" r="100" fill="url(#hg)" />
      {[40, 70, 100].map((r) => (
        <ellipse key={r} cx="150" cy="110" rx={r * 1.2} ry={r * 0.45} fill="none" stroke="#3b82f6" strokeOpacity=".35" strokeDasharray="3 5" />
      ))}
      <circle cx="150" cy="104" r="17" fill="#1a1d29" stroke="#c4b5fd" strokeWidth="1.5" />
      <circle cx="270" cy="100" r="6" fill="#22d3ee" />
      <circle cx="58" cy="130" r="6" fill="#8b5cf6" />
      <circle cx="196" cy="150" r="6" fill="#f472b6" />
      <circle cx="110" cy="80" r="5" fill="#34d399" />
    </svg>
  );
}
