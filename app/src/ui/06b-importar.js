/* ---------- Importar comparando ----------
 * Una copia o un proyecto que ya existe aquí no se escribe encima sin más: se enseña qué cambia y se elige. */
const sinHistorial = (st) => { const c = { ...st }; delete c.historial; return JSON.stringify(c); };
const SECC = [['funciones', 'funciones'], ['activos', 'activos'], ['proveedores', 'proveedores'], ['pruebas', 'pruebas']];
function diferencias(aqui, fichero) {
  const out = [];
  for (const [k, label] of SECC) {
    const a = new Map(aqui[k].map((x) => [x.id, JSON.stringify(x)])); const b = new Map(fichero[k].map((x) => [x.id, JSON.stringify(x)]));
    const mas = [...b.keys()].filter((id) => !a.has(id)).length; const menos = [...a.keys()].filter((id) => !b.has(id)).length; const dist = [...b.keys()].filter((id) => a.has(id) && a.get(id) !== b.get(id)).length;
    if (mas || menos || dist) out.push({ label, mas, menos, dist });
  }
  for (const [k, label] of [['meta', 'datos del proyecto'], ['bcp', 'gestión de crisis'], ['revision', 'revisión'], ['acciones', 'plan de acción'], ['agenda', 'agenda'], ['ctem', 'exposición de CTEM-Nexus']]) if (JSON.stringify(aqui[k] || null) !== JSON.stringify(fichero[k] || null)) out.push({ label, dist: 1, bloque: true });
  return out;
}
function itemImport(id, meta, fichero) {
  const local = id && ws.projects.some((p) => p.id === id) ? store.get(PKEY(id)) : null;
  const base = { id, meta, fichero, nombre: fichero.meta.nombre || fichero.meta.organizacion || meta.nombre || 'Proyecto' };
  if (!local) return { ...base, estado: 'nuevo', eleccion: 'anadir' };
  const aqui = sanitizeState(local); const lm = ws.projects.find((p) => p.id === id);
  if (sinHistorial(aqui) === sinHistorial(fichero)) return { ...base, estado: 'igual', eleccion: 'mantener', aqui: lm.updated };
  return { ...base, estado: 'distinto', aqui: lm.updated, dif: diferencias(aqui, fichero), eleccion: meta.updated && lm.updated && meta.updated > lm.updated ? 'sustituir' : 'mantener' };
}
function abrirImport(items, extra = {}) { ui.importar = { items, perfil: false, ...extra }; go('importar'); }
function compararCopia(raw) {
  flushSave();
  const nws = sanitizeWs(raw.ws); const vistos = new Set(); const items = [];
  for (const p of arr(raw.proyectos, 300)) {
    if (!isObj(p) || !PROJ_ID.test(String(p.id)) || vistos.has(p.id)) continue; const meta = nws.projects.find((x) => x.id === p.id); if (!meta || !isObj(p.state)) continue;
    vistos.add(p.id); items.push(itemImport(p.id, meta, sanitizeState(p.state)));
  }
  if (!items.length && !nws.profile.nombre) { toast('La copia no contiene ningún proyecto válido', 'error'); return; }
  const fuera = ws.projects.filter((p) => !vistos.has(p.id)).length;
  abrirImport(items, { copia: true, nws, fuera, fecha: isoTs(raw.fecha), perfil: !ws.profile.nombre && !ws.projects.length && !!nws.profile.nombre });
}
function compararProyecto(raw) {
  flushSave();
  const st = sanitizeState(raw); const n = norm(st.meta.nombre);
  const perdidos = SECC.reduce((t, [k]) => t + Math.max(0, arr(raw[k], 1e5).length - st[k].length), 0);
  const igual = n && ws.projects.find((p) => p.kind === 'own' && norm(p.nombre) === n);
  if (igual) { const it = itemImport(igual.id, { ...igual, updated: '' }, st); if (it.estado === 'distinto') it.eleccion = 'copia'; abrirImport([it], { perdidos }); return; }
  const f = foto([]); createProject(st);
  ofrecerDeshacer(f, perdidos ? `Proyecto importado: ${plural(perdidos, 'elemento descartado', 'elementos descartados')} por no ser válidos` : 'Proyecto importado');
}
const EST_TXT = { nuevo: ['accent', 'Nuevo'], igual: ['neutral', 'Sin cambios'], distinto: ['warn', 'Distinto'] };
function vImportar() {
  const im = ui.importar;
  const head = pageHead('Copias y proyectos', 'Importar', 'Lo que traiga el fichero se valida y se compara con lo que ya tienes antes de guardar nada.');
  if (!im) return `${head}${zonaSoltar('import-json', 'Suelta aquí un proyecto o una copia', 'JSON de KAIROS o sobre de CTEM-Nexus, hasta 20 MB', true)}`;
  const opc = (it) => (it.estado === 'nuevo' ? [['anadir', 'Añadir'], ['mantener', 'No importar']] : it.estado === 'igual' ? [] : [['mantener', 'Conservar el mío'], ['sustituir', 'Usar el del fichero'], ['copia', 'Guardar los dos']]);
  const dif = (d) => (d.bloque ? `<span class="badge neutral">${d.label}</span>` : `<span class="badge neutral"><span>${d.label}</span>${d.mas ? ` <b class="ok-t">+${d.mas}</b>` : ''}${d.menos ? ` <b class="crit-t">−${d.menos}</b>` : ''}${d.dist ? ` <b>~${d.dist}</b>` : ''}</span>`);
  const fila = (it, i) => `<li class="imp-item"><div class="imp-hd"><b class="no-tr">${esc(it.nombre)}</b><span class="badge ${EST_TXT[it.estado][0]}">${EST_TXT[it.estado][1]}</span></div>
      <small class="muted">${it.estado === 'nuevo' ? `${plural(it.fichero.funciones.length, 'función', 'funciones')} · ${plural(it.fichero.activos.length, 'activo', 'activos')}` : `Aquí: ${fmtDate(it.aqui)}${it.meta.updated ? ` · Fichero: ${fmtDate(it.meta.updated)}` : ''}`}</small>
      ${it.dif ? `<div class="chips dif">${it.dif.map(dif).join('')}</div>` : ''}
      ${opc(it).length ? `<div class="seg" role="group" aria-label="Qué hacer con ${esc(it.nombre)}">${opc(it).map(([v, l]) => `<button type="button" data-act="imp-op" data-i="${i}" data-v="${v}" aria-pressed="${it.eleccion === v}">${l}</button>`).join('')}</div>` : ''}</li>`;
  const n = im.items.filter((it) => it.eleccion !== 'mantener').length;
  return `${head}
  <section class="card"><div class="card-head"><h2>${im.copia ? 'Copia de seguridad' : 'Proyecto que ya existe'}</h2>${im.fecha ? `<span class="muted small">${esc(fmtDate(im.fecha))}</span>` : ''}</div>
    ${im.items.some((x) => x.dif) ? '<p class="muted small">+ solo está en el fichero · − solo está aquí · ~ cambia. «Usar el del fichero» sustituye el proyecto entero.</p>' : ''}
    <ul class="imp-list">${im.items.map(fila).join('')}</ul>
    ${im.copia ? `<div class="set-row"><div><b>Perfil y ajustes del fichero</b><p>Sustituye tu nombre, rol, tema, idioma y reglas activas.</p></div><label class="switch"><input type="checkbox" id="imp-perfil" data-imp="perfil" aria-label="Perfil y ajustes del fichero"${im.perfil ? ' checked' : ''}><span></span></label></div>` : ''}
    ${im.fuera ? `<p class="muted small">${im.fuera === 1 ? 'Tienes 1 proyecto que no está en la copia: se conserva.' : `Tienes ${im.fuera} proyectos que no están en la copia: se conservan.`}</p>` : ''}
    ${im.perdidos ? `<p class="muted small">${im.perdidos === 1 ? '1 elemento del fichero no es válido y se descarta.' : `${im.perdidos} elementos del fichero no son válidos y se descartan.`}</p>` : ''}
    <div class="wz-foot"><button type="button" class="btn ghost" data-act="imp-no">Cancelar</button><button type="button" class="btn primary" data-act="imp-si"${n || im.perfil ? '' : ' disabled'}>${icon('check', 16)}Importar</button></div></section>`;
}
function aplicarImport() {
  const im = ui.importar; if (!im) return;
  const sel = im.items.filter((it) => it.eleccion !== 'mantener'); const f = foto(sel.filter((it) => it.eleccion !== 'copia').map((it) => it.id), im.perfil);
  const ahora = new Date().toISOString(); let ultimo = null;
  for (const it of sel) {
    const st = it.fichero; const nuevo = it.eleccion === 'copia'; const id = nuevo ? 'p-' + uid() : it.id;
    if (nuevo) { st.meta.nombre = s(`${it.nombre} (importado)`, 200); delete st.caseId; }
    store.set(PKEY(id), st); const m = { ...it.meta, id, nombre: st.meta.nombre || it.nombre, organizacion: st.meta.organizacion, categoria: st.meta.categoria, created: it.meta.created || ahora, updated: nuevo || !it.meta.updated ? ahora : it.meta.updated };
    if (nuevo) { m.kind = 'own'; delete m.caseId; }
    const i = ws.projects.findIndex((p) => p.id === id); if (i >= 0) ws.projects[i] = m; else ws.projects.push(m);
    ultimo = id;
  }
  if (im.perfil) { ws.profile = im.nws.profile; ws.settings = im.nws.settings; ws.profileDone = true; }
  ws.onboarded = true; ws = sanitizeWs(ws); saveWs(); applyTheme(); ui.importar = null; ui.sim = null;
  // El proyecto abierto se vuelve a leer: puede ser uno de los sustituidos
  const abre = sel.length === 1 ? ultimo : ws.activeId; state = null;
  if (abre && store.get(PKEY(abre))) { ws.activeId = abre; state = sanitizeState(store.get(PKEY(abre))); saveWs(); }
  recompute(); go(sel.length === 1 ? 'panel' : 'inicio');
  ofrecerDeshacer(f, sel.length ? `Importado: ${plural(sel.length, 'proyecto', 'proyectos')}` : 'Perfil y ajustes importados');
}

/* Zona de soltar: botón que abre el selector y destino de arrastre. Inspirada en dynamic-drop-zone de Pin UI (MIT). */
const zonaSoltar = (act, t, d, grande) => `<button type="button" class="soltar${grande ? ' grande' : ''}" data-act="${act}" data-soltar><span class="so-ic" aria-hidden="true"><i></i><i></i>${icon('upload', 22)}</span><b class="so-t">${t}</b><b class="so-d" aria-hidden="true">Suelta para importar</b><span>${d}</span><em>o elige un fichero</em></button>`;
const leerFichero = (f) => { if (checkSize(f, LIM.fileJson, 'El fichero es')) readText(f, importProyecto); };
let arrastre = 0;
const traeFicheros = (ev) => ev.dataTransfer && [...ev.dataTransfer.types].includes('Files');
document.addEventListener('dragenter', (ev) => { if (!traeFicheros(ev)) return; ev.preventDefault(); arrastre++; document.documentElement.setAttribute('data-arrastra', ''); });
document.addEventListener('dragover', (ev) => { if (!traeFicheros(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'copy'; });
document.addEventListener('dragleave', (ev) => { if (!traeFicheros(ev)) return; arrastre = Math.max(0, arrastre - 1); if (!arrastre) document.documentElement.removeAttribute('data-arrastra'); });
document.addEventListener('drop', (ev) => {
  if (!traeFicheros(ev)) return; ev.preventDefault(); arrastre = 0; document.documentElement.removeAttribute('data-arrastra');
  const fs = [...ev.dataTransfer.files]; if (fs.length > 1) { toast('Suelta un solo fichero', 'error'); return; } if (fs[0]) leerFichero(fs[0]);
});
