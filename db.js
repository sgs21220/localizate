/* Base de datos del navegador (IndexedDB) común a toda la web.
   - pisos:  los pisos que añade cada estudiante (datos, plano, estancias, dudas)
   - puntos: las fotos 360° y sus desperfectos (de cualquier piso)
   Todo se queda en este navegador: no se envía a ningún servidor. */

const NOMBRE = 'localizate', VERSION = 2;

export function abrirDB() {
  return new Promise((ok, mal) => {
    const r = indexedDB.open(NOMBRE, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      if (!db.objectStoreNames.contains('puntos')) db.createObjectStore('puntos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('pisos')) db.createObjectStore('pisos', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => mal(r.error);
  });
}

async function tx(almacen, modo, fn) {
  const db = await abrirDB();
  return new Promise((ok, mal) => {
    const t = db.transaction(almacen, modo);
    const peticion = fn(t.objectStore(almacen));
    t.oncomplete = () => ok(peticion?.result);
    t.onerror = () => mal(t.error);
  });
}

export const leerTodos = (almacen) => tx(almacen, 'readonly', (s) => s.getAll());
export const leer = (almacen, id) => tx(almacen, 'readonly', (s) => s.get(id));
export const guardar = (almacen, obj) => tx(almacen, 'readwrite', (s) => s.put(obj));
export const borrar = (almacen, id) => tx(almacen, 'readwrite', (s) => s.delete(id));
export const nuevoId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
