/* Registro de prueba: la cuenta y el progreso se guardan solo en este navegador (localStorage).
   No hay contraseña ni servidor: sirve para enseñar el flujo del MVP, no es una cuenta real. */

const CLAVE = 'localizate.cuenta';
const PROGRESO = 'localizate.progreso';

export function cuenta() {
  try { return JSON.parse(localStorage.getItem(CLAVE)); } catch { return null; }
}
export function crearCuenta({ nombre, correo, estudios }) {
  const c = { nombre: nombre.trim(), correo: correo.trim().toLowerCase(), estudios: (estudios || '').trim(), creada: new Date().toISOString() };
  localStorage.setItem(CLAVE, JSON.stringify(c));
  return c;
}
export function salir() { localStorage.removeItem(CLAVE); }

export function progreso() {
  try { return JSON.parse(localStorage.getItem(PROGRESO)) || {}; } catch { return {}; }
}
export function marcar(paso) {
  const p = progreso();
  if (p[paso]) return;
  p[paso] = new Date().toISOString();
  localStorage.setItem(PROGRESO, JSON.stringify(p));
}

/* Páginas que piden cuenta: si no hay, se va al registro y luego vuelve */
export function exigirCuenta() {
  const c = cuenta();
  if (!c) {
    const volver = location.pathname.split('/').pop() || 'panel.html';
    location.replace('entrar.html?volver=' + encodeURIComponent(volver));
  }
  return c;
}

/* Cabecera común: muestra "Entrar" o el nombre con "Mi panel" y "Salir" */
export function pintarCabecera() {
  const zona = document.querySelector('[data-cuenta]');
  if (!zona) return;
  const c = cuenta();
  if (!c) { zona.innerHTML = '<a class="enlace-cab" href="entrar.html">Entrar</a>'; return; }
  zona.innerHTML = '<a class="enlace-cab" href="panel.html">Mi panel</a><button type="button" class="enlace-cab" data-salir>Salir</button>';
  zona.querySelector('[data-salir]').addEventListener('click', () => { salir(); location.href = 'index.html'; });
}
