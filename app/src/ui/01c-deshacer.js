/* ---------- Deshacer ----------
 * Antes de algo que borra o sustituye datos se guarda una foto de los proyectos afectados. Se puede volver a ella
 * mientras no se edite nada más: así deshacer nunca se lleva por delante un cambio posterior. */
let deshacer = null;
function foto(ids, conPerfil = false) {
  flushSave();
  return { conPerfil, ws: clone(ws), docs: ids.map((id) => { const d = store.get(PKEY(id)); return [id, d ? clone(d) : null]; }) };
}
function ofrecerDeshacer(f, msg) { deshacer = f; toast(msg, null, { act: 'deshacer', label: 'Deshacer' }); }
const olvidarDeshacer = () => { if (!deshacer) return; deshacer = null; if ($('#toast [data-act="deshacer"]')) $('#toast').hidden = true; };
function revertir() {
  const f = deshacer; if (!f) return;
  deshacer = null; clearTimeout(saveT); saveT = null;
  const antes = new Set(f.ws.projects.map((p) => p.id));
  for (const p of ws.projects) if (!antes.has(p.id)) store.del(PKEY(p.id)); // lo que creó la acción
  for (const [id, d] of f.docs) if (d) store.set(PKEY(id), d); else store.del(PKEY(id));
  const prev = sanitizeWs(f.ws);
  ws = f.conPerfil ? prev : { ...ws, projects: prev.projects, activeId: prev.activeId };
  saveWs(); applyTheme();
  const st = ws.activeId && store.get(PKEY(ws.activeId)); if (st) state = sanitizeState(st); else { state = null; ws.activeId = null; }
  ui.importar = null; ui.sim = null; recompute();
  if (!state && PROJECT_VIEWS.includes(ui.view)) go('inicio'); else if (ui.view === 'importar') go(state ? 'panel' : 'inicio'); else render();
  toast('Cambio deshecho');
}
