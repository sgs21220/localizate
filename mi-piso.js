import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { exigirCuenta, pintarCabecera } from './cuenta.js';
import { leer } from './db.js';
import { crearVisor } from './visor360.js';
import { iniciarRenderIA } from './render-ia.js';

/* Visor de los pisos que añade cada estudiante: se monta a partir de las estancias
   (rectángulos en metros) que dibujó sobre el plano o escribió a mano. */

if (!exigirCuenta()) throw new Error('Sin cuenta');
pintarCabecera();

const $ = (s) => document.querySelector(s);
const fmt = (n, d = 2) => n.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const estado = $('#estado'), stage = $('#stage'), canvas = $('#lienzo');

const id = new URLSearchParams(location.search).get('id');
const piso = id ? await leer('pisos', id).catch(() => null) : null;
if (!piso) {
  $('#sin-piso').hidden = false;
  document.querySelector('main').hidden = true;
  throw new Error('Piso no encontrado');
}
document.title = `${piso.nombre} en 3D | Localizate`;
$('#nombre-piso').textContent = piso.nombre;

/* ---------- Estancias normalizadas (origen en la esquina superior izquierda) ---------- */
const minX = Math.min(...piso.estancias.map((s) => s.x)), minY = Math.min(...piso.estancias.map((s) => s.y));
const ESTANCIAS = piso.estancias.map((s) => ({ ...s, x: s.x - minX, y: s.y - minY }));
const LARGO = Math.max(...ESTANCIAS.map((s) => s.x + s.w)), FONDO = Math.max(...ESTANCIAS.map((s) => s.y + s.h));
// Puertas y ventanas: eje 'h' (pared horizontal en el plano, y = c) o 'v' (pared vertical, x = c), de a a b
let ABERTURAS = (piso.aberturas || []).map((o) => ({ ...o, c: o.c - (o.eje === 'h' ? minY : minX), a: o.a - (o.eje === 'h' ? minX : minY), b: o.b - (o.eje === 'h' ? minX : minY) }));
const puertasSupuestas = piso.distribucion !== 'plano' && piso.puertasAuto !== false;
if (puertasSupuestas) {
  // Sin plano: una puerta de 80 cm entre cada estancia y la siguiente (están en fila)
  const fila = [...ESTANCIAS].sort((p, q) => p.x - q.x);
  for (let i = 0; i < fila.length - 1; i++) {
    const s = fila[i], t = fila[i + 1], centro = Math.min(s.h, t.h) / 2;
    ABERTURAS.push({ tipo: 'puerta', eje: 'v', c: (s.x + s.w + t.x) / 2, a: centro - 0.4, b: centro + 0.4 });
  }
}
const hayPuertas = ABERTURAS.some((o) => o.tipo === 'puerta');
const H = piso.alturaTecho || 2.5;
// Mismo formato que el piso de ejemplo (milímetros) para el visor de fotos 360°
const SALAS = Object.fromEntries(ESTANCIAS.map((s) => [s.id, { nombre: s.nombre, r: [[s.x * 1000, (s.x + s.w) * 1000, s.y * 1000, (s.y + s.h) * 1000]] }]));
const salaDe = (x, v) => ESTANCIAS.find((s) => x >= s.x * 1000 && x <= (s.x + s.w) * 1000 && v >= s.y * 1000 && v <= (s.y + s.h) * 1000)?.id ?? null;

/* ---------- Carpeta ---------- */
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pendiente = '<span class="fill">[pendiente]</span>';
const datos = [
  ['Anuncio', /^https?:\/\//.test(piso.enlace || '') ? `<a href="${esc(piso.enlace)}" rel="noopener" target="_blank">Ver el anuncio</a>` : null],
  ['Barrio', piso.barrio], ['Alquiler', piso.precio && `${fmt(piso.precio, 0)} €/mes`],
  ['Superficie', piso.m2 && `${fmt(piso.m2, 0)} m² según el anuncio`],
  ['Distribución', (piso.habitaciones || piso.banos) && `${piso.habitaciones ?? '?'} habitaciones, ${piso.banos ?? '?'} baños`],
  ['Planta', piso.planta], ['Ascensor', piso.ascensor], ['Amueblado', piso.amueblado],
  ['Techo', piso.alturaTecho ? `${fmt(piso.alturaTecho)} m` : '2,50 m (provisional)'],
];
$('#datos').innerHTML = datos.map(([k, v]) => `<div><dt>${k}</dt><dd>${v == null || v === '' ? pendiente : (k === 'Anuncio' ? v : esc(v))}</dd></div>`).join('');
$('#estancias-lista').innerHTML = ESTANCIAS.map((s) => `<li><span>${esc(s.nombre)}</span><span class="num">${fmt(s.w * s.h)} m²</span></li>`).join('');
$('#nota-modelo').textContent += puertasSupuestas ? ' Las puertas entre estancias están supuestas (no había plano).' : hayPuertas ? ' Puertas y ventanas dibujadas sobre el plano; su altura es provisional.' : ' No hay puertas dibujadas: en primera persona se pueden atravesar paredes.';
$('#editar-piso').href = 'nuevo-piso.html?id=' + encodeURIComponent(piso.id);
$('#nota-distribucion').textContent = piso.distribucion === 'plano' ? 'Medidas dibujadas sobre el plano del anuncio.' : 'Distribución aproximada: las estancias están colocadas una al lado de otra porque no había plano.';
$('#dudas').innerHTML = piso.dudas?.length
  ? piso.dudas.map((d) => `<li><div class="pregunta pregunta--fija"><span class="excl" aria-hidden="true">!</span><span>${esc(d)}</span></div></li>`).join('')
  : `<li class="vacio">Sin dudas apuntadas: ${pendiente}</li>`;

/* ---------- Escena ---------- */
if (!document.createElement('canvas').getContext('webgl2')) {
  estado.textContent = 'Este navegador no puede mostrar el 3D ahora mismo. Prueba a reiniciarlo o a abrir la página en otro navegador.';
  throw new Error('WebGL no disponible');
}
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.AgXToneMapping;
renderer.shadowMap.enabled = true;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xd9e4ea);
new HDRLoader().load('recursos/hdri/rooftop_day_1k.hdr', (hdr) => { hdr.mapping = THREE.EquirectangularReflectionMapping; scene.environment = hdr; scene.environmentIntensity = 0.7; });
scene.add(new THREE.HemisphereLight(0xdfeaf2, 0xb08a6a, 0.6));
const sol = new THREE.DirectionalLight(0xfff1dc, 2.2);
sol.position.set(LARGO / 2 - 6, 10, FONDO / 2 + 4); sol.target.position.set(LARGO / 2, 0, FONDO / 2);
sol.castShadow = true; sol.shadow.mapSize.set(2048, 2048);
Object.assign(sol.shadow.camera, { left: -LARGO, right: LARGO, top: FONDO + 4, bottom: -FONDO - 4, near: 1, far: 40 });
scene.add(sol, sol.target);

const cargador = new THREE.TextureLoader();
function pbr(nombre, metros, { color = 0xffffff, mapa = true, rug = 0.8, normal = 1 } = {}) {
  const t = (f, srgb) => { const x = cargador.load(`recursos/texturas/${nombre}_${f}.jpg`); x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.setScalar(1 / metros); if (srgb) x.colorSpace = THREE.SRGBColorSpace; return x; };
  return new THREE.MeshStandardMaterial({ color, roughness: rug, map: mapa ? t('diff', true) : null, normalMap: t('nor'), roughnessMap: t('rough'), normalScale: new THREE.Vector2(normal, normal) });
}
const MAT = {
  terracota: pbr('brown_floor_tiles', 1.7),
  gris: pbr('brown_floor_tiles', 1.7, { mapa: false, color: 0xbdbdba, rug: 0.3 }),
  pared: new THREE.MeshStandardMaterial({ color: 0xf3f1ec, roughness: 0.95 }),
  techo: new THREE.MeshStandardMaterial({ color: 0xf4f3ef, roughness: 0.95, side: THREE.DoubleSide }),
};
const techo = new THREE.Group(); scene.add(techo);
const T = 0.1; // grosor de pared
const PUERTA_H = 2.03, VENTANA = [0.95, 2.15]; // provisionales
MAT.marco = new THREE.MeshStandardMaterial({ color: 0x9a6a3c, roughness: 0.6 });
MAT.cristal = new THREE.MeshPhysicalMaterial({ color: 0xdfeef0, roughness: 0.05, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false });
/* Una pared recta en el eje dado, cortada donde haya puertas o ventanas */
function pared(eje, c, a, b) {
  const caja = (desde, hasta, y0, y1, mat = MAT.pared) => {
    if (hasta - desde < 0.01 || y1 - y0 < 0.01) return;
    const largo = hasta - desde, m = (desde + hasta) / 2;
    const me = new THREE.Mesh(new THREE.BoxGeometry(eje === 'h' ? largo : T, y1 - y0, eje === 'h' ? T : largo), mat);
    me.position.set(eje === 'h' ? m : c, (y0 + y1) / 2, eje === 'h' ? c : m);
    me.castShadow = me.receiveShadow = true; scene.add(me);
  };
  const huecos = ABERTURAS.filter((o) => o.eje === eje && Math.abs(o.c - c) < 0.3 && o.b > a && o.a < b)
    .map((o) => ({ ...o, a: Math.max(a, o.a), b: Math.min(b, o.b) })).sort((p, q) => p.a - q.a);
  let cur = a;
  for (const o of huecos) {
    if (o.a < cur) continue;
    caja(cur, o.a, 0, H);
    if (o.tipo === 'puerta') { caja(o.a, o.b, PUERTA_H, H); caja(o.a, o.a + 0.04, 0, PUERTA_H, MAT.marco); caja(o.b - 0.04, o.b, 0, PUERTA_H, MAT.marco); }
    else { caja(o.a, o.b, 0, VENTANA[0]); caja(o.a, o.b, VENTANA[1], H); caja(o.a, o.b, VENTANA[0], VENTANA[1], MAT.cristal); }
    cur = o.b;
  }
  caja(cur, b, 0, H);
}
for (const s of ESTANCIAS) {
  const humedo = /cocina|baño|bano|aseo/i.test(s.nombre);
  const suelo = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), humedo ? MAT.gris : MAT.terracota);
  suelo.rotation.x = -Math.PI / 2; suelo.position.set(s.x + s.w / 2, 0, s.y + s.h / 2); suelo.receiveShadow = true;
  // coordenadas de textura en metros reales
  const uv = suelo.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s.w, uv.getY(i) * s.h);
  scene.add(suelo);
  const t = new THREE.Mesh(new THREE.PlaneGeometry(s.w, s.h), MAT.techo); t.rotation.x = Math.PI / 2; t.position.set(s.x + s.w / 2, H, s.y + s.h / 2); techo.add(t);
  pared('h', s.y, s.x - T / 2, s.x + s.w + T / 2);
  pared('h', s.y + s.h, s.x - T / 2, s.x + s.w + T / 2);
  pared('v', s.x, s.y, s.y + s.h);
  pared('v', s.x + s.w, s.y, s.y + s.h);
  const l = new THREE.PointLight(0xffe7c4, 1, 7, 2); l.power = 380; l.position.set(s.x + s.w / 2, H - 0.15, s.y + s.h / 2); scene.add(l);
}

// Persona de referencia de 1,75 m
const persona = new THREE.Group();
const verde = new THREE.MeshStandardMaterial({ color: 0x6cc070, roughness: 0.6 }), oscuro = new THREE.MeshStandardMaterial({ color: 0x1f4d3a, roughness: 0.6 });
const piernas = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.53, 6, 12), oscuro); piernas.position.y = 0.39;
const cuerpo = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.4, 6, 12), verde); cuerpo.position.y = 1.15;
const cabeza = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 16), verde); cabeza.position.y = 1.63;
[piernas, cuerpo, cabeza].forEach((o) => { o.castShadow = true; persona.add(o); });
const primeraSala = ESTANCIAS[0];
persona.position.set(primeraSala.x + primeraSala.w / 2, 0, primeraSala.y + primeraSala.h / 2);
scene.add(persona);

const camera = new THREE.PerspectiveCamera(55, 1, 0.03, 200);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = !reduce.matches; controls.maxPolarAngle = Math.PI * 0.42; controls.enablePan = false;
controls.minDistance = 1.2; controls.maxDistance = Math.max(20, LARGO * 1.6);
function vistaGeneral() {
  controls.target.set(LARGO / 2, 0.8, FONDO / 2);
  camera.position.set(LARGO / 2 - LARGO * 0.15, Math.max(LARGO, FONDO) * 0.75 + 3, FONDO / 2 + Math.max(LARGO, FONDO) * 0.55 + 2);
}
vistaGeneral();

/* ---------- Nombres de las estancias encima del 3D ---------- */
const capa = $('#marcas');
const etiquetas = ESTANCIAS.map((s) => {
  const e = document.createElement('span'); e.className = 'etiqueta-sala'; e.textContent = `${s.nombre}, ${fmt(s.w * s.h)} m²`;
  capa.append(e);
  return { el: e, pos: new THREE.Vector3(s.x + s.w / 2, H + 0.2, s.y + s.h / 2) };
});

/* ---------- Choques con paredes y rutas por las puertas ---------- */
const MARGEN = 0.17;
const dentro = (x, z, s, m = 0) => x >= s.x + m && x <= s.x + s.w - m && z >= s.y + m && z <= s.y + s.h - m;
const enPuerta = (x, z) => ABERTURAS.some((o) => o.tipo === 'puerta' && (o.eje === 'h'
  ? x >= o.a + 0.05 && x <= o.b - 0.05 && Math.abs(z - o.c) < 0.45
  : z >= o.a + 0.05 && z <= o.b - 0.05 && Math.abs(x - o.c) < 0.45));
const libre = (x, z) => ESTANCIAS.some((s) => dentro(x, z, s, 0.06)) || enPuerta(x, z);
const sePuede = (x, z) => [[0, 0], [MARGEN, 0], [-MARGEN, 0], [0, MARGEN], [0, -MARGEN]].every(([dx, dz]) => libre(x + dx, z + dz));
// Grafo: dos estancias se unen si una puerta toca a las dos
const salaEn = (x, z) => ESTANCIAS.find((s) => dentro(x, z, s));
const UNIONES = ABERTURAS.filter((o) => o.tipo === 'puerta').map((o) => {
  const m = (o.a + o.b) / 2;
  const [p, q] = o.eje === 'h' ? [[m, o.c - 0.3], [m, o.c + 0.3]] : [[o.c - 0.3, m], [o.c + 0.3, m]];
  return { s1: salaEn(...p), s2: salaEn(...q), punto: o.eje === 'h' ? new THREE.Vector3(m, 0, o.c) : new THREE.Vector3(o.c, 0, m) };
}).filter((u) => u.s1 && u.s2 && u.s1 !== u.s2);
function camino(desde, hasta) {
  if (!desde || desde === hasta) return [];
  const prev = new Map([[desde, null]]), cola = [desde];
  while (cola.length) {
    const s = cola.shift();
    for (const u of UNIONES) {
      const otra = u.s1 === s ? u.s2 : u.s2 === s ? u.s1 : null;
      if (otra && !prev.has(otra)) { prev.set(otra, { s, u }); cola.push(otra); }
    }
  }
  if (!prev.has(hasta)) return null; // no hay puertas que lleguen: se va en línea recta
  const pasos = [];
  for (let s = hasta; prev.get(s); s = prev.get(s).s) pasos.unshift(prev.get(s).u.punto.clone());
  return pasos;
}

/* ---------- Modos y movimiento ---------- */
let modo = 'tercera', yaw = 0, pitch = -0.05, ruta = [];
const teclas = new Set();
const propio = $('#propio');
const visor = crearVisor({ contenedor: propio, salas: SALAS, salaDe, lista: $('#desperfectos'), piso: piso.id, largo: LARGO * 1000, fondo: FONDO * 1000 });
propio.addEventListener('pedir-vista', () => { if (modo !== 'propias') ponerModo('propias'); });

function ponerModo(n) {
  const antes = modo; modo = n;
  document.querySelectorAll('[data-modo]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.modo === n)));
  if (antes === 'propias' && n !== 'propias') { propio.hidden = true; stage.classList.remove('is-propias'); visor.desactivar(); renderer.setAnimationLoop(bucle); }
  if (n === 'propias') { propio.hidden = false; stage.classList.add('is-propias'); stage.classList.remove('is-primera'); renderer.setAnimationLoop(null); visor.activar(); return; }
  const primera = n === 'primera';
  stage.classList.toggle('is-primera', primera);
  controls.enabled = !primera; persona.visible = !primera; techo.visible = primera;
  camera.fov = primera ? 72 : 55; camera.updateProjectionMatrix();
  if (!primera) { controls.target.copy(persona.position).setY(0.8); camera.position.copy(persona.position).add(new THREE.Vector3(1.5, 6.5, 4)); }
  estado.textContent = primera ? (hayPuertas ? 'Primera persona. Pasa de una estancia a otra por las puertas.' : 'Primera persona. No hay puertas dibujadas: puedes atravesar paredes.') : 'Toca una estancia para ir.';
}
document.querySelectorAll('[data-modo]').forEach((b) => b.addEventListener('click', () => ponerModo(b.dataset.modo)));

function irA(s) {
  if (modo === 'propias') ponerModo('tercera');
  const destino = new THREE.Vector3(s.x + s.w / 2, 0, s.y + s.h / 2);
  const pasos = [...(camino(salaEn(persona.position.x, persona.position.z), s) || []), destino];
  if (reduce.matches) { const d = destino.clone().sub(persona.position); persona.position.copy(destino); if (modo === 'tercera') { camera.position.add(d); controls.target.add(d); } ruta = []; }
  else ruta = pasos;
  estado.textContent = 'Vas a: ' + s.nombre;
  document.querySelectorAll('.sala').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.id === s.id)));
}
const salasEl = $('#salas');
ESTANCIAS.forEach((s) => {
  const b = document.createElement('button'); b.type = 'button'; b.className = 'sala'; b.dataset.id = s.id; b.textContent = s.nombre; b.setAttribute('aria-pressed', 'false');
  b.addEventListener('click', () => irA(s)); salasEl.append(b);
});

// Tocar el suelo para ir; arrastrar para mirar en primera persona
const ray = new THREE.Raycaster(), plano0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
let ini = null, ult = null;
canvas.addEventListener('pointerdown', (e) => { ini = ult = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointermove', (e) => {
  if (!ult || modo !== 'primera') return;
  yaw -= (e.clientX - ult.x) * 0.004; pitch = THREE.MathUtils.clamp(pitch - (e.clientY - ult.y) * 0.004, -1.2, 1.2); ult = { x: e.clientX, y: e.clientY };
});
canvas.addEventListener('pointerup', (e) => {
  const corto = ini && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < 6; ini = ult = null;
  if (!corto) return;
  const r = canvas.getBoundingClientRect();
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
  const p = new THREE.Vector3();
  if (ray.ray.intersectPlane(plano0, p)) { const s = ESTANCIAS.find((q) => p.x >= q.x && p.x <= q.x + q.w && p.z >= q.y && p.z <= q.y + q.h); if (s) irA(s); }
});
addEventListener('keydown', (e) => { if (modo === 'primera' && /^(Key[WASD]|Arrow)/.test(e.code) && !(e.target instanceof Element && e.target.closest('input, textarea, button'))) { teclas.add(e.code); e.preventDefault(); } });
addEventListener('keyup', (e) => teclas.delete(e.code));

// Joystick táctil
const pad = $('#joystick'), bola = $('#joystick-bola'); const joy = { x: 0, y: 0 }; let padId = null;
const moverPad = (e) => { const r = pad.getBoundingClientRect(); let dx = (e.clientX - r.left - r.width / 2) / (r.width / 2), dy = (e.clientY - r.top - r.height / 2) / (r.height / 2); const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; } joy.x = dx; joy.y = dy; bola.style.transform = `translate(${dx * 28}px, ${dy * 28}px)`; };
pad.addEventListener('pointerdown', (e) => { padId = e.pointerId; pad.setPointerCapture(e.pointerId); moverPad(e); });
pad.addEventListener('pointermove', (e) => { if (e.pointerId === padId) moverPad(e); });
const soltar = () => { padId = null; joy.x = joy.y = 0; bola.style.transform = ''; };
pad.addEventListener('pointerup', soltar); pad.addEventListener('pointercancel', soltar);

/* ---------- Bucle ---------- */
function ajustar() { const w = stage.clientWidth, h = stage.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
new ResizeObserver(ajustar).observe(stage);
const timer = new THREE.Timer(); timer.connect(document);
const tmp = new THREE.Vector3(), euler = new THREE.Euler(0, 0, 0, 'YXZ');
function bucle() {
  timer.update(); const dt = Math.min(timer.getDelta(), 0.05);
  if (ruta.length) {
    tmp.copy(ruta[0]).sub(persona.position).setY(0); const dist = tmp.length(), paso = Math.min(dist, 1.4 * dt);
    if (dist > 0.001) { tmp.normalize(); persona.rotation.y = Math.atan2(tmp.x, tmp.z); if (modo === 'primera') yaw = Math.atan2(-tmp.x, -tmp.z); tmp.multiplyScalar(paso); persona.position.add(tmp); if (modo === 'tercera') { camera.position.add(tmp); controls.target.add(tmp); } }
    if (dist - paso < 0.01) { ruta.shift(); if (!ruta.length) estado.textContent = 'Estás en ' + (salaEn(persona.position.x, persona.position.z)?.nombre || 'la estancia elegida') + '.'; }
  }
  if (modo === 'primera') {
    let f = 0, s = 0;
    if (teclas.has('KeyW') || teclas.has('ArrowUp')) f++; if (teclas.has('KeyS') || teclas.has('ArrowDown')) f--;
    if (teclas.has('KeyD')) s++; if (teclas.has('KeyA')) s--;
    if (teclas.has('ArrowLeft')) yaw += 1.6 * dt; if (teclas.has('ArrowRight')) yaw -= 1.6 * dt;
    f -= joy.y; s += joy.x;
    if (f || s) {
      ruta = [];
      const p = persona.position, dx = (-Math.sin(yaw) * f + Math.cos(yaw) * s) * 1.4 * dt, dz = (-Math.cos(yaw) * f - Math.sin(yaw) * s) * 1.4 * dt;
      if (!hayPuertas) { p.x = THREE.MathUtils.clamp(p.x + dx, 0, LARGO); p.z = THREE.MathUtils.clamp(p.z + dz, 0, FONDO); }
      else { if (sePuede(p.x + dx, p.z)) p.x += dx; if (sePuede(p.x, p.z + dz)) p.z += dz; } // con puertas no se atraviesan paredes
    }
    camera.position.set(persona.position.x, 1.64, persona.position.z); euler.set(pitch, yaw, 0); camera.quaternion.setFromEuler(euler);
  } else controls.update(dt);
  renderer.render(scene, camera);
  const w = canvas.clientWidth, h = canvas.clientHeight;
  for (const et of etiquetas) {
    tmp.copy(et.pos).project(camera);
    const ve = modo === 'tercera' && tmp.z < 1 && Math.abs(tmp.x) < 1 && Math.abs(tmp.y) < 1;
    et.el.hidden = !ve;
    if (ve) et.el.style.transform = `translate(${(tmp.x + 1) / 2 * w}px, ${(1 - tmp.y) / 2 * h}px) translate(-50%, -50%)`;
  }
}
ajustar(); ponerModo('tercera'); vistaGeneral(); renderer.setAnimationLoop(bucle); // empieza viendo el piso entero

/* ---------- Render con IA ---------- */
const renderIA = iniciarRenderIA({ capturar: () => { renderer.render(scene, camera); return canvas.toDataURL('image/jpeg', 0.92); } });
$('#abrir-render').addEventListener('click', () => { if (modo === 'propias') ponerModo('tercera'); renderIA.abrir(); });
