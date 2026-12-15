# AUDIOVERSE — Spatial Audio Studio
*Don't just listen. Experience sound in space.*

Aplicación web para producir audio espacial 8D/16D a partir de pistas **ya separadas**: editor multipista, movimientos espaciales por pista, automatización por keyframes, renderizado binaural HRTF en tiempo real y exportación WAV/MP3 renderizada con el mismo motor.

> AUDIOVERSE no separa canciones ni incluye modelos/APIs de separación de stems.

## Usar en línea

**https://jheremyco.github.io/audioverse/** — se publica automáticamente (GitHub Actions → GitHub Pages) con cada cambio en `main`.

## Ejecutar en local

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # producción en dist/ (sitio estático, sin backend)
npm test           # pruebas unitarias (motor, automatización, WAV)
```

Pruebas en navegador real (Chromium + Playwright, con `npm run build && npx vite preview` en marcha):

```bash
node tests/e2e/acceptance.mjs <carpeta-con-audio> <carpeta-salida>   # prueba de aceptación §21
node tests/e2e/export-formats.mjs <carpeta-con-audio> <carpeta-salida>
node tests/e2e/editing.mjs desktop|mobile <carpeta-con-audio>         # scroll, plantillas, editor de trayectoria
python3 tests/analysis/spatial_check.py <salida>/export.wav            # mide el movimiento L/R en el WAV
```

La carpeta de audio debe contener `voice.wav`, `bass.flac`, `hats.mp3` y `fake.wav` (archivo inválido). Se generan con ffmpeg:
`sine=440` → voice.wav, `sine=110` → bass.flac, `anoisesrc` filtrado >3 kHz → hats.mp3.

Navegadores: Chrome/Edge (recomendado), Firefox y Safari recientes. Usa auriculares para el modo binaural.

## Arquitectura

```
src/
  types.ts              modelo del proyecto (JSON serializable)
  engine/
    automation.ts       carriles de keyframes + curvas (lineal, suave, aceleración, desaceleración, escalón)
    motion.ts           15 generadores de movimiento + combinación 8D/16D
    evaluate.ts         evalTrack(): ÚNICA fuente de verdad de posición/ganancia/paneo en el instante t
    graph.ts            grafo Web Audio por pista (igual en tiempo real y offline)
    engine.ts           transporte en tiempo real + planificador con anticipación (lookahead 120 ms, 100 puntos/s)
    render.ts           exportación con OfflineAudioContext (mismo grafo, curvas a 200 puntos/s)
    impulse.ts          respuesta al impulso para la reverb por convolución
    importer.ts         validación, decodificación, guardado del original, formas de onda (Web Worker)
    presets.ts          biblioteca de 20 presets
    templates.ts        plantillas de pista (efectos + posición + movimientos + mezcla), integradas y del usuario
    wav.ts              codificador WAV 16 (dither TPDF) / 24 / 32-float
  workers/              encode.worker (WAV/MP3 con lamejs), peaks.worker (formas de onda)
  storage/db.ts         IndexedDB: proyectos, archivos originales, presets y plantillas del usuario
  state/store.ts        estado (zustand), historial deshacer/rehacer (150 pasos), guardado automático
  ui/                   Dashboard, NewProject/Importer, Studio, Timeline, Inspector, Trajectory (editor sencillo de keyframes), Templates, SpatialView, ExportDialog, Library, ProjectsView, SettingsView, Tutorial
```

### Cadena por pista
`fuente → trim → HPF → LPF → EQ 3 bandas → compresor → delay/eco → fader → automatización de volumen → { suma mono → filtro de aire → PannerNode (HRTF | equal-power) | StereoPannerNode } + envío de reverb → salida`, más una ruta paralela **original** (sin efectos ni espacialización) para la comparación A/B. Máster: volumen → limitador → salida + medidores.

Todos los efectos están siempre conectados; activarlos o desactivarlos solo cambia parámetros (un filtro apagado es la identidad exacta), de modo que todas las pistas tienen la misma latencia y no hay clics.

### Tres motores de render (no se confunden)
| Modo | Nodo | Qué hace |
|---|---|---|
| Paneo estéreo | StereoPannerNode | Solo izquierda-derecha (se usa la componente lateral del movimiento) |
| Espacial 3D | PannerNode `equalpower` | Posición 3D con atenuación por distancia, sin filtrado de cabeza |
| Binaural | PannerNode `HRTF` | Delante/detrás/arriba/abajo para auriculares. La exportación es estéreo binaural |

### 8D vs 16D (estilos, no formatos oficiales)
- **8D**: plano horizontal (elevación ignorada), 9 tipos de movimiento, un movimiento activo por pista a la vez.
- **16D**: 15 tipos (incluye órbita, vertical, diagonal, envolvente, aleatorio), elevación, y suma de varios movimientos simultáneos.
El 16.º tipo, *movimiento personalizado*, se dibuja con keyframes de azimut/elevación/distancia (o convirtiendo cualquier movimiento en keyframes).

### El visualizador es el motor
`SpatialView` lee `positionX/Y/Z` del PannerNode (y `pan` del StereoPannerNode) de cada pista en cada fotograma. Las trayectorias dibujadas se calculan con `evalTrack`, la misma función que programa el audio y la exportación.

## Edición sencilla de keyframes (pestaña «Trayectoria»)
Coloca el cursor en un momento, arrastra la fuente alrededor de la cabeza (o pulsa una dirección: Frente, Derecha, Atrás-izq…) y se crea un keyframe con azimut, elevación y distancia a la vez. Entre keyframes la fuente viaja por el camino más corto. «Grabar movimiento en vivo» reproduce la canción y guarda la trayectoria mientras mueves la fuente con el dedo o el ratón. Los carriles de la línea de tiempo siguen disponibles para la edición avanzada.

## Plantillas
En *Efectos → Plantillas* se guarda la configuración de una pista (efectos y, opcionalmente, posición, movimientos y volumen/paneo) para aplicarla a otra pista o a todas, en cualquier proyecto.

## Móvil
En pantallas de hasta 1000 px el estudio se organiza en pestañas (Pistas / Ajustes de pista / Visualizador) y la barra superior se reparte en dos filas.

## Almacenamiento
Todo es local (IndexedDB del navegador): nada se sube a ningún servidor. Los archivos originales se guardan sin modificar; el proyecto guarda referencias a ellos. Límites: cuota del navegador (ver *Configuración → Almacenamiento*), el navegador puede borrar datos si falta espacio salvo que se conceda almacenamiento persistente, y el audio decodificado ocupa RAM (~23 MB/min por pista estéreo a 48 kHz).

## Estado por fases
- **Fase 1 — completa y verificada** (los 14 pasos de la prueba de aceptación pasan en Chromium; el WAV exportado se analiza espectralmente para comprobar el movimiento).
- **Fase 2 — adelantada en buena parte**: HRTF, posicionamiento 3D, 15 movimientos, trayectorias personalizadas, biblioteca de presets con previsualización y presets propios.
- **Fase 3 — parcial**: visualizador 2D/3D en canvas (superior, frontal, lateral, 3D rotable) con trayectorias e indicadores de dirección. Pendiente: escena Three.js / React Three Fiber.
- **Fase 4 — pendiente**: análisis musical y productor espacial IA (no hay ningún botón de IA en la interfaz).
- **Fase 5 — pendiente**: FLAC/AAC (requiere ffmpeg.wasm o WebCodecs + muxer), proyectos en la nube, exportar/importar proyecto como archivo.

## Limitaciones conocidas
- La velocidad de reproducción es *varispeed* (cambia el tono) y solo afecta a la escucha, no a la exportación.
- El DynamicsCompressorNode de Chrome aplica ganancia de compensación automática; el nivel puede variar ligeramente entre navegadores.
- AAC/M4A no se decodifica en algunos Firefox de Linux; OGG no en Safari antiguo (se muestra un mensaje explicativo).
- Un cambio de parámetro durante la reproducción se oye en ≤120 ms (ventana de anticipación del planificador).
