import { SALAS, MUROS, MARCAS, PISO } from './plano.js';
import { pintarCabecera, cuenta } from './cuenta.js';

pintarCabecera();
// Con la cuenta ya creada, las llamadas a la acción llevan al panel
if (cuenta()) document.querySelectorAll('a[href="entrar.html"]:not(.enlace-cab)').forEach((a) => { a.href = 'panel.html'; a.textContent = 'Ir a mi panel'; });

/* ---------- Dibujo del plano a partir de las medidas reales ---------- */
const ns = 'http://www.w3.org/2000/svg';
const M2 = { dorm1: '9,45 m²', dorm2: '9,83 m²', dorm3: '7,84 m²', dorm4: '9,31 m²', dorm5: '6,45 m²', bano: '3,67 m²', cocina: '9,29 m²' };
function dibujarPlano(svg, { superficie = false, cota = true } = {}) {
  const el = (tag, attrs, padre = svg) => { const e = document.createElementNS(ns, tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); padre.append(e); return e; };
  const suelos = el('g', { class: 'p-suelos' });
  for (const s of Object.values(SALAS)) for (const [x1, x2, v1, v2] of s.r) el('rect', { x: x1, y: v1, width: x2 - x1, height: v2 - v1 }, suelos);
  const muros = el('g', { class: 'p-muros' });
  for (const [x1, v1, x2, v2, t] of MUROS) el('line', { x1, y1: v1, x2, y2: v2, 'stroke-width': t * 0.9 }, muros);
  const g = el('g', { class: 'p-nombres', 'aria-hidden': 'true' });
  for (const [id, s] of Object.entries(SALAS)) {
    if (['pasillo', 'balcon', 'recibidor'].includes(id)) continue;
    const [x1, x2, v1, v2] = s.r[0];
    el('text', { x: (x1 + x2) / 2, y: v2 - 450 }, g).textContent = s.nombre.replace('Dormitorio', 'Dorm.');
    if (superficie && M2[id]) el('text', { x: (x1 + x2) / 2, y: v2 - 1050, class: 'p-m2' }, g).textContent = M2[id];
  }
  if (!cota) return; // en la lámina la cota ya está fuera del dibujo
  const gc = el('g', { class: 'p-cota', 'aria-hidden': 'true' });
  el('line', { x1: 0, y1: -260, x2: PISO.largo, y2: -260 }, gc);
  el('text', { x: PISO.largo / 2, y: -330 }, gc).textContent = '17,03 m';
}

/* ---------- Comparador: plano del anuncio / piso en 3D ---------- */
dibujarPlano(document.getElementById('plano-comp'), { superficie: true, cota: false });
const marco = document.querySelector('.comparador');
const rango = document.querySelector('.comparador__rango');
const mover = () => marco.style.setProperty('--corte', rango.value + '%');
rango.addEventListener('input', mover);
let arrastrando = false;
const situar = (e) => {
  const r = marco.getBoundingClientRect();
  rango.value = Math.round(Math.min(100, Math.max(0, ((e.clientX - r.left) / r.width) * 100)));
  mover();
};
marco.addEventListener('pointerdown', (e) => { if (e.target === rango) return; arrastrando = true; marco.setPointerCapture(e.pointerId); situar(e); });
marco.addEventListener('pointermove', (e) => { if (arrastrando) situar(e); });
marco.addEventListener('pointerup', () => { arrastrando = false; });
marco.addEventListener('pointercancel', () => { arrastrando = false; });

/* ---------- Medidas: tabla de estancias que cambia la vista ---------- */
const ESTANCIAS = [
  { id: 'dormitorio-2', nombre: 'Dormitorio 2', m2: '9,83 m²', pie: 'Dormitorio 2. Puerta al balcón.', alt: 'Dormitorio 2 visto en primera persona, con la puerta del balcón al fondo' },
  { id: 'dormitorio-4', nombre: 'Dormitorio 4', m2: '9,31 m²', pie: 'Dormitorio 4. Ventana a la fachada.', alt: 'Dormitorio 4 visto en primera persona, mirando a la ventana' },
  { id: 'cocina', nombre: 'Cocina', m2: '9,29 m²', pie: 'Cocina. Encimera de 2,31 m bajo la ventana; se alquila sin equipar.', alt: 'La cocina vista en primera persona, con la encimera bajo la ventana' },
  { id: 'dormitorio-3', nombre: 'Dormitorio 3', m2: '7,84 m²', pie: 'Dormitorio 3. Su única ventana da al hueco de la escalera o patio.', alt: 'Dormitorio 3 visto en primera persona, con una cama y un escritorio' },
  { id: 'dormitorio-5', nombre: 'Dormitorio 5', m2: '6,45 m²', pie: 'Dormitorio 5, el más pequeño: caben una cama de 90 y un escritorio.', alt: 'Dormitorio 5 visto en primera persona, con una cama y un escritorio' },
  { id: 'bano', nombre: 'Baño', m2: '3,67 m²', pie: 'Baño. Inodoro, lavabo y ducha con mampara.', alt: 'El baño visto en primera persona, con inodoro, lavabo y ducha' },
  { id: 'pasillo', nombre: 'Pasillo', m2: null, pie: 'Pasillo. Une la entrada con la cocina y tres dormitorios.', alt: 'El pasillo visto en primera persona, hacia la cocina' },
];
const filas = document.getElementById('filas-estancias');
const foto = document.getElementById('foto-estancia');
const pie = document.getElementById('pie-estancia');
const filasEl = ESTANCIAS.map((e, i) => {
  const tr = document.createElement('tr');
  tr.innerHTML = '<td><button type="button"></button></td><td></td>';
  const b = tr.querySelector('button');
  b.textContent = e.nombre;
  b.setAttribute('aria-pressed', String(i === 0));
  tr.lastChild.textContent = e.m2 ?? 'sin medida';
  if (i === 0) tr.classList.add('is-elegida');
  b.addEventListener('click', () => elegir(i));
  filas.append(tr);
  if (i > 0) { const im = new Image(); im.src = `recursos/capturas/${e.id}.jpg`; } // precarga
  return tr;
});
function elegir(i) {
  const e = ESTANCIAS[i];
  filasEl.forEach((tr, j) => { tr.classList.toggle('is-elegida', i === j); tr.querySelector('button').setAttribute('aria-pressed', String(i === j)); });
  foto.src = `recursos/capturas/${e.id}.jpg`; foto.alt = e.alt;
  pie.textContent = e.pie;
}

/* ---------- Plano con las preguntas para el dueño ---------- */
const svg = document.getElementById('plano');
dibujarPlano(svg);
const pines = document.getElementById('pines');
const nota = document.getElementById('nota-plano');
const [vx, vy, vw, vh] = svg.getAttribute('viewBox').split(' ').map(Number);
MARCAS.forEach((mk) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'pin'; b.textContent = '!';
  b.style.left = ((mk.x - vx) / vw * 100) + '%';
  b.style.top = ((mk.v - vy) / vh * 100) + '%';
  b.setAttribute('aria-label', mk.texto);
  b.setAttribute('aria-pressed', 'false');
  const mostrar = () => {
    pines.querySelectorAll('.pin').forEach((p) => p.setAttribute('aria-pressed', String(p === b)));
    nota.textContent = mk.texto;
  };
  b.addEventListener('click', mostrar);
  b.addEventListener('mouseenter', mostrar);
  b.addEventListener('focus', mostrar);
  pines.append(b);
});

/* Render con luz calculada: solo se muestra si la imagen existe (nunca una imagen rota) */
{
  const im = new Image();
  im.width = 1800; im.height = 1136; im.alt = 'El piso de ejemplo con la luz calculada por Localizate';
  im.onload = () => { document.getElementById('render-hueco').replaceWith(im); document.getElementById('render').hidden = false; };
  im.src = 'recursos/capturas/render.jpg';
}
