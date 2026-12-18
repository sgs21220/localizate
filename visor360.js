import * as THREE from 'three';

/* Visor de fotos 360° propias.
   El estudiante sube una foto 360° (equirectangular, proporción 2:1), toca en el plano
   dónde la hizo y puede marcar desperfectos tocando sobre la foto.
   Todo se guarda solo en este navegador (IndexedDB): no se envía a ningún sitio. */

import { leerTodos, guardar as guardarEn, borrar as borrarDe, nuevoId } from './db.js';

const guardar = (p) => guardarEn('puntos', p);
const borrar = (id) => borrarDe('puntos', id);

export function crearVisor({ contenedor, salas, salaDe, lista, piso = 'idealista-113277061', largo = 17030, fondo = 5410 }) {
  const PISO = piso, L = largo, F = fondo;
  contenedor.innerHTML = `
    <canvas class="p360__lienzo" aria-label="Foto 360°. Arrastra para mirar alrededor."></canvas>
    <div class="p360__notas"></div>
    <div class="p360__barra">
      <label class="p360__btn"><input type="file" accept="image/jpeg,image/png,image/webp" class="visually-hidden">Añadir foto 360°</label>
      <button type="button" class="p360__btn" data-accion="marcar" aria-pressed="false" disabled>Marcar desperfecto</button>
      <button type="button" class="p360__btn p360__btn--quieto" data-accion="quitar" disabled>Quitar esta foto</button>
    </div>
    <p class="p360__aviso" aria-live="polite"></p>
    <div class="p360__vacio">
      <p><strong>Aún no hay fotos 360° de este piso.</strong></p>
      <p>Haz una foto 360° en cada estancia (con una cámara 360° o el modo panorámica del móvil), súbela con “Añadir foto 360°” y toca en el plano dónde la hiciste.</p>
    </div>
    <svg class="p360__plano" viewBox="-200 -200 ${L + 400} ${F + 400}" role="group" aria-label="Plano: fotos 360° del piso"></svg>
    <form class="p360__form" hidden>
      <label for="p360-texto">¿Qué has visto aquí?</label>
      <textarea id="p360-texto" rows="3" required placeholder="Por ejemplo: mancha de humedad en la esquina del techo"></textarea>
      <div class="p360__form-b"><button type="submit" class="p360__btn">Guardar</button><button type="button" class="p360__btn p360__btn--quieto" data-accion="cancelar">Cancelar</button></div>
    </form>
    <div class="p360__nota-ver" hidden role="dialog" aria-label="Desperfecto"><p></p><button type="button" class="p360__btn p360__btn--quieto" data-accion="borrar-nota">Borrar nota</button> <button type="button" class="p360__btn p360__btn--quieto" data-accion="cerrar-nota">Cerrar</button></div>`;

  const q = (s) => contenedor.querySelector(s);
  const canvas = q('.p360__lienzo'), capa = q('.p360__notas'), aviso = q('.p360__aviso');
  const svg = q('.p360__plano'), vacio = q('.p360__vacio'), form = q('.p360__form'), texto = q('#p360-texto');
  const verNota = q('.p360__nota-ver');
  const bMarcar = q('[data-accion=marcar]'), bQuitar = q('[data-accion=quitar]'), input = q('input[type=file]');

  /* ---------- Escena ---------- */
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(new THREE.Color(getComputedStyle(document.documentElement).getPropertyValue('--color-ink').trim() || '#1F4D3A'));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(75, 1, 0.1, 200);
  const esfera = new THREE.Mesh(new THREE.SphereGeometry(50, 64, 40), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  esfera.geometry.scale(-1, 1, 1); // vemos la foto desde dentro
  esfera.visible = false;
  scene.add(esfera);

  let puntos = [], actual = null, pendiente = null, marcando = false, notaAbierta = null, nuevaDir = null;
  let yaw = 0, pitch = 0, activo = false;
  const ray = new THREE.Raycaster();
  const tmp = new THREE.Vector3();

  function ajustar() {
    const w = contenedor.clientWidth, h = contenedor.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  new ResizeObserver(ajustar).observe(contenedor);

  function decir(t) { aviso.textContent = t; }

  /* ---------- Plano pequeño ---------- */
  function dibujarPlano() {
    const ns = 'http://www.w3.org/2000/svg';
    svg.innerHTML = '';
    for (const [id, s] of Object.entries(salas)) {
      for (const [x1, x2, v1, v2] of s.r) {
        const r = document.createElementNS(ns, 'rect');
        Object.entries({ x: x1, y: v1, width: x2 - x1, height: v2 - v1, class: 'p360__sala' }).forEach(([k, v]) => r.setAttribute(k, v));
        svg.append(r);
      }
      const [x1, x2, v1, v2] = s.r[0];
      const t = document.createElementNS(ns, 'text');
      t.setAttribute('x', (x1 + x2) / 2); t.setAttribute('y', (v1 + v2) / 2 + 160); t.setAttribute('class', 'p360__etq');
      t.textContent = s.nombre.replace('Dormitorio ', 'D');
      if (id !== 'pasillo') svg.append(t);
    }
    for (const p of puntos) {
      const c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', p.x); c.setAttribute('cy', p.v); c.setAttribute('r', 260);
      c.setAttribute('class', 'p360__punto' + (actual?.id === p.id ? ' is-actual' : ''));
      c.setAttribute('tabindex', '0'); c.setAttribute('role', 'button');
      c.setAttribute('aria-label', `Foto 360° en ${salas[p.sala]?.nombre || 'el piso'}${p.notas.length ? `, ${p.notas.length} desperfectos` : ''}`);
      const abrir = (e) => { e.stopPropagation(); if (!pendiente) mostrar(p); };
      c.addEventListener('click', abrir);
      c.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); abrir(e); } });
      svg.append(c);
    }
    svg.classList.toggle('is-colocando', !!pendiente);
  }

  // Colocar una foto nueva tocando el plano
  svg.addEventListener('click', async (e) => {
    if (!pendiente) return;
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse());
    const sala = salaDe(pt.x, pt.y);
    if (!sala) { decir('Ese punto está fuera del piso. Toca dentro de una estancia.'); return; }
    const p = { id: nuevoId(), piso: PISO, x: Math.round(pt.x), v: Math.round(pt.y), sala, blob: pendiente, notas: [], creado: Date.now() };
    pendiente = null;
    await guardar(p);
    puntos.push(p);
    await mostrar(p);
    decir(`Foto guardada en ${salas[sala].nombre}. Arrastra para mirar alrededor.`);
  });

  /* ---------- Mostrar una foto ---------- */
  async function mostrar(p) {
    actual = p; cerrarNota(); form.hidden = true;
    const url = URL.createObjectURL(p.blob);
    const tex = await new THREE.TextureLoader().loadAsync(url);
    URL.revokeObjectURL(url);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    esfera.material.map?.dispose();
    esfera.material.map = tex; esfera.material.needsUpdate = true;
    esfera.visible = true;
    yaw = 0; pitch = 0; camera.fov = 75; camera.updateProjectionMatrix();
    const ratio = tex.image.width / tex.image.height;
    if (Math.abs(ratio - 2) > 0.15) decir('Esta foto no parece 360° (debería medir el doble de ancho que de alto), así que se verá deformada.');
    else decir(`Estás en: ${salas[p.sala].nombre}. Arrastra para mirar alrededor.`);
    pintarNotas(); estadoBotones(); dibujarPlano(); listar();
  }

  function estadoBotones() {
    vacio.hidden = !!actual || !!pendiente;
    bMarcar.disabled = !actual; bQuitar.disabled = !actual;
    bMarcar.setAttribute('aria-pressed', String(marcando));
    canvas.classList.toggle('is-marcando', marcando);
  }

  /* ---------- Notas de desperfectos ---------- */
  function pintarNotas() {
    capa.innerHTML = '';
    if (!actual) return;
    actual.notas.forEach((n, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'marca'; b.textContent = '!';
      b.setAttribute('aria-label', 'Desperfecto: ' + n.texto); b.title = n.texto;
      b._dir = new THREE.Vector3(...n.dir);
      b.addEventListener('click', () => abrirNota(i));
      capa.append(b);
    });
  }
  function abrirNota(i) {
    notaAbierta = i;
    verNota.querySelector('p').textContent = actual.notas[i].texto;
    verNota.hidden = false;
  }
  function cerrarNota() { notaAbierta = null; verNota.hidden = true; }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const t = texto.value.trim();
    if (!t || !nuevaDir) return;
    actual.notas.push({ id: nuevoId(), dir: nuevaDir.toArray().map((n) => +n.toFixed(4)), texto: t });
    await guardar(actual);
    form.hidden = true; texto.value = ''; nuevaDir = null;
    marcando = false; estadoBotones(); pintarNotas(); dibujarPlano(); listar();
    decir('Desperfecto guardado.');
  });
  contenedor.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-accion]')?.dataset.accion;
    if (!a) return;
    if (a === 'marcar') { marcando = !marcando; estadoBotones(); decir(marcando ? 'Toca en la foto el sitio del desperfecto.' : ''); }
    if (a === 'cancelar') { form.hidden = true; nuevaDir = null; marcando = false; estadoBotones(); decir(''); }
    if (a === 'cerrar-nota') cerrarNota();
    if (a === 'borrar-nota' && notaAbierta !== null) {
      actual.notas.splice(notaAbierta, 1); await guardar(actual); cerrarNota(); pintarNotas(); dibujarPlano(); listar(); decir('Nota borrada.');
    }
    if (a === 'quitar' && actual) {
      if (bQuitar.dataset.confirmar !== '1') { bQuitar.dataset.confirmar = '1'; bQuitar.textContent = 'Pulsa otra vez para quitarla'; setTimeout(() => { bQuitar.dataset.confirmar = ''; bQuitar.textContent = 'Quitar esta foto'; }, 4000); return; }
      bQuitar.dataset.confirmar = ''; bQuitar.textContent = 'Quitar esta foto';
      await borrar(actual.id);
      puntos = puntos.filter((p) => p.id !== actual.id);
      actual = null; esfera.visible = false;
      if (puntos.length) await mostrar(puntos[puntos.length - 1]); else { pintarNotas(); estadoBotones(); dibujarPlano(); listar(); }
      decir('Foto quitada de este navegador.');
    }
  });

  input.addEventListener('change', () => {
    const f = input.files[0]; input.value = '';
    if (!f) return;
    if (!f.type.startsWith('image/')) { decir('Ese archivo no es una imagen.'); return; }
    pendiente = f; marcando = false; estadoBotones(); dibujarPlano();
    decir('Ahora toca en el plano el sitio donde hiciste la foto.');
  });

  /* ---------- Mirar: arrastrar, rueda y pellizco ---------- */
  const dedos = new Map(); let ini = null, distPinza = 0;
  canvas.addEventListener('pointerdown', (e) => {
    try { canvas.setPointerCapture(e.pointerId); } catch { /* algunos navegadores no lo permiten */ }
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    ini = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (dedos.size === 2) { const [a, b] = [...dedos.values()]; distPinza = Math.hypot(a.x - b.x, a.y - b.y); }
  });
  canvas.addEventListener('pointermove', (e) => {
    const prev = dedos.get(e.pointerId); if (!prev) return;
    dedos.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (dedos.size === 2) {
      const [a, b] = [...dedos.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
      zoom((distPinza - d) * 0.15); distPinza = d; return;
    }
    const k = camera.fov / canvas.clientHeight * (Math.PI / 180);
    yaw += (e.clientX - prev.x) * k; pitch = THREE.MathUtils.clamp(pitch + (e.clientY - prev.y) * k, -1.45, 1.45);
  });
  const soltar = (e) => {
    dedos.delete(e.pointerId);
    const corto = ini && Math.hypot(e.clientX - ini.x, e.clientY - ini.y) < 6;
    if (corto && marcando && actual && dedos.size === 0) {
      const r = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
      nuevaDir = ray.ray.direction.clone().normalize();
      form.hidden = false; texto.focus();
    }
    ini = null;
  };
  canvas.addEventListener('pointerup', soltar); canvas.addEventListener('pointercancel', soltar);
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY * 0.03); }, { passive: false });
  function zoom(d) { camera.fov = THREE.MathUtils.clamp(camera.fov + d, 30, 90); camera.updateProjectionMatrix(); }
  canvas.tabIndex = 0;
  canvas.addEventListener('keydown', (e) => {
    const paso = 0.08;
    if (e.key === 'ArrowLeft') yaw += paso; else if (e.key === 'ArrowRight') yaw -= paso;
    else if (e.key === 'ArrowUp') pitch = Math.min(1.45, pitch + paso); else if (e.key === 'ArrowDown') pitch = Math.max(-1.45, pitch - paso);
    else if (e.key === '+') zoom(-5); else if (e.key === '-') zoom(5); else return;
    e.preventDefault();
  });

  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  function bucle() {
    euler.set(pitch, yaw, 0); camera.quaternion.setFromEuler(euler);
    renderer.render(scene, camera);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    for (const b of capa.children) {
      tmp.copy(b._dir).multiplyScalar(40).project(camera);
      const ve = tmp.z < 1 && Math.abs(tmp.x) < 1.05 && Math.abs(tmp.y) < 1.05;
      b.hidden = !ve;
      if (ve) b.style.transform = `translate(${(tmp.x + 1) / 2 * w}px, ${(1 - tmp.y) / 2 * h}px) translate(-50%, -50%)`;
    }
  }

  /* ---------- Lista de desperfectos en la carpeta ---------- */
  function listar() {
    const todas = puntos.flatMap((p) => p.notas.map((n, i) => ({ p, n, i })));
    lista.innerHTML = '';
    if (!todas.length) {
      lista.innerHTML = '<p class="vacio">Aún no hay desperfectos marcados. En “Mis fotos 360°”, abre una foto y pulsa “Marcar desperfecto”.</p>';
      return;
    }
    const ol = document.createElement('ol'); ol.className = 'preguntas';
    for (const { p, n, i } of todas) {
      const li = document.createElement('li');
      const b = document.createElement('button'); b.type = 'button'; b.className = 'pregunta';
      b.innerHTML = '<span class="excl" aria-hidden="true">!</span><span><strong></strong> </span>';
      b.querySelector('strong').textContent = salas[p.sala].nombre + ':';
      b.lastChild.append(n.texto);
      b.addEventListener('click', async () => {
        contenedor.dispatchEvent(new CustomEvent('pedir-vista', { bubbles: true }));
        if (actual?.id !== p.id) await mostrar(p);
        const d = new THREE.Vector3(...n.dir); yaw = Math.atan2(-d.x, -d.z); pitch = Math.asin(THREE.MathUtils.clamp(d.y, -1, 1));
        abrirNota(i);
      });
      li.append(b); ol.append(li);
    }
    lista.append(ol);
  }

  async function cargar() {
    try { puntos = (await leerTodos('puntos')).filter((p) => p.piso === PISO).sort((a, b) => a.creado - b.creado); }
    catch { puntos = []; decir('Este navegador no deja guardar fotos: se perderán al recargar.'); }
    dibujarPlano(); listar(); estadoBotones();
    if (puntos.length && !actual) await mostrar(puntos[0]);
  }
  cargar();

  return {
    activar() { activo = true; ajustar(); renderer.setAnimationLoop(bucle); },
    desactivar() { activo = false; renderer.setAnimationLoop(null); cerrarNota(); form.hidden = true; marcando = false; estadoBotones(); },
    get activo() { return activo; },
  };
}
