/* Datos del piso de Calle de Giménez i Costa (La Torre, València), en milímetros.
   x = largo (0 a 17.030), v = fondo leído de arriba abajo (0 a 5.410).
   Salen del plano del anuncio (contenido/idealista-113277061/notas.md).
   Los usan la portada (plano dibujado), el visor 3D y el visor de fotos 360°. */

export const PISO = {
  id: 'idealista-113277061',
  calle: 'Calle de Giménez i Costa',
  barrio: 'La Torre, València',
  precio: '1.000 €/mes',
  superficie: '89 m² construidos, 73 m² útiles',
  distribucion: '5 habitaciones, 1 baño, balcón',
  planta: '5ª exterior, sin ascensor',
  anuncio: 'https://www.idealista.com/inmueble/113277061/',
  largo: 17030, fondo: 5410,
};

/* ---------------- Estancias, puertas y marcas ---------------- */
export const SALAS = {
  balcon:    { nombre: 'Balcón',       r: [[80, 1120, 120, 5290]] },
  dorm1:     { nombre: 'Dormitorio 1', r: [[1260, 5040, 60, 2540]] },
  dorm2:     { nombre: 'Dormitorio 2', r: [[1260, 5040, 2660, 5350]] },
  recibidor: { nombre: 'Recibidor',    r: [[5160, 5900, 1240, 4300], [5900, 6600, 1240, 2900]] },
  pasillo:   { nombre: 'Pasillo',      r: [[5160, 11100, 4360, 5350]] },
  dorm3:     { nombre: 'Dormitorio 3', r: [[6710, 9140, 1240, 4240]] },
  bano:      { nombre: 'Baño',         r: [[9260, 10690, 1820, 4240]] },
  cocina:    { nombre: 'Cocina',       r: [[11210, 14290, 2700, 5350], [10810, 12990, 1820, 3400], [11210, 12990, 1820, 2700]] },
  dorm4:     { nombre: 'Dormitorio 4', r: [[13110, 16970, 60, 2580]] },
  dorm5:     { nombre: 'Dormitorio 5', r: [[14410, 16970, 2700, 5350]] },
};

// [sala A, sala B, x, v, orientación de la pared: 'x' = pared vertical en el plano, 'v' = horizontal, ancho]
export const PUERTAS = [
  ['balcon', 'dorm1', 1200, 850, 'x', 900], ['balcon', 'dorm2', 1200, 3450, 'x', 900],
  ['dorm1', 'recibidor', 5100, 2200, 'x', 800], ['dorm2', 'pasillo', 5100, 4900, 'x', 800],
  ['recibidor', 'pasillo', 5530, 4330, 'v', 700], ['dorm3', 'pasillo', 8725, 4300, 'v', 750],
  ['bano', 'pasillo', 9850, 4300, 'v', 700], ['pasillo', 'cocina', 11150, 4800, 'x', 1000],
  ['cocina', 'dorm4', 13650, 2640, 'v', 800], ['cocina', 'dorm5', 14350, 4900, 'x', 800],
];

export const MARCAS = [
  { id: 'dorm3', x: 8600, v: 1900, texto: 'Dormitorio 3: su ventana da al hueco de la escalera o patio.' },
  { id: 'dorm5', x: 15690, v: 4000, texto: 'Dormitorio 5: mide 6,45 m².' },
  { id: 'entrada', x: 5850, v: 1500, texto: 'Entrada: 5º sin ascensor.' },
  { id: 'cocina', x: 12300, v: 3900, texto: 'Cocina: anunciada como reformada, pero sin equipar.' },
  { id: 'muebles', x: 3150, v: 1300, texto: 'Muebles: el anuncio dice sin amueblar, pero hay camas en las fotos.' },
];

export const enRect = (x, v, [x1, x2, v1, v2]) => x >= x1 && x <= x2 && v >= v1 && v <= v2;
export function salaDe(x, v) {
  for (const [id, s] of Object.entries(SALAS)) if (s.r.some((r) => enRect(x, v, r))) return id;
  return null;
}

// Paredes para dibujar el plano en 2D: [x1, v1, x2, v2, grosor]
export const MUROS = [
  [0, 0, 5100, 0, 250], [5100, 0, 5100, 1180, 250], [5100, 1180, 9250, 1180, 250], [9250, 1180, 9850, 1760, 250],
  [9850, 1760, 13050, 1760, 250], [13050, 1760, 13050, 0, 250], [13050, 0, 17030, 0, 250], [17030, 0, 17030, 5410, 250],
  [17030, 5410, 0, 5410, 250],
  [1200, 0, 1200, 5410, 100], [1200, 2600, 5100, 2600, 100], [5100, 1180, 5100, 5410, 100], [6650, 1180, 6650, 4300, 100],
  [5950, 2950, 6650, 2950, 100], [5950, 2950, 5950, 4300, 100], [6650, 4300, 11150, 4300, 100], [9200, 1500, 9200, 4300, 100],
  [10750, 1760, 10750, 3450, 100], [10750, 3450, 11150, 3450, 100], [11150, 3450, 11150, 4300, 100],
  [13050, 1760, 13050, 2640, 100], [13050, 2640, 17030, 2640, 100], [14350, 2640, 14350, 5410, 100],
];
