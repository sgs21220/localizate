import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { WebGLPathTracer } from 'three-gpu-pathtracer/src/core/WebGLPathTracer.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { crearVisor } from './visor360.js';
import { SALAS, PUERTAS, MARCAS, salaDe, enRect } from './plano.js';
import { exigirCuenta, pintarCabecera, marcar } from './cuenta.js';
import { iniciarRenderIA } from './render-ia.js';

// El piso es un apartado para usuarios registrados (registro de prueba)
// ?demo=1: el piso de ejemplo se puede ver sin cuenta, desde la portada
const DEMO = new URLSearchParams(location.search).get('demo') === '1';
if (DEMO) {
  document.body.classList.add('is-demo');
  document.querySelector('[data-cuenta]').innerHTML = '<a class="enlace-cab" href="entrar.html">Crear cuenta</a>';
} else {
  if (!exigirCuenta()) throw new Error('Sin cuenta: se redirige al registro');
  pintarCabecera();
  marcar('piso');
}

/* ------------------------------------------------------------------
   Piso de Calle de Giménez i Costa (La Torre, València).
   Medidas en milímetros leídas del plano del anuncio
   (contenido/idealista-113277061/notas.md). x = largo (0 a 17.030),
   v = fondo leído de arriba abajo (0 a 5.410). En 3D: x/1000, z = v/1000.
   Materiales: aproximados a partir de las 9 fotos del anuncio.
   PROVISIONAL: altura del techo, de la persona, de puertas y ventanas.
------------------------------------------------------------------ */
const H = 2.5;              // altura del techo (provisional)
const ALTURA_PERSONA = 1.75; // provisional
const OJOS = ALTURA_PERSONA - 0.11;
const PUERTA_H = 2.03;
const m = (mm) => mm / 1000;

const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const movil = matchMedia('(max-width: 60rem)');
const $ = (s) => document.querySelector(s);
const estado = $('#estado');
const stage = $('#stage');
const canvas = $('#lienzo');

const zonaPuerta = ([, , x, v, o, w]) => (o === 'x' ? [x - 260, x + 260, v - w / 2, v + w / 2] : [x - w / 2, x + w / 2, v - 260, v + 260]);
const libre = (x, v) => salaDe(x, v) || PUERTAS.some((p) => enRect(x, v, zonaPuerta(p)));
function sePuede(x, v, r = 170) {
  return [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([dx, dv]) => libre(x + dx, v + dv));
}
function centroSala(id) {
  const [x1, x2, v1, v2] = SALAS[id].r[0];
  return { x: (x1 + x2) / 2, v: (v1 + v2) / 2 };
}
function camino(desde, hasta) {
  if (!desde || desde === hasta) return [];
  const prev = { [desde]: null }; const cola = [desde];
  while (cola.length) {
    const s = cola.shift();
    for (const p of PUERTAS) {
      const otra = p[0] === s ? p[1] : p[1] === s ? p[0] : null;
      if (otra && !(otra in prev)) { prev[otra] = { s, p }; cola.push(otra); }
    }
  }
  if (!(hasta in prev)) return [];
  const pasos = [];
  for (let s = hasta; prev[s]; s = prev[s].s) pasos.unshift({ x: prev[s].p[2], v: prev[s].p[3] });
  return pasos;
}

/* ---------------- Materiales reales (Poly Haven, CC0; elegidos según las fotos) ---------------- */
// Tamaño real que cubre cada textura, en metros (de la API de Poly Haven)
const MEDIDAS = { brown_floor_tiles: 1.7, ceiling_interior: 2, oak_veneer_01: 1.83, dark_wood: 2, kitchen_wood: 0.6, rough_linen: 0.27 };
const cargador = new THREE.TextureLoader();
function pbr(nombre, { color = 0xffffff, mapa = true, normal = 1, rugosidad = 1, brillo = 0 } = {}) {
  const ruta = (t) => `recursos/texturas/${nombre}_${t}.jpg`;
  const ajustar = (t, srgb) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.setScalar(1 / MEDIDAS[nombre]); t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const mat = new THREE.MeshStandardMaterial({
    color, roughness: rugosidad, metalness: 0,
    map: mapa ? ajustar(cargador.load(ruta('diff')), true) : null,
    normalMap: ajustar(cargador.load(ruta('nor'))),
    roughnessMap: ajustar(cargador.load(ruta('rough'))),
    normalScale: new THREE.Vector2(normal, normal),
  });
  if (brillo) { mat.roughness = rugosidad * (1 - brillo); }
  mat.userData.mundo = true; // usa coordenadas del mundo para no estirar la textura
  return mat;
}
/* ---------------- Materiales de código que aún se usan (vidrio, metal, loza...) ---------------- */
const MAT = {
  terracota: pbr('brown_floor_tiles', { rugosidad: 0.8 }),
  // Cocina y baño: baldosa gris lisa (fotos 1 y 6); las juntas salen del relieve de la baldosa terracota
  gris: pbr('brown_floor_tiles', { mapa: false, color: 0xbdbdba, rugosidad: 0.3 }),
  grisBano: pbr('brown_floor_tiles', { mapa: false, color: 0x6e7072, rugosidad: 0.4 }),
  azulejo: pbr('brown_floor_tiles', { mapa: false, color: 0xb3b1ab, rugosidad: 0.3, normal: 0.7 }),
  pared: pbr('ceiling_interior', { color: 0xf3f1ec, mapa: false, normal: 0.18, rugosidad: 0.95 }),
  techo: pbr('ceiling_interior', { color: 0xf4f3ef, mapa: false, normal: 0.45 }), // blanco con relieve, como la escayola de las fotos
  maderaClara: pbr('kitchen_wood', { rugosidad: 0.8 }),
  maderaPuerta: pbr('oak_veneer_01', { rugosidad: 0.8 }),
  maderaOscura: pbr('dark_wood', { rugosidad: 0.8 }),
  aluminio: new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.35, metalness: 0.2 }),
  cristal: new THREE.MeshPhysicalMaterial({ color: 0xdfeef0, roughness: 0.05, transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false }),
  hierro: new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.5, metalness: 0.6 }),
  blanco: new THREE.MeshStandardMaterial({ color: 0xf5f5f3, roughness: 0.4 }),
  loza: new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.15, clearcoat: 0.8 }),
  acero: new THREE.MeshStandardMaterial({ color: 0xc8cacc, roughness: 0.25, metalness: 0.9 }),
  encimera: new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.25 }),
  tela: pbr('rough_linen', { color: 0xf2efe8 }),
  canape: new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.5 }),
  silla: new THREE.MeshStandardMaterial({ color: 0x2c2c2e, roughness: 0.6 }),
  plafon: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3dd, emissiveIntensity: 2.2 }),
};

/* ---------------- Escena ---------------- */
// Sin WebGL (navegador antiguo o bloqueado tras un fallo de la tarjeta gráfica) no hay 3D: lo explicamos y paramos aquí
if (!document.createElement('canvas').getContext('webgl2')) {
  estado.textContent = 'Este navegador no puede mostrar el 3D ahora mismo. Prueba a reiniciarlo o a abrir la página en otro navegador.';
  stage.insertAdjacentHTML('beforeend', '<p class="sin3d">Mientras tanto, puedes ver las <a href="https://floorfy.com/tour/2756550" target="_blank" rel="noopener">fotos 360° del anuncio</a>. La carpeta del piso sigue disponible.</p>');
  document.querySelector('.controles').hidden = true;
  throw new Error('WebGL no disponible');
}
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd9e4ea);
// Cielo y luz exterior reales: HDRI de una azotea urbana de día (Poly Haven, CC0)
new HDRLoader().load('recursos/hdri/rooftop_day_1k.hdr', (hdr) => {
  hdr.mapping = THREE.EquirectangularReflectionMapping;
  scene.environment = hdr; // la luz sale de la foto HDRI
  scene.environmentIntensity = 0.7; // el fondo queda de cielo liso: el piso está en un 5º, no a ras de suelo
  if (pt) pt.updateEnvironment();
});

const camera = new THREE.PerspectiveCamera(55, 1, 0.03, 120);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = !reduce.matches;
controls.minDistance = 1.2; controls.maxDistance = 24;
controls.maxPolarAngle = Math.PI * 0.42;
controls.enablePan = false;

const sol = new THREE.DirectionalLight(0xfff1dc, 2.6);
sol.position.set(-6, 9, 3);
sol.target.position.set(8.5, 0, 2.7);
sol.castShadow = true;
sol.shadow.mapSize.set(2048, 2048);
Object.assign(sol.shadow.camera, { left: -11, right: 11, top: 6, bottom: -6, near: 1, far: 30 });
sol.shadow.normalBias = 0.03; sol.shadow.bias = -0.0002;
scene.add(sol, sol.target);
scene.add(new THREE.HemisphereLight(0xdfeaf2, 0xb08a6a, 0.35));

const piso = new THREE.Group(); scene.add(piso);
const techo = new THREE.Group(); scene.add(techo);
const muebles = new THREE.Group(); scene.add(muebles);

function caja(w, h, d, mat, x, y, z, ry = 0, grupo = piso) {
  const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  me.position.set(x, y, z); me.rotation.y = ry;
  me.castShadow = true; me.receiveShadow = true;
  grupo.add(me); return me;
}
function suelo(x1, x2, v1, v2, tipo, y = 0) {
  const w = m(x2 - x1), d = m(v2 - v1);
  const me = new THREE.Mesh(new THREE.PlaneGeometry(w, d), MAT[tipo]);
  me.rotation.x = -Math.PI / 2; me.position.set(m(x1) + w / 2, y, m(v1) + d / 2);
  me.receiveShadow = true; piso.add(me);
  const t = new THREE.Mesh(new THREE.PlaneGeometry(w, d), MAT.techo);
  t.rotation.x = Math.PI / 2; t.position.set(m(x1) + w / 2, H, m(v1) + d / 2);
  techo.add(t);
}

/* Pared de A a B (mm) con huecos [desde, hasta (mm a lo largo), abajo, arriba (m), tipo] */
function pared(x1, v1, x2, v2, grosor, huecos = [], mat = MAT.pared) {
  const L = Math.hypot(x2 - x1, v2 - v1);
  const ang = -Math.atan2(v2 - v1, x2 - x1);
  const t = m(grosor);
  const g = new THREE.Group();
  g.position.set(m(x1), 0, m(v1)); g.rotation.y = ang; piso.add(g);
  const tramo = (a, b, y0, y1) => {
    if (b - a < 1 || y1 - y0 < 0.005) return;
    const me = new THREE.Mesh(new THREE.BoxGeometry(m(b - a), y1 - y0, t), mat);
    me.position.set(m((a + b) / 2), (y0 + y1) / 2, 0);
    me.castShadow = me.receiveShadow = true; g.add(me);
  };
  let cur = -grosor / 2;
  for (const [a, b, abajo, arriba, tipo] of [...huecos].sort((p, q) => p[0] - q[0])) {
    tramo(cur, a, 0, H);
    tramo(a, b, 0, abajo); tramo(a, b, arriba, H);
    const w = m(b - a), cx = m((a + b) / 2), hh = arriba - abajo;
    if (tipo === 'ventana' || tipo === 'balconera') {
      const marco = 0.05;
      [[cx, abajo + marco / 2, w, marco], [cx, arriba - marco / 2, w, marco]].forEach(([px, py, ww, hhh]) => {
        const me = new THREE.Mesh(new THREE.BoxGeometry(ww, hhh, 0.07), MAT.aluminio); me.position.set(px, py, 0); g.add(me);
      });
      [a, b, (a + b) / 2].forEach((xx) => { const me = new THREE.Mesh(new THREE.BoxGeometry(marco, hh, 0.07), MAT.aluminio); me.position.set(m(xx), abajo + hh / 2, 0); g.add(me); });
      const vidrio = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.06, hh - 0.08), MAT.cristal);
      vidrio.position.set(cx, abajo + hh / 2, 0); g.add(vidrio);
      if (tipo === 'ventana') { const al = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.03, t + 0.06), MAT.blanco); al.position.set(cx, abajo - 0.015, 0); g.add(al); }
    } else if (tipo === 'puerta' || tipo === 'puerta-' || tipo === 'entrada') {
      const mat2 = tipo === 'entrada' ? MAT.maderaOscura : MAT.maderaPuerta;
      [a + 20, b - 20].forEach((xx) => { const me = new THREE.Mesh(new THREE.BoxGeometry(0.04, arriba, t + 0.03), mat2); me.position.set(m(xx), arriba / 2, 0); g.add(me); });
      const din = new THREE.Mesh(new THREE.BoxGeometry(w, 0.04, t + 0.03), mat2); din.position.set(cx, arriba - 0.02, 0); g.add(din);
      const hoja = new THREE.Mesh(new THREE.BoxGeometry(w - 0.08, arriba - 0.03, 0.04), mat2);
      hoja.castShadow = true;
      const lado = tipo === 'puerta-' ? -1 : 1; // 'puerta-' abre hacia el otro lado de la pared
      const bisagra = new THREE.Group(); bisagra.position.set(m(a + 40), 0, tipo === 'entrada' ? 0 : lado * (t / 2 + 0.02));
      bisagra.rotation.y = tipo === 'entrada' ? 0 : lado * (-Math.PI / 2 + 0.12); // la de entrada, cerrada
      hoja.position.set((w - 0.08) / 2, (arriba - 0.03) / 2, 0); bisagra.add(hoja);
      const pomo = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 8), MAT.acero); pomo.position.set((w - 0.08) / 2 - 0.07, 1.0 - (arriba - 0.03) / 2, 0.04); hoja.add(pomo);
      g.add(bisagra);
    }
    cur = b;
  }
  tramo(cur, L + grosor / 2, 0, H);
}

/* ---------------- Construcción del piso ---------------- */
const EXT = 250, INT = 100;
const VS = 0.95, VA = 2.15;   // ventana (provisional)
const BS = 0, BA = 2.15;      // balconera (provisional)

suelo(0, 5100, 0, 5410, 'terracota');
suelo(5100, 9250, 1180, 5410, 'terracota');
suelo(9250, 13050, 1760, 5410, 'terracota');
suelo(13050, 17030, 0, 5410, 'terracota');
suelo(10750, 13050, 1760, 5410, 'gris', 0.004);
suelo(13050, 14350, 2640, 5410, 'gris', 0.004);
suelo(9200, 10750, 1760, 4300, 'grisBano', 0.004);
{
  const s = new THREE.Shape([new THREE.Vector2(m(9250), -m(1180)), new THREE.Vector2(m(9850), -m(1760)), new THREE.Vector2(m(9250), -m(1760))]);
  const me = new THREE.Mesh(new THREE.ShapeGeometry(s), MAT.terracota); me.rotation.x = -Math.PI / 2; me.receiveShadow = true; piso.add(me);
}

// Balcón: barandilla de barrotes en la fachada (x = 0)
pared(0, 0, 1200, 0, EXT); pared(0, 5410, 1200, 5410, EXT);
{
  const n = 44, geos = [];
  for (let i = 0; i < n; i++) geos.push(new THREE.BoxGeometry(0.018, 1.0, 0.018).translate(0.04, 0.5, m(120) + i * (m(5170) / (n - 1))));
  const bar = new THREE.Mesh(mergeGeometries(geos), MAT.hierro);
  bar.castShadow = true; piso.add(bar);
  caja(0.05, 0.04, m(5410), MAT.hierro, 0.04, 1.02, m(2705));
  caja(0.05, 0.04, m(5410), MAT.hierro, 0.04, 0.1, m(2705));
}
// Contorno exterior
pared(1200, 0, 5100, 0, EXT);
pared(5100, 0, 5100, 1180, EXT);
pared(5100, 1180, 9250, 1180, EXT, [[350, 1150, 0, PUERTA_H, 'entrada']]);
pared(9250, 1180, 9850, 1760, EXT, [[130, 700, VS, VA, 'ventana']]);
pared(9850, 1760, 13050, 1760, EXT, [[200, 750, 1.35, VA, 'ventana'], [1450, 3000, 1.05, VA, 'ventana']]);
pared(13050, 1760, 13050, 0, EXT);
pared(13050, 0, 17030, 0, EXT);
pared(17030, 0, 17030, 5410, EXT, [[500, 1700, VS, VA, 'ventana'], [3400, 4600, VS, VA, 'ventana']]);
pared(17030, 5410, 0, 5410, EXT);
// Interiores
pared(1200, 0, 1200, 5410, INT, [[400, 1300, BS, BA, 'balconera'], [3000, 3900, BS, BA, 'balconera']]);
pared(1200, 2600, 5100, 2600, INT);
pared(5100, 1180, 5100, 5410, INT, [[770, 1570, 0, PUERTA_H, 'puerta'], [3320, 4120, 0, PUERTA_H, 'puerta']]);
pared(6650, 1180, 6650, 4300, INT);
pared(5950, 2950, 6650, 2950, INT); pared(5950, 2950, 5950, 4300, INT);
pared(6650, 4300, 11150, 4300, INT, [[1700, 2450, 0, PUERTA_H, 'puerta-'], [2850, 3550, 0, PUERTA_H, 'puerta-']]); // abren hacia dentro, no al pasillo
pared(9200, 1500, 9200, 4300, INT);
pared(10750, 1760, 10750, 3450, INT);
pared(10750, 3450, 11150, 3450, INT); pared(11150, 3450, 11150, 4300, INT);
pared(13050, 1760, 13050, 2640, INT);
pared(13050, 2640, 17030, 2640, INT, [[200, 1000, 0, PUERTA_H, 'puerta-']]); // abre hacia el dormitorio 4, como en el plano
caja(0.2, H, m(310), MAT.pared, m(16900), H / 2, m(1685)); // pilar de la fachada derecha (plano)
pared(14350, 2640, 14350, 5410, INT, [[1960, 2560, 0, PUERTA_H, 'puerta-']]); // abre hacia el dormitorio 5
// Azulejo del baño
[[9265, 1825, 10685, 1825], [9265, 1825, 9265, 4235], [10685, 1825, 10685, 4235]].forEach(([a, b, c, d]) => pared(a, b, c, d, 12, [], MAT.azulejo));
pared(9265, 4235, 10685, 4235, 12, [[235, 935, 0, PUERTA_H, 'hueco']], MAT.azulejo); // hueco alineado con la puerta del baño (x 9500-10200)
// Armario empotrado del recibidor
caja(m(680), 2.2, 0.03, MAT.blanco, m(6300), 1.1, m(4240));

// Plafones y luces de techo
const LUCES = [[3150, 1300], [3150, 4000], [5600, 2400], [7900, 4850], [7900, 2700], [9980, 3000], [12200, 3700], [15000, 1320], [15690, 4000], [600, 2700]];
LUCES.forEach(([x, v]) => {
  const p = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.04, 32), MAT.plafon);
  p.position.set(m(x), H - 0.02, m(v)); techo.add(p);
  const l = new THREE.PointLight(0xffe7c4, 1, 7, 2); l.power = 420; l.position.set(m(x), H - 0.12, m(v)); scene.add(l);
});

/* ---------------- Equipamiento que se ve en el plano y las fotos ---------------- */
// Cocina: encimera de 2,31 m bajo la ventana, muebles bajos de madera, fregadero y placa
caja(m(2310), 0.86, 0.6, MAT.maderaClara, m(12405), 0.43, m(2110));
caja(m(2330), 0.03, 0.62, MAT.encimera, m(12405), 0.875, m(2120));
caja(0.5, 0.02, 0.4, MAT.acero, m(11600), 0.89, m(2110));
caja(0.58, 0.012, 0.5, MAT.encimera, m(13100), 0.895, m(2110)).position.x = m(12950);
caja(0.6, 0.85, 0.6, MAT.blanco, m(10950), 0.425, m(3150)); // lavadora en el cuarto del plano
// Baño: inodoro, lavabo con mueble de madera, plato de ducha y mampara
// inodoro al fondo (pared de la ventana), lavabo en la pared de la cocina, ducha en la esquina con mampara
caja(0.38, 0.4, 0.55, MAT.loza, m(9980), 0.2, m(2160));
caja(0.38, 0.35, 0.16, MAT.loza, m(9980), 0.58, m(1900));
caja(0.6, 0.55, 0.45, MAT.maderaClara, m(10450), 0.5, m(2650), Math.PI / 2);
caja(0.62, 0.06, 0.47, MAT.loza, m(10450), 0.8, m(2650), Math.PI / 2);
caja(0.02, 0.7, 0.6, MAT.cristal, m(10670), 1.45, m(2650)); // espejo
caja(0.6, 0.04, 0.8, MAT.blanco, m(10380), 0.02, m(3800)); // plato de ducha en la esquina, sin tapar la puerta
caja(0.6, 2.0, 0.01, MAT.cristal, m(10380), 1.0, m(3400)); // mampara

/* ---------------- Muebles de referencia (medidas estándar) ---------------- */
function cama(x, v, rot) {
  const g = new THREE.Group(); g.position.set(m(x), 0, m(v)); g.rotation.y = rot; muebles.add(g);
  caja(0.92, 0.4, 1.92, MAT.canape, 0, 0.2, 0, 0, g);
  caja(0.9, 0.18, 1.9, MAT.tela, 0, 0.49, 0, 0, g);
  caja(0.6, 0.1, 0.35, MAT.blanco, 0, 0.63, -0.7, 0, g);
}
// Muebles 3D reales de Poly Haven (CC0). Se colocan cuando terminan de cargar.
const gltf = new GLTFLoader();
const modelos = {};
const medidasModelos = {};
function modelo(nombre) {
  modelos[nombre] ??= gltf.loadAsync(`recursos/muebles/${nombre}/${nombre}_1k.gltf`).then((g) => {
    g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; } });
    const t = new THREE.Box3().setFromObject(g.scene).getSize(new THREE.Vector3());
    medidasModelos[nombre] = t.toArray().map((n) => +n.toFixed(2));
    return g.scene;
  });
  return modelos[nombre];
}
function poner(nombre, x, v, rot = 0) {
  return modelo(nombre).then((base) => {
    const o = base.clone(); o.position.set(m(x), 0, m(v)); o.rotation.y = rot; muebles.add(o);
    if (pt && realista) pedirRealista();
    return o;
  }).catch(() => decir('No se ha podido cargar un mueble 3D.'));
}
function escritorio(x, v, rot) {
  poner('SchoolDesk_01', x, v, rot);
}
cama(1750, 1320, 0); escritorio(4250, 330, Math.PI);
cama(1750, 4000, 0); escritorio(4250, 5100, 0);
cama(8650, 2700, 0); escritorio(7300, 1550, Math.PI);
cama(16450, 1320, 0); escritorio(14300, 330, Math.PI);
cama(16480, 4310, 0); escritorio(15250, 5120, 0);
// Mesa de la cocina como la de la foto 1: tablero de madera y patas blancas (120 x 75 cm), con dos sillas 3D
{
  const g = new THREE.Group(); g.position.set(m(12400), 0, m(4300)); muebles.add(g);
  caja(1.2, 0.035, 0.75, MAT.maderaClara, 0, 0.74, 0, 0, g);
  [[-0.55, -0.32], [0.55, -0.32], [-0.55, 0.32], [0.55, 0.32]].forEach(([a, b]) => caja(0.04, 0.72, 0.04, MAT.blanco, a, 0.36, b, 0, g));
}
poner('dining_chair_02', 12100, 4850, Math.PI);
poner('dining_chair_02', 12700, 4850, Math.PI);

// Coordenadas de textura en metros reales: así las baldosas y la madera tienen su tamaño de verdad
function uvMundo(raiz) {
  raiz.updateMatrixWorld(true);
  const p = new THREE.Vector3(), n = new THREE.Vector3(), nm = new THREE.Matrix3();
  raiz.traverse((o) => {
    if (!o.isMesh || !o.material?.userData?.mundo || !o.geometry.attributes.normal) return;
    const g = o.geometry, pos = g.attributes.position, nor = g.attributes.normal;
    nm.getNormalMatrix(o.matrixWorld);
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
      n.fromBufferAttribute(nor, i).applyMatrix3(nm);
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      if (ay >= ax && ay >= az) { uv[i * 2] = p.x; uv[i * 2 + 1] = p.z; }
      else if (ax >= az) { uv[i * 2] = p.z; uv[i * 2 + 1] = p.y; }
      else { uv[i * 2] = p.x; uv[i * 2 + 1] = p.y; }
    }
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  });
}
uvMundo(piso); uvMundo(techo); uvMundo(muebles);

/* ---------------- Persona ---------------- */
const persona = new THREE.Group();
const verde = new THREE.MeshStandardMaterial({ color: 0x6cc070, roughness: 0.6 });
const oscuro = new THREE.MeshStandardMaterial({ color: 0x1f4d3a, roughness: 0.6 });
const rC = ALTURA_PERSONA * 0.07;
const piernas = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, ALTURA_PERSONA * 0.45 - 0.26, 6, 12), oscuro); piernas.position.y = ALTURA_PERSONA * 0.225;
const cuerpo = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, ALTURA_PERSONA * 0.55 - rC * 2 - 0.34, 6, 12), verde); cuerpo.position.y = ALTURA_PERSONA * 0.45 + (ALTURA_PERSONA * 0.55 - rC * 2) / 2;
const cabeza = new THREE.Mesh(new THREE.SphereGeometry(rC, 20, 16), verde); cabeza.position.y = ALTURA_PERSONA - rC;
[piernas, cuerpo, cabeza].forEach((o) => { o.castShadow = true; persona.add(o); });
scene.add(persona);

/* ---------------- Postproceso: oclusión ambiental ---------------- */
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, 1, 1);
gtao.updateGtaoMaterial({ radius: 0.35, scale: 1.1 });
composer.addPass(gtao);
composer.addPass(new OutputPass());

/* ---------------- Foto realista: luz calculada rayo a rayo (three-gpu-pathtracer) ---------------- */
let pt = null, realista = false;
const btnRealista = $('#realista');
function pedirRealista() {
  realista = true;
  btnRealista.setAttribute('aria-pressed', 'true');
  stage.classList.add('is-realista');
  decir('Preparando la foto realista…');
  requestAnimationFrame(() => setTimeout(() => {
    if (!realista) return;
    if (!pt) {
      pt = new WebGLPathTracer(renderer);
      // Ligero para no saturar la tarjeta gráfica: trozos pequeños, menos resolución y 3 rebotes de luz
      pt.minSamples = 1; pt.fadeDuration = 300; pt.bounces = 3;
      pt.renderScale = movil.matches ? 0.35 : 0.6;
      pt.tiles.set(4, 4);
    }
    pt.setScene(scene, camera);
  }, 30));
}
const btnDescargar = $('#descargar-foto');
// Guarda la foto realista tal como se ve (con la luz ya calculada)
btnDescargar.addEventListener('click', () => {
  if (!pt) return;
  pt.renderSample();
  const a = document.createElement('a');
  a.href = canvas.toDataURL('image/jpeg', 0.92);
  a.download = 'localizate-render.jpg';
  a.click();
});
function salirRealista() {
  if (!realista) return;
  btnDescargar.hidden = true;
  realista = false;
  btnRealista.setAttribute('aria-pressed', 'false');
  stage.classList.remove('is-realista');
  decir('Estás en: ' + SALAS[sala].nombre);
}
btnRealista.addEventListener('click', () => (realista ? salirRealista() : pedirRealista()));
// Si la tarjeta gráfica no aguanta, el navegador corta el 3D: lo decimos en vez de dejar la pantalla en blanco
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault();
  realista = false; btnRealista.setAttribute('aria-pressed', 'false'); btnRealista.disabled = true;
  estado.textContent = 'La tarjeta gráfica de este dispositivo no ha podido con la foto realista. Recarga la página para seguir.';
});

/* ---------------- Modos y movimiento ---------------- */
let modo = 'tercera';
let sala = 'recibidor';
let ruta = [];
let yaw = 0, pitch = 0;
const VEL = 1.4;
const teclas = new Set();
const joy = { x: 0, y: 0 };
const plano = (p) => ({ x: p.x * 1000, v: p.z * 1000 });
const marcarSala = (id) => document.querySelectorAll('.sala').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.sala === id)));
const decir = (txt) => { estado.textContent = (modo === 'primera' ? 'Primera persona. ' : '') + txt; };

const real = $('#real');
function verReal(si) {
  real.hidden = !si;
  stage.classList.toggle('is-real', si);
  if (si && !real.firstChild) { // el recorrido de Floorfy solo se carga al elegir esta vista
    const f = document.createElement('iframe');
    f.src = 'https://floorfy.com/tour/2756550';
    f.title = 'Recorrido 360° con fotos reales del piso (Floorfy)';
    f.allow = 'fullscreen; xr-spatial-tracking; gyroscope; accelerometer';
    f.referrerPolicy = 'no-referrer';
    real.append(f);
  }
  if (si) renderer.setAnimationLoop(null); // el 3D descansa mientras se ven las fotos
}

const propio = $('#propio');
const visor = crearVisor({ contenedor: propio, salas: SALAS, salaDe, lista: $('#desperfectos') });
propio.addEventListener('pedir-vista', () => { if (modo !== 'propias') ponerModo('propias'); stage.scrollIntoView({ block: 'nearest' }); });
function verPropias(si) {
  propio.hidden = !si;
  stage.classList.toggle('is-propias', si);
  if (si) { renderer.setAnimationLoop(null); visor.activar(); } else visor.desactivar();
}

function ponerModo(nuevo) {
  salirRealista();
  const antes = modo;
  modo = nuevo;
  document.querySelectorAll('[data-modo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modo === modo)));
  if (antes === 'propias' && modo !== 'propias') verPropias(false);
  if (antes === 'real' && modo !== 'real') verReal(false);
  if (modo === 'real') { stage.classList.remove('is-primera'); verReal(true); estado.textContent = 'Fotos 360° del anuncio'; return; }
  if (modo === 'propias') { stage.classList.remove('is-primera'); verPropias(true); return; }
  if (antes === 'real' || antes === 'propias') renderer.setAnimationLoop(bucle);
  const primera = modo === 'primera';
  controls.enabled = !primera;
  persona.visible = !primera;
  techo.visible = primera;
  stage.classList.toggle('is-primera', primera);
  if (primera) { if (!DEMO) marcar('primera'); camera.fov = 72; pitch = -0.05; yaw = persona.rotation.y + Math.PI; }
  else {
    camera.fov = 55;
    controls.target.copy(persona.position).setY(1);
    camera.position.copy(persona.position).add(new THREE.Vector3(1.5, 7.5, 4));
  }
  camera.updateProjectionMatrix();
  decir('Estás en: ' + SALAS[sala].nombre);
}

function irA(x, v) {
  salirRealista();
  if (modo === 'real' || modo === 'propias') ponerModo('tercera');
  const destino = salaDe(x, v);
  if (!destino) return;
  const pp = plano(persona.position);
  const actual = salaDe(pp.x, pp.v) || sala;
  const pasos = [...camino(actual, destino), { x, v }].map((p) => new THREE.Vector3(m(p.x), 0, m(p.v)));
  sala = destino; marcarSala(destino);
  decir('Vas a: ' + SALAS[destino].nombre);
  if (reduce.matches) {
    const fin = pasos[pasos.length - 1]; const d = fin.clone().sub(persona.position);
    persona.position.copy(fin);
    if (modo === 'tercera') { camera.position.add(d); controls.target.add(d); }
    decir('Estás en: ' + SALAS[destino].nombre);
    ruta = [];
  } else ruta = pasos;
}

// Botones de estancias, modo y muebles
const salasEl = $('#salas');
Object.entries(SALAS).forEach(([id, s]) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'sala'; b.dataset.sala = id; b.textContent = s.nombre; b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => { const c = centroSala(id); irA(c.x, c.v); });
  salasEl.append(b);
});
document.querySelectorAll('[data-modo]').forEach((b) => b.addEventListener('click', () => ponerModo(b.dataset.modo)));
const mueblesBtn = $('#muebles');
mueblesBtn.addEventListener('click', () => { muebles.visible = !muebles.visible; mueblesBtn.setAttribute('aria-pressed', String(muebles.visible)); if (realista) pedirRealista(); });

// Exclamaciones
const capa = $('#marcas');
const marcas = MARCAS.map((mk) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'marca'; b.textContent = '!';
  b.setAttribute('aria-label', 'Pregunta para el dueño. ' + mk.texto); b.title = mk.texto;
  b.addEventListener('click', () => {
    irA(mk.x, mk.v);
    const li = document.getElementById('p-' + mk.id);
    if (li) { li.classList.add('is-activa'); li.scrollIntoView({ block: 'nearest', behavior: reduce.matches ? 'auto' : 'smooth' }); setTimeout(() => li.classList.remove('is-activa'), 2400); }
  });
  capa.append(b);
  return { ...mk, el: b, sala: salaDe(mk.x, mk.v), pos: new THREE.Vector3(m(mk.x), 2.0, m(mk.v)) };
});
document.querySelectorAll('.pregunta[data-marca]').forEach((b) => b.addEventListener('click', () => {
  const mk = MARCAS.find((k) => k.id === b.dataset.marca); irA(mk.x, mk.v);
  stage.scrollIntoView({ block: 'nearest', behavior: reduce.matches ? 'auto' : 'smooth' });
}));

// Puntero: tocar para ir; arrastrar para mirar en primera persona
const ray = new THREE.Raycaster();
const plano0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let ini = null, ult = null;
canvas.addEventListener('pointerdown', (e) => { salirRealista(); ini = ult = { x: e.clientX, y: e.clientY }; if (modo === 'primera') canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointermove', (e) => {
  if (!ult || modo !== 'primera') return;
  yaw -= (e.clientX - ult.x) * 0.004; pitch = THREE.MathUtils.clamp(pitch - (e.clientY - ult.y) * 0.004, -1.2, 1.2);
  ult = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', (e) => {
  const corto = ini && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < 6;
  ini = ult = null;
  if (!corto) return;
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const p = new THREE.Vector3();
  if (ray.ray.intersectPlane(plano0, p)) { const q = plano(p); if (salaDe(q.x, q.v)) irA(q.x, q.v); }
});

// Teclado en primera persona
const MOV = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
addEventListener('keydown', (e) => {
  const el = e.target instanceof Element ? e.target : null;
  if (modo !== 'primera' || !MOV.includes(e.code) || el?.closest('input, textarea')) return;
  if (el?.closest('button') && e.code.startsWith('Arrow')) return;
  salirRealista(); teclas.add(e.code); e.preventDefault();
});
addEventListener('keyup', (e) => teclas.delete(e.code));
addEventListener('blur', () => teclas.clear());

// Joystick táctil
const pad = $('#joystick'), bola = $('#joystick-bola');
let padId = null;
function moverPad(e) {
  const r = pad.getBoundingClientRect();
  let dx = (e.clientX - r.left - r.width / 2) / (r.width / 2), dy = (e.clientY - r.top - r.height / 2) / (r.height / 2);
  const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
  joy.x = dx; joy.y = dy;
  bola.style.transform = `translate(${dx * 28}px, ${dy * 28}px)`;
}
const soltarPad = () => { padId = null; joy.x = joy.y = 0; bola.style.transform = ''; };
pad.addEventListener('pointerdown', (e) => { salirRealista(); padId = e.pointerId; pad.setPointerCapture(e.pointerId); moverPad(e); });
pad.addEventListener('pointermove', (e) => { if (e.pointerId === padId) moverPad(e); });
pad.addEventListener('pointerup', soltarPad); pad.addEventListener('pointercancel', soltarPad);

/* ---------------- Bucle ---------------- */
function ajustar() {
  const w = stage.clientWidth, h = stage.clientHeight;
  renderer.setSize(w, h, false); composer.setSize(w, h);
  gtao.enabled = !movil.matches;
  camera.aspect = w / h; camera.updateProjectionMatrix();
}
new ResizeObserver(ajustar).observe(stage);

const timer = new THREE.Timer(); timer.connect(document);
const tmp = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
function bucle() {
  timer.update();
  const dt = Math.min(timer.getDelta(), 0.05);

  if (ruta.length) {
    tmp.copy(ruta[0]).sub(persona.position).setY(0);
    const dist = tmp.length(), paso = Math.min(dist, VEL * dt);
    if (dist > 0.001) {
      tmp.normalize();
      persona.rotation.y = Math.atan2(tmp.x, tmp.z);
      if (modo === 'primera') {
        let objetivo = Math.atan2(-tmp.x, -tmp.z);
        while (objetivo - yaw > Math.PI) objetivo -= Math.PI * 2;
        while (objetivo - yaw < -Math.PI) objetivo += Math.PI * 2;
        yaw += (objetivo - yaw) * Math.min(1, dt * 5);
      }
      tmp.multiplyScalar(paso); persona.position.add(tmp);
      if (modo === 'tercera') { camera.position.add(tmp); controls.target.add(tmp); }
    }
    if (dist - paso < 0.01) ruta.shift();
    if (!ruta.length) decir('Estás en: ' + SALAS[sala].nombre);
  }

  if (modo === 'primera') {
    let f = 0, s = 0;
    if (teclas.has('KeyW') || teclas.has('ArrowUp')) f += 1;
    if (teclas.has('KeyS') || teclas.has('ArrowDown')) f -= 1;
    if (teclas.has('KeyD')) s += 1;
    if (teclas.has('KeyA')) s -= 1;
    if (teclas.has('ArrowLeft')) yaw += 1.6 * dt;
    if (teclas.has('ArrowRight')) yaw -= 1.6 * dt;
    f -= joy.y; s += joy.x;
    if (f || s) {
      ruta = [];
      const dx = (-Math.sin(yaw) * f + Math.cos(yaw) * s) * VEL * dt;
      const dz = (-Math.cos(yaw) * f - Math.sin(yaw) * s) * VEL * dt;
      const p = persona.position;
      if (sePuede((p.x + dx) * 1000, p.z * 1000)) p.x += dx;
      if (sePuede(p.x * 1000, (p.z + dz) * 1000)) p.z += dz;
      const ahora = salaDe(p.x * 1000, p.z * 1000);
      if (ahora && ahora !== sala) { sala = ahora; marcarSala(sala); decir('Estás en: ' + SALAS[sala].nombre); }
    }
    camera.position.set(persona.position.x, OJOS, persona.position.z);
    euler.set(pitch, yaw, 0); camera.quaternion.setFromEuler(euler);
  } else if (!realista) {
    controls.update(dt);
  }

  if (realista && pt) {
    pt.renderSample();
    estado.textContent = pt.isCompiling ? 'Preparando la foto realista…' : `Foto realista: ${Math.floor(pt.samples)} pasadas de luz (se afina sola; muévete para salir)`;
    // Con suficientes pasadas la imagen ya está limpia y se puede descargar
    if (btnDescargar.hidden && pt.samples >= 40) btnDescargar.hidden = false;
  } else composer.render();

  const r = stage.getBoundingClientRect();
  for (const mk of marcas) {
    tmp.copy(mk.pos).project(camera);
    // en primera persona solo se ven las de la estancia en la que estás (no a través de las paredes)
    const ve = !realista && tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05 && (modo === 'tercera' || mk.sala === sala);
    mk.el.hidden = !ve;
    if (ve) mk.el.style.transform = `translate(${(tmp.x + 1) / 2 * r.width}px, ${(1 - tmp.y) / 2 * r.height}px) translate(-50%, -50%)`;
  }
}

const c0 = centroSala('recibidor');
persona.position.set(m(c0.x), 0, m(c0.v));
persona.rotation.y = Math.PI;
marcarSala('recibidor');
ponerModo('tercera');
ajustar();
stage.classList.add('is-listo');
if (modo !== 'real') renderer.setAnimationLoop(bucle);

/* ---------------- Render con IA a partir de la vista actual ---------------- */
function capturar() {
  // Se pinta un fotograma y se lee enseguida (sin las exclamaciones, que son HTML)
  if (realista && pt) pt.renderSample(); else composer.render();
  return canvas.toDataURL('image/jpeg', 0.92);
}
const renderIA = iniciarRenderIA({ capturar, alHecho: () => { if (!DEMO) marcar('render'); } });
$('#abrir-render').addEventListener('click', () => {
  if (modo === 'real' || modo === 'propias') ponerModo('tercera');
  renderIA.abrir();
});

// Enlaces desde el panel: ?vista=primera|propias|real y ?render=1
const params = new URLSearchParams(location.search);
const vistaPedida = params.get('vista');
if (['tercera', 'primera', 'propias', 'real'].includes(vistaPedida)) ponerModo(vistaPedida);
if (params.get('render') === '1') setTimeout(() => renderIA.abrir(), 600);
