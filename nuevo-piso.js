import { exigirCuenta, pintarCabecera } from './cuenta.js';
import { guardar, nuevoId, leer, leerTodos, borrar } from './db.js';

const c = exigirCuenta();
if (!c) throw new Error('Sin cuenta');
pintarCabecera();

const $ = (s) => document.querySelector(s);
const num = (v) => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) && n > 0 ? n : null; };
const fmt = (n, d = 2) => n.toLocaleString('es-ES', { minimumFractionDigits: d, maximumFractionDigits: d });

/* Estado del piso que se está creando */
const piso = { id: nuevoId(), correo: c.correo, creado: Date.now(), estancias: [], aberturas: [], dudas: [], plano: null, escala: null, distribucion: 'aproximada', puertasAuto: true };

/* ---------- Pasos ---------- */
const pasos = [...document.querySelectorAll('.paso')];
const marcas = [...document.querySelectorAll('#progreso li')];
let actual = 0;
function ir(n, inicio = false) {
  actual = n;
  pasos.forEach((p, i) => { p.hidden = i !== n; });
  marcas.forEach((m, i) => { m.classList.toggle('is-actual', i === n); m.classList.toggle('is-hecho', i < n); if (i === n) m.setAttribute('aria-current', 'step'); else m.removeAttribute('aria-current'); });
  if (n === 3) prepararEstancias();
  if (n === 5) resumir();
  if (!inicio) { pasos[n].querySelector('h1').setAttribute('tabindex', '-1'); pasos[n].querySelector('h1').focus(); scrollTo({ top: 0 }); }
}
document.querySelectorAll('[data-anterior]').forEach((b) => b.addEventListener('click', () => ir(actual - 1)));
document.querySelectorAll('[data-siguiente]').forEach((b) => b.addEventListener('click', () => { if (validar(actual)) ir(actual + 1); }));

function validar(n) {
  if (n === 1) {
    const nombre = $('#a-nombre');
    nombre.removeAttribute('aria-invalid'); $('#e-anuncio').textContent = '';
    if (!nombre.value.trim()) { nombre.setAttribute('aria-invalid', 'true'); $('#e-anuncio').textContent = 'Ponle un nombre al piso para reconocerlo.'; nombre.focus(); return false; }
    const enlace = $('#a-enlace');
    if (enlace.value.trim() && !enlace.checkValidity()) { enlace.setAttribute('aria-invalid', 'true'); $('#e-anuncio').textContent = 'El enlace debe empezar por https://'; enlace.focus(); return false; }
    Object.assign(piso, {
      nombre: nombre.value.trim(), enlace: enlace.value.trim(), barrio: $('#a-barrio').value.trim(),
      precio: num($('#a-precio').value), m2: num($('#a-m2').value), habitaciones: num($('#a-hab').value), banos: num($('#a-banos').value),
      planta: $('#a-planta').value.trim(), ascensor: document.querySelector('input[name=ascensor]:checked').value,
      amueblado: document.querySelector('input[name=amueblado]:checked').value, alturaTecho: num($('#a-techo').value),
    });
  }
  if (n === 3 && !piso.estancias.length) { $('#e-estancias').textContent = 'Añade al menos una estancia: sin medidas no se puede montar el 3D.'; return false; }
  return true;
}

/* ---------- 2. Plano ---------- */
$('#f-plano').addEventListener('change', (e) => {
  const f = e.target.files[0];
  if (!f) return;
  if (!f.type.startsWith('image/')) { $('#plano-estado').textContent = 'Ese archivo no es una imagen. Sube un JPG o PNG del plano.'; return; }
  piso.plano = f; piso.escala = null; piso.estancias = []; piso.aberturas = []; piso.distribucion = 'plano';
  if (urlPlano) { URL.revokeObjectURL(urlPlano); urlPlano = null; }
  $('#plano-estado').textContent = `Plano listo: ${f.name}.`;
  $('#subida-plano').classList.add('is-lleno');
  $('#seguir-plano').disabled = false;
});
$('#sin-plano').addEventListener('click', () => { if (piso.plano) { piso.estancias = []; piso.aberturas = []; } piso.plano = null; piso.escala = null; piso.distribucion = 'aproximada'; ir(3); });

/* ---------- 3. Estancias ---------- */
// La imagen del plano se crea aquí: no tiene contenido hasta que el usuario lo sube
const img = document.createElement('img'); img.alt = 'Plano subido'; $('#editor-img').replaceWith(img);
const svg = $('#editor-svg'), ns = 'http://www.w3.org/2000/svg';
let urlPlano = null, puntosEscala = [], dibujo = null, pendiente = null;
const el = (tag, attrs, padre = svg) => { const e = document.createElementNS(ns, tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); padre.append(e); return e; };

function escalaLista() {
  $('#herramientas').disabled = false;
  $('#instruccion-plano').textContent = 'Escala fijada. Dibuja cada estancia y después sus puertas y ventanas.';
}
function prepararEstancias() {
  const conPlano = !!piso.plano;
  $('#modo-plano').hidden = !conPlano;
  $('#modo-manual').hidden = conPlano;
  $('#bloque-aberturas').hidden = !conPlano;
  if (conPlano && piso.escala) escalaLista();
  listarAberturas();
  if (conPlano && !urlPlano) {
    urlPlano = URL.createObjectURL(piso.plano);
    img.onload = () => { svg.setAttribute('viewBox', `0 0 ${img.naturalWidth} ${img.naturalHeight}`); pintarEditor(); };
    img.src = urlPlano;
  }
  listar();
}

function aImagen(e) {
  const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
  return { x: Math.max(0, Math.min(img.naturalWidth, pt.x)), y: Math.max(0, Math.min(img.naturalHeight, pt.y)) };
}
const grosor = () => Math.max(2, img.naturalWidth / 400);

function pintarEditor() {
  svg.innerHTML = '';
  puntosEscala.forEach((p) => el('circle', { cx: p.x, cy: p.y, r: grosor() * 3, class: 'ed-punto' }));
  if (puntosEscala.length === 2) el('line', { x1: puntosEscala[0].x, y1: puntosEscala[0].y, x2: puntosEscala[1].x, y2: puntosEscala[1].y, class: 'ed-linea', 'stroke-width': grosor() });
  if (piso.escala) for (const s of piso.estancias) {
    const g = el('g', { class: 'ed-estancia' });
    el('rect', { x: s.x / piso.escala, y: s.y / piso.escala, width: s.w / piso.escala, height: s.h / piso.escala, 'stroke-width': grosor() }, g);
    el('text', { x: (s.x + s.w / 2) / piso.escala, y: (s.y + s.h / 2) / piso.escala, 'font-size': grosor() * 9 }, g).textContent = s.nombre;
  }
  if (piso.escala) for (const o of piso.aberturas) {
    const [x1, y1, x2, y2] = o.eje === 'h' ? [o.a, o.c, o.b, o.c] : [o.c, o.a, o.c, o.b];
    el('line', { x1: x1 / piso.escala, y1: y1 / piso.escala, x2: x2 / piso.escala, y2: y2 / piso.escala, class: o.tipo === 'puerta' ? 'ed-puerta' : 'ed-ventana', 'stroke-width': grosor() * 3 });
  }
  if (dibujo && herramienta() === 'estancia') el('rect', { x: Math.min(dibujo.a.x, dibujo.b.x), y: Math.min(dibujo.a.y, dibujo.b.y), width: Math.abs(dibujo.b.x - dibujo.a.x), height: Math.abs(dibujo.b.y - dibujo.a.y), class: 'ed-nuevo', 'stroke-width': grosor() });
  if (dibujo && herramienta() !== 'estancia') el('line', { x1: dibujo.a.x, y1: dibujo.a.y, x2: dibujo.b.x, y2: dibujo.b.y, class: 'ed-borrador', 'stroke-width': grosor() * 2 });
}

const herramienta = () => document.querySelector('input[name=herramienta]:checked').value;
const AYUDAS = { estancia: 'Arrastra de una esquina a la opuesta.', puerta: 'Arrastra a lo largo de la pared, de un lado del hueco de la puerta al otro.', ventana: 'Arrastra a lo largo de la pared, de un extremo de la ventana al otro.' };
document.querySelectorAll('input[name=herramienta]').forEach((r) => r.addEventListener('change', () => { $('#ayuda-herramienta').textContent = AYUDAS[herramienta()]; }));

/* Una puerta o ventana se pega a la pared más cercana y queda horizontal o vertical */
function ajustarAbertura(tipo, a, b) {
  const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
  const c0 = horizontal ? (a.y + b.y) / 2 : (a.x + b.x) / 2;
  const bordes = piso.estancias.flatMap((s) => (horizontal ? [s.y, s.y + s.h] : [s.x, s.x + s.w]));
  const cerca = bordes.reduce((m, v) => (Math.abs(v - c0) < Math.abs(m - c0) ? v : m), Infinity);
  const c = Math.abs(cerca - c0) < 0.5 ? cerca : c0;
  const [p, q] = horizontal ? [a.x, b.x] : [a.y, b.y];
  return { id: nuevoId(), tipo, eje: horizontal ? 'h' : 'v', c, a: Math.min(p, q), b: Math.max(p, q) };
}
function listarAberturas() {
  const ul = $('#lista-aberturas');
  ul.innerHTML = '';
  if (!piso.aberturas.length) { ul.innerHTML = '<li class="vacio">Aún no hay ninguna. Sin puertas, en el 3D se pueden atravesar las paredes.</li>'; return; }
  piso.aberturas.forEach((o, i) => {
    const li = document.createElement('li');
    li.innerHTML = '<span class="lista-estancias__n"></span><span class="lista-estancias__m"></span><button type="button" class="enlace-cab">Quitar</button>';
    li.children[0].textContent = `${o.tipo === 'puerta' ? 'Puerta' : 'Ventana'} ${i + 1}`;
    li.children[1].textContent = `${fmt(o.b - o.a)} m de ancho`;
    li.children[2].setAttribute('aria-label', `Quitar ${o.tipo} ${i + 1}`);
    li.children[2].addEventListener('click', () => { piso.aberturas = piso.aberturas.filter((x) => x !== o); listarAberturas(); pintarEditor(); });
    ul.append(li);
  });
}

svg.addEventListener('pointerdown', (e) => {
  if (!piso.plano) return;
  const p = aImagen(e);
  if (!piso.escala) {
    if (puntosEscala.length >= 2) return;
    puntosEscala.push(p); pintarEditor();
    if (puntosEscala.length === 2) { $('#f-escala').hidden = false; $('#escala-m').focus(); }
    return;
  }
  if (pendiente) return;
  svg.setPointerCapture(e.pointerId);
  dibujo = { a: p, b: p }; pintarEditor();
});
svg.addEventListener('pointermove', (e) => { if (dibujo && !pendiente) { dibujo.b = aImagen(e); pintarEditor(); } });
svg.addEventListener('pointerup', () => {
  if (!dibujo || pendiente) return;
  if (herramienta() !== 'estancia') {
    const a = { x: dibujo.a.x * piso.escala, y: dibujo.a.y * piso.escala }, b = { x: dibujo.b.x * piso.escala, y: dibujo.b.y * piso.escala };
    dibujo = null;
    if (Math.hypot(b.x - a.x, b.y - a.y) < 0.4) { pintarEditor(); return; } // demasiado corta para una puerta o ventana
    piso.aberturas.push(ajustarAbertura(herramienta(), a, b));
    pintarEditor(); listarAberturas(); return;
  }
  const w = Math.abs(dibujo.b.x - dibujo.a.x) * piso.escala, h = Math.abs(dibujo.b.y - dibujo.a.y) * piso.escala;
  if (w < 0.4 || h < 0.4) { dibujo = null; pintarEditor(); return; } // un toque, no un rectángulo
  pendiente = { x: Math.min(dibujo.a.x, dibujo.b.x) * piso.escala, y: Math.min(dibujo.a.y, dibujo.b.y) * piso.escala, w, h };
  $('#dib-medidas').textContent = `${fmt(w)} × ${fmt(h)} m (${fmt(w * h)} m²)`;
  $('#f-dibujada').hidden = false; $('#dib-nombre').value = siguienteNombre(); $('#dib-nombre').select(); $('#dib-nombre').focus();
});

$('#f-escala').addEventListener('submit', (e) => {
  e.preventDefault();
  const m = num($('#escala-m').value);
  if (!m) { $('#escala-m').setAttribute('aria-invalid', 'true'); return; }
  const [a, b] = puntosEscala;
  const px = Math.hypot(b.x - a.x, b.y - a.y);
  if (px < 5) { $('#instruccion-plano').textContent = 'Los dos puntos están demasiado juntos. Márcalos otra vez, más separados.'; puntosEscala = []; pintarEditor(); return; }
  piso.escala = m / px;
  puntosEscala = []; $('#f-escala').hidden = true;
  escalaLista();
  pintarEditor();
});
$('#escala-otra').addEventListener('click', () => { puntosEscala = []; $('#f-escala').hidden = true; pintarEditor(); });

$('#f-dibujada').addEventListener('submit', (e) => {
  e.preventDefault();
  const nombre = $('#dib-nombre').value.trim();
  if (!nombre) { $('#dib-nombre').setAttribute('aria-invalid', 'true'); return; }
  piso.estancias.push({ id: nuevoId(), nombre, ...pendiente });
  pendiente = null; dibujo = null; $('#f-dibujada').hidden = true; $('#e-estancias').textContent = '';
  pintarEditor(); listar();
});
$('#dib-cancelar').addEventListener('click', () => { pendiente = null; dibujo = null; $('#f-dibujada').hidden = true; pintarEditor(); });

// Sin plano: medidas escritas, colocadas una al lado de otra
$('#f-manual').addEventListener('submit', (e) => {
  e.preventDefault();
  const nombre = $('#man-nombre').value.trim(), largo = num($('#man-largo').value), ancho = num($('#man-ancho').value);
  ['#man-nombre', '#man-largo', '#man-ancho'].forEach((s) => $(s).removeAttribute('aria-invalid'));
  if (!nombre) { $('#man-nombre').setAttribute('aria-invalid', 'true'); $('#e-estancias').textContent = 'Escribe qué estancia es.'; return; }
  if (!largo || !ancho || largo > 30 || ancho > 30) { (largo ? $('#man-ancho') : $('#man-largo')).setAttribute('aria-invalid', 'true'); $('#e-estancias').textContent = 'Escribe el largo y el ancho en metros, por ejemplo 3,5.'; return; }
  const x = piso.estancias.reduce((s, r) => Math.max(s, r.x + r.w), 0);
  piso.estancias.push({ id: nuevoId(), nombre, x: piso.estancias.length ? x + 0.1 : 0, y: 0, w: largo, h: ancho });
  $('#e-estancias').textContent = '';
  e.target.reset(); $('#man-nombre').value = siguienteNombre(); $('#man-nombre').focus();
  listar();
});

function siguienteNombre() {
  const n = piso.estancias.filter((s) => /^Dormitorio/i.test(s.nombre)).length + 1;
  return `Dormitorio ${n}`;
}
function listar() {
  const ul = $('#lista-estancias');
  ul.innerHTML = '';
  if (!piso.estancias.length) { ul.innerHTML = '<li class="vacio">Aún no hay ninguna.</li>'; return; }
  for (const s of piso.estancias) {
    const li = document.createElement('li');
    li.innerHTML = '<span class="lista-estancias__n"></span><span class="lista-estancias__m"></span><button type="button" class="enlace-cab">Quitar</button>';
    li.children[0].textContent = s.nombre;
    li.children[1].textContent = `${fmt(s.w)} × ${fmt(s.h)} m, ${fmt(s.w * s.h)} m²`;
    li.children[2].setAttribute('aria-label', 'Quitar ' + s.nombre);
    li.children[2].addEventListener('click', () => { piso.estancias = piso.estancias.filter((r) => r !== s); listar(); pintarEditor(); });
    ul.append(li);
  }
}

/* ---------- 4. Dudas ---------- */
$('#f-duda').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('#duda').value.trim();
  if (!t) return;
  piso.dudas.push(t); $('#duda').value = ''; pintarDudas();
});
function pintarDudas() {
  const ul = $('#lista-dudas'); ul.innerHTML = '';
  piso.dudas.forEach((d, i) => {
    const li = document.createElement('li');
    li.innerHTML = '<span></span><button type="button" class="enlace-cab">Quitar</button>';
    li.firstChild.textContent = d;
    li.lastChild.addEventListener('click', () => { piso.dudas.splice(i, 1); pintarDudas(); });
    ul.append(li);
  });
}

/* ---------- 5. Revisar y guardar ---------- */
function resumir() {
  const marcadas = [...document.querySelectorAll('#sugeridas input:checked')].map((i) => i.value);
  const dudas = [...marcadas, ...piso.dudas];
  const sup = piso.estancias.reduce((s, r) => s + r.w * r.h, 0);
  const filas = [
    ['Nombre', piso.nombre],
    ['Anuncio', piso.enlace],
    ['Barrio', piso.barrio],
    ['Precio', piso.precio && `${fmt(piso.precio, 0)} €/mes`],
    ['Superficie del anuncio', piso.m2 && `${fmt(piso.m2, 0)} m²`],
    ['Habitaciones y baños', (piso.habitaciones || piso.banos) && `${piso.habitaciones ?? '?'} habitaciones, ${piso.banos ?? '?'} baños`],
    ['Planta', piso.planta],
    ['Ascensor', piso.ascensor],
    ['Amueblado', piso.amueblado],
    ['Altura del techo', piso.alturaTecho ? `${fmt(piso.alturaTecho)} m` : '2,50 m (provisional)'],
    ['Plano', piso.plano ? 'Sí, con escala' : null],
    ['Estancias', `${piso.estancias.length}, ${fmt(sup)} m² en total${piso.plano ? '' : ' (distribución aproximada)'}`],
    ['Puertas y ventanas', piso.plano
      ? (piso.aberturas.length ? `${piso.aberturas.filter((o) => o.tipo === 'puerta').length} puertas, ${piso.aberturas.filter((o) => o.tipo === 'ventana').length} ventanas` : null)
      : (piso.puertasAuto ? 'Puertas supuestas entre estancias' : null)],
    ['Dudas para el dueño', dudas.length ? `${dudas.length}` : null],
  ];
  const dl = $('#resumen'); dl.innerHTML = '';
  for (const [k, v] of filas) {
    const d = document.createElement('div');
    d.innerHTML = '<dt></dt><dd></dd>';
    d.firstChild.textContent = k;
    if (v) d.lastChild.textContent = v; else { d.lastChild.innerHTML = '<span class="pendiente">[pendiente]</span>'; }
    dl.append(d);
  }
  piso._dudas = dudas;
}

$('#puertas-auto').addEventListener('change', (e) => { piso.puertasAuto = e.target.checked; });

$('#guardar').addEventListener('click', async () => {
  const b = $('#guardar'); b.disabled = true;
  try {
    const { _dudas, ...datos } = piso;
    datos.editado = Date.now();
    await guardar('pisos', { ...datos, dudas: _dudas });
    location.href = 'mi-piso.html?id=' + encodeURIComponent(piso.id);
  } catch {
    $('#e-guardar').textContent = 'Este navegador no ha dejado guardar el piso. Prueba en otro navegador o sin modo privado.';
    b.disabled = false;
  }
});

/* ---------- Editar un piso ya creado (nuevo-piso.html?id=...) ---------- */
const idEditar = new URLSearchParams(location.search).get('id');
if (idEditar) {
  const previo = await leer('pisos', idEditar).catch(() => null);
  if (previo && previo.correo === c.correo) {
    Object.assign(piso, { aberturas: [], puertasAuto: true, ...previo });
    const sugeridas = [...document.querySelectorAll('#sugeridas input')];
    piso.dudas = (previo.dudas || []).filter((d) => { const s = sugeridas.find((i) => i.value === d); if (s) s.checked = true; return !s; });
    pintarDudas();
    const poner = (sel, v) => { if (v != null) $(sel).value = String(v).replace('.', ','); };
    poner('#a-nombre', piso.nombre); poner('#a-enlace', piso.enlace); poner('#a-barrio', piso.barrio); poner('#a-precio', piso.precio);
    poner('#a-m2', piso.m2); poner('#a-hab', piso.habitaciones); poner('#a-banos', piso.banos); poner('#a-planta', piso.planta); poner('#a-techo', piso.alturaTecho);
    document.querySelector(`input[name=ascensor][value="${piso.ascensor || ''}"]`).checked = true;
    document.querySelector(`input[name=amueblado][value="${piso.amueblado || ''}"]`).checked = true;
    $('#puertas-auto').checked = piso.puertasAuto !== false;
    if (piso.plano) { $('#plano-estado').textContent = 'Plano guardado. Si subes otro, tendrás que dibujar las estancias de nuevo.'; $('#subida-plano').classList.add('is-lleno'); $('#seguir-plano').disabled = false; }
    $('#p0-t').textContent = 'Edita el piso';
    document.title = 'Editar el piso en Localizate';
    $('#guardar').textContent = 'Guardar cambios';
    const bb = $('#borrar-piso'); bb.hidden = false;
    bb.addEventListener('click', async () => {
      if (bb.dataset.confirmar !== '1') { bb.dataset.confirmar = '1'; bb.textContent = 'Pulsa otra vez para borrarlo'; setTimeout(() => { bb.dataset.confirmar = ''; bb.textContent = 'Borrar este piso'; }, 4000); return; }
      const fotos = (await leerTodos('puntos').catch(() => [])).filter((f) => f.piso === piso.id);
      for (const f of fotos) await borrar('puntos', f.id);
      await borrar('pisos', piso.id);
      location.href = 'panel.html';
    });
    listar();
  } else {
    $('#p0-t').textContent = 'No se encuentra ese piso';
  }
}

ir(0, true);
