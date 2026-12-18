/* Render realista con IA, como reRender: se toma la vista actual del 3D y un servicio de IA de imágenes
   la convierte en una imagen realista. La llamada sale directamente desde el navegador con la clave
   que escribe el propio estudiante (MVP: no hay servidor). El resultado es orientativo. */

const MODELOS = { gemini: 'gemini-2.5-flash-image', openai: 'gpt-image-2.5-flare' }; // se pueden cambiar en el formulario
const PROMPT = 'Convierte esta captura de un modelo 3D de un piso en una fotografía de interior realista. '
  + 'Mantén exactamente la misma perspectiva, la posición y el tamaño de paredes, puertas, ventanas y muebles, '
  + 'y los materiales: suelo de baldosa terracota (o gris en cocina y baño), paredes blancas, puertas de madera. '
  + 'Añade solo luz natural realista, sombras suaves y texturas creíbles. No añadas, quites ni muevas muebles u objetos. '
  + 'No pongas personas ni texto.';
const GUARDADA = 'localizate.render.ajustes';

export function iniciarRenderIA({ capturar, alHecho }) {
  const d = document.getElementById('render-ia');
  const q = (s) => d.querySelector(s);
  // Las imágenes se crean aquí: no tienen contenido hasta que se captura la vista y llega el render
  const crearImg = (sel, alt) => { const i = document.createElement('img'); i.id = sel.slice(1); i.alt = alt; i.hidden = true; q(sel).replaceWith(i); return i; };
  const original = crearImg('#ria-original', 'Vista del 3D que se va a convertir');
  const resultado = crearImg('#ria-resultado', 'Render realista hecho con IA');
  const hueco = q('#ria-hueco');
  const form = q('#ria-form'), modelo = q('#ria-modelo'), clave = q('#ria-clave'), recordar = q('#ria-recordar');
  const prompt = q('#ria-prompt'), estado = q('#ria-estado'), crear = q('#ria-crear'), descargar = q('#ria-descargar');
  let vista = null;

  const ajustes = (() => { try { return JSON.parse(localStorage.getItem(GUARDADA)) || {}; } catch { return {}; } })();
  const servicio = () => form.querySelector('input[name=servicio]:checked').value;
  if (ajustes.servicio) form.querySelector(`input[value=${ajustes.servicio}]`).checked = true;
  modelo.value = ajustes.modelo?.[servicio()] || MODELOS[servicio()];
  if (ajustes.clave) { clave.value = ajustes.clave; recordar.checked = true; }
  prompt.value = PROMPT;
  form.querySelectorAll('input[name=servicio]').forEach((r) => r.addEventListener('change', () => {
    modelo.value = ajustes.modelo?.[servicio()] || MODELOS[servicio()];
  }));

  function abrir() {
    vista = capturar();
    original.src = vista; original.hidden = false;
    estado.textContent = '';
    d.showModal();
  }
  d.querySelector('[data-cerrar]').addEventListener('click', () => d.close());
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!clave.value.trim()) { estado.textContent = 'Falta la clave de API. Créala en la web de Gemini u OpenAI y pégala aquí.'; clave.focus(); return; }
    // Guardar preferencias (la clave solo si se pide)
    const nuevos = { servicio: servicio(), modelo: { ...(ajustes.modelo || {}), [servicio()]: modelo.value.trim() } };
    if (recordar.checked) nuevos.clave = clave.value.trim();
    Object.assign(ajustes, nuevos); if (!recordar.checked) delete ajustes.clave;
    localStorage.setItem(GUARDADA, JSON.stringify(ajustes));

    crear.disabled = true; crear.setAttribute('aria-busy', 'true');
    estado.textContent = 'Creando el render… puede tardar hasta un minuto.';
    try {
      const url = servicio() === 'gemini'
        ? await conGemini(vista, prompt.value, modelo.value.trim(), clave.value.trim())
        : await conOpenAI(vista, prompt.value, modelo.value.trim(), clave.value.trim());
      resultado.src = url; resultado.hidden = false; hueco.hidden = true;
      descargar.href = url; descargar.hidden = false;
      estado.textContent = 'Render listo. Recuerda que es orientativo: la IA puede haber inventado detalles.';
      alHecho?.();
    } catch (err) {
      estado.textContent = err.message;
    } finally {
      crear.disabled = false; crear.removeAttribute('aria-busy');
    }
  });

  return { abrir };
}

const b64 = (dataUrl) => dataUrl.split(',')[1];

async function respuesta(r, servicio) {
  let j = null; try { j = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok) {
    const msg = j?.error?.message || `error ${r.status}`;
    if (r.status === 401 || r.status === 403) throw new Error(`${servicio} ha rechazado la clave de API. Revisa que esté bien copiada y activa. (${msg})`);
    if (r.status === 404) throw new Error(`${servicio} no encuentra el modelo. Cambia el nombre del modelo por uno de imagen disponible en tu cuenta. (${msg})`);
    if (r.status === 429) throw new Error(`${servicio} dice que has superado el límite o no tienes saldo. (${msg})`);
    throw new Error(`${servicio} no ha podido crear el render: ${msg}`);
  }
  return j;
}

async function conGemini(vista, prompt, modelo, clave) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelo)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': clave },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'image/jpeg', data: b64(vista) } }] }],
      generationConfig: { responseModalities: ['TEXT', 'IMAGE'] },
    }),
  }).catch(() => { throw new Error('No se ha podido conectar con Gemini. Revisa tu conexión a internet.'); });
  const j = await respuesta(r, 'Gemini');
  const parte = j?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData || p.inline_data);
  const img = parte?.inlineData || parte?.inline_data;
  if (!img) throw new Error('Gemini ha respondido sin imagen. Prueba otra vez o usa otro modelo de imagen.');
  return `data:${img.mimeType || img.mime_type || 'image/png'};base64,${img.data}`;
}

async function conOpenAI(vista, prompt, modelo, clave) {
  const blob = await (await fetch(vista)).blob();
  const fd = new FormData();
  fd.append('model', modelo); fd.append('prompt', prompt); fd.append('image', blob, 'vista.jpg');
  const r = await fetch('https://api.openai.com/v1/images/edits', {
    method: 'POST', headers: { Authorization: `Bearer ${clave}` }, body: fd,
  }).catch(() => { throw new Error('No se ha podido conectar con OpenAI. Revisa tu conexión a internet.'); });
  const j = await respuesta(r, 'OpenAI');
  const d = j?.data?.[0];
  if (d?.b64_json) return `data:image/png;base64,${d.b64_json}`;
  if (d?.url) return d.url;
  throw new Error('OpenAI ha respondido sin imagen. Prueba otra vez o usa otro modelo.');
}
