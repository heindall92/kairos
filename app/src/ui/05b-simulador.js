/* ---------- Simulador: ¿y si cae algo?, ¿y si se mejora algo? ----------
 * Nada de lo que se prueba aquí cambia el proyecto hasta pulsar «Aplicar al plan». */
const SIM_IC = { total: 'zap', ransomware: 'lock', sede: 'building', activos: 'server', proveedor: 'handshake' };
const MOTIVO = {
  'sin-copia': 'guarda datos y no tiene copia definida', 'copia-cifrable': 'su copia no es inmutable: el ataque también puede cifrarla',
  'copia-en-sede': 'su única copia está en la sede perdida', 'sin-sitio': 'no hay sitio alternativo donde restaurarlo',
  'sitio-sin-plazo': 'el sitio alternativo no tiene tiempo de activación', 'proveedor-sin-plazo': 'no tiene plazo de restablecimiento acordado', ciclo: 'depende de sí mismo en círculo'
};
const SUPUESTOS = {
  total: ['Todo falla en el mismo instante y cada activo se recupera con su estrategia.', 'Cada proveedor vuelve en el plazo que tiene comprometido.'],
  ransomware: ['Las réplicas hot y warm reciben también los datos cifrados: se restaura desde copia y se cuentan al menos 24 h, el tiempo típico de una restauración en frío.', 'Un activo con datos solo se da por recuperable si su copia es inmutable o desconectada.', 'No se cuenta el tiempo de análisis forense ni el de limpieza, que puede ser de días.'],
  sede: ['Las réplicas hot, warm y en la nube se suponen fuera de la sede: compruébalo en la ubicación de cada activo.', 'Lo que se restaura en frío necesita una copia fuera de la sede y empieza cuando el sitio alternativo está activo.'],
  activos: ['Solo se recupera lo que marcas; lo que depende de ello espera a que vuelva.'],
  proveedor: ['El proveedor vuelve en el plazo que tiene comprometido. Sin plazo no se puede afirmar cuándo vuelve la función.']
};
function sim() {
  if (!ui.sim) ui.sim = { tab: 'escenario', tipo: 'ransomware', act: null, prov: null, activacion: true, cambios: null };
  const u = ui.sim; const def = E.seleccionEscenario(state, u.tipo);
  const a = new Set(state.activos.map((x) => x.id)); const p = new Set(state.proveedores.map((x) => x.id));
  u.act = (u.act || def.activos).filter((x) => a.has(x)); u.prov = (u.prov || def.proveedores).filter((x) => p.has(x));
  return u;
}
const motivoTxt = (x) => `${causaTxt(x.causa)}: ${MOTIVO[x.motivo] || x.motivo}`;

function vSimulador() {
  const u = sim(); const tabs = [['escenario', 'Escenarios'], ['mejoras', 'Mejoras']];
  return `${pageHead('ISO 22301 § 8.2.3, § 8.3 y § 8.5', 'Simulador', 'Prueba un incidente antes de que ocurra y busca los cambios mínimos para que cada función vuelva a tiempo. No modifica el proyecto hasta que lo aplicas.')}
  <div class="tabs" role="tablist" aria-label="Simulador"><span class="thumb" aria-hidden="true"></span>${tabs.map(([id, l]) => `<button type="button" role="tab" id="sim-t-${id}" data-act="sim-tab" data-tab="${id}" aria-selected="${u.tab === id}" aria-controls="sim-p" tabindex="${u.tab === id ? 0 : -1}">${l}</button>`).join('')}</div>
  <div class="tab-body" role="tabpanel" id="sim-p" aria-labelledby="sim-t-${u.tab}">${!state.funciones.length || !state.activos.length ? emptyState('route', 'Faltan datos para simular', 'Hacen falta al menos una función y un activo del que dependa.', `<button type="button" class="btn primary" data-act="nav" data-view="${state.funciones.length ? 'recuperacion' : 'funciones'}">${state.funciones.length ? 'Añadir activos' : 'Añadir funciones'}</button>`) : u.tab === 'escenario' ? simEscenario(u) : simMejoras(u)}</div>`;
}
function simEscenario(u) {
  const r = E.escenario(state, { tipo: u.tipo, activos: u.act, proveedores: u.prov, activacion: u.activacion }); const k = r.kpi;
  const cards = Object.entries(E.ESCENARIOS).map(([id, e]) => `<button type="button" class="sim-card${u.tipo === id ? ' on' : ''}" data-act="sim-tipo" data-v="${id}" aria-pressed="${u.tipo === id}">${icon(SIM_IC[id], 20)}<b>${e.label}</b><span>${e.desc}</span></button>`).join('');
  const chips = (list, sel, kind) => list.map((o) => `<button type="button" class="chip${sel.includes(o.id) ? ' on' : ''}" data-act="sim-sel" data-k="${kind}" data-v="${esc(o.id)}" aria-pressed="${sel.includes(o.id)}"><code>${esc(o.id)}</code><span class="no-tr">${esc(cut(o.nombre, 34))}</span></button>`).join('');
  const orden = [...r.funciones].filter((x) => x.afectada).sort((a, b) => (a.vuelve === null ? 0 : 1) - (b.vuelve === null ? 0 : 1) || (a.aTiempo === false ? 0 : 1) - (b.aTiempo === false ? 0 : 1) || (b.vuelve || 0) - (a.vuelve || 0));
  const rows = orden.filter((x) => x.rto !== null).slice(0, 7).sort((a, b) => a.rto - b.rto).map((x) => ({ id: x.id, nombre: x.nombre, rto: x.rto, ach: x.vuelve, ok: x.aTiempo, sinVuelta: x.vuelve === null }));
  const titular = !k.afectadas ? 'Ninguna función se ve afectada' : k.sinVuelta ? `${plural(k.sinVuelta, 'función no tiene', 'funciones no tienen')} vuelta demostrable` : k.tarde ? `${plural(k.tarde, 'función vuelve', 'funciones vuelven')} tarde` : 'Todo lo afectado vuelve a tiempo';
  const sinDatos = r.funciones.filter((x) => x.sinDatos);
  const fila = (x) => `<li class="sim-row ${x.vuelve === null ? 'bad' : x.aTiempo === false ? 'bad' : 'ok'}"><span class="rl-dot" aria-hidden="true"></span><div class="sr-n"><b><code>${esc(x.id)}</code> <span class="no-tr">${esc(x.nombre)}</span></b><small>${x.vuelve === null ? esc(motivoTxt(x)) : `Marca el ritmo: ${esc(causaTxt(x.causa))}`}</small></div>
      <div class="sr-kv"><span class="rh-kv"><small>Vuelve</small><b class="${x.vuelve === null || x.aTiempo === false ? 'crit-t' : ''}">${x.vuelve === null ? 'Sin fecha' : fmtH(x.vuelve)}</b></span><span class="rh-kv"><small>RTO</small><b>${fmtH(x.rto)}</b></span>
      <span class="rh-kv"><small>Datos perdidos</small><b class="${x.cumpleRpo === false || x.motivo === 'copia-cifrable' || x.motivo === 'copia-en-sede' ? 'crit-t' : ''}">${['copia-cifrable', 'copia-en-sede'].includes(x.motivo) ? 'Sin garantía' : x.perdida === null ? 'Sin copia' : x.perdida === 0 ? 'Ninguno' : fmtH(x.perdida)}</b></span><span class="rh-kv"><small>Coste</small><b>${x.coste === null ? '—' : eur(x.coste)}</b></span></div></li>`;
  return `<div class="sim-cards" role="group" aria-label="Tipo de incidente">${cards}</div>
  <section class="card"><div class="card-head"><h2>Qué cae</h2><button type="button" class="btn sm ghost" data-act="sim-reset">${icon('refresh', 15)}Selección por defecto</button></div>
    ${u.tipo === 'proveedor' ? '' : `<h3 class="cl-h">Activos</h3><div class="chips">${chips(state.activos, u.act, 'act')}</div>`}
    ${state.proveedores.length ? `<h3 class="cl-h">Proveedores</h3><div class="chips">${chips(state.proveedores, u.prov, 'prov')}</div>` : ''}
    <div class="set-row"><div><b>Contar el tiempo hasta activar el plan</b><p>${r.umbralDefinido ? `El plan se activa a las ${fmtH(state.bcp.activacion.umbralHoras)}: hasta entonces solo conmuta lo automático (hot standby).` : 'El proyecto no tiene umbral de activación: se cuenta desde el primer minuto.'}</p></div>
      <label class="switch"><input type="checkbox" id="sim-act" data-sim="activacion" aria-label="Contar el tiempo hasta activar el plan"${u.activacion ? ' checked' : ''}><span></span></label></div></section>
  <section class="stage" aria-live="polite">
    <div class="stage-dial">${rows.length ? dial(rows, { label: `Simulación: ${k.aTiempo} de ${k.afectadas} funciones afectadas vuelven a tiempo` }) : emptyState('check', 'Sin impacto', 'Nada de lo que marcas sostiene una función con RTO.')}</div>
    <div class="stage-side"><span class="stage-k">${E.ESCENARIOS[u.tipo].label}</span><h2>${titular}</h2>
      <dl class="sim-kpi"><div><dt>Afectadas</dt><dd class="num">${k.afectadas}<small>/${r.funciones.length}</small></dd></div><div><dt>A tiempo</dt><dd class="num">${k.aTiempo}</dd></div><div><dt>Superan el MTPD</dt><dd class="num ${k.superanMtpd ? 'late' : ''}">${k.superanMtpd}</dd></div><div><dt>Coste de la parada</dt><dd class="num">${k.costeAbierto ? `<small>más de</small> ` : ''}${eur(k.coste)}</dd></div></dl>
      ${k.costeAbierto ? '<p class="small">El coste de lo que no tiene vuelta demostrable no está sumado: crece cada hora.</p>' : ''}
      <button type="button" class="btn sm on-dark" data-act="sim-prueba"${k.afectadas ? '' : ' disabled'}>${icon('users', 15)}Preparar un ejercicio de mesa</button></div>
  </section>
  ${orden.length ? `<section class="card"><h2>Función a función</h2><ul class="sim-list">${orden.map(fila).join('')}</ul></section>` : ''}
  <section class="card"><h2>Supuestos de esta simulación</h2><ul class="bul">${SUPUESTOS[u.tipo].map((t) => `<li>${t}</li>`).join('')}${sinDatos.length ? `<li>${`Sin dependencias identificadas, no se pueden simular: ${esc(sinDatos.map((x) => x.id).join(', '))}.`}</li>` : ''}</ul></section>`;
}
function simPrueba() {
  const u = sim(); const r = E.escenario(state, { tipo: u.tipo, activos: u.act, proveedores: u.prov, activacion: u.activacion });
  const af = r.funciones.filter((x) => x.afectada); const id = nextId('T-', state.pruebas); const f = foto([ws.activeId]);
  const linea = (x) => `${x.id}: ${x.vuelve === null ? `sin vuelta demostrable (${E.isBlank(x.causa && x.causa.id) ? '' : x.causa.id + ', '}${MOTIVO[x.motivo]})` : `vuelve a las ${E.fmtH(x.vuelve)}, RTO ${E.fmtH(x.rto)}`}`;
  // Queda planificada a dos semanas: no cuenta como evidencia hasta que se registre su resultado
  state.pruebas.unshift({ id, fecha: E.sumaDias(today(), 14), tipo: 'tabletop', funciones: af.map((x) => x.id).slice(0, 100), activos: r.seleccion.activos.slice(0, 100), rtoReal: null, rpoReal: null, resultado: 'Planificada', gaps: s(`Escenario: ${E.ESCENARIOS[u.tipo].label}. Previsto por el simulador: ${af.map(linea).join('; ')}.`, 2000), accion: '', responsable: '' });
  state = sanitizeState(state); ui.tOpen = id; commit(); go('pruebas');
  ofrecerDeshacer(f, `Ejercicio ${id} planificado para dentro de 14 días`);
}

/* --- Mejoras --- */
const MEJ_OPC = ['warm', 'cloud', 'hot'];
function simMejoras(u) {
  const m = E.mejoras(state);
  if (!m.base.tarde.length) return emptyState('check', 'Ninguna función calculada llega tarde', calc.kpi.sinCalcular ? 'Hay funciones sin calcular: completa sus dependencias o el plazo de sus proveedores.' : 'Las estrategias actuales cumplen todos los RTO.');
  if (!u.cambios) u.cambios = { ...m.cambios };
  const ids = new Set(state.activos.map((a) => a.id)); for (const k of Object.keys(u.cambios)) if (!ids.has(k)) delete u.cambios[k];
  const sim2 = E.calcular(E.conCambios(state, u.cambios), { hoy: today() }); const n = Object.keys(u.cambios).length;
  const minimo = JSON.stringify(Object.entries(u.cambios).sort()) === JSON.stringify(Object.entries(m.cambios).sort());
  const tarde = sim2.funciones.filter((x) => x.cumpleRto === false); const dudas = sim2.funciones.filter((x) => x.rto !== null && x.cumpleRto === null);
  const lista = [...new Set([...Object.keys(u.cambios), ...m.candidatos])].map((id) => calc.activos.find((a) => a.id === id)).filter(Boolean);
  const raiz = (x) => { let c = x.rtoCausa; const v = new Set(); while (c && c.tipo === 'funcion' && !v.has(c.id)) { v.add(c.id); c = sim2.fxById.get(c.id).rtoCausa; } return c; };
  const filas = lista.map((r) => { const el = u.cambios[r.id] || ''; const s2 = sim2.activos.find((a) => a.id === r.id);
    return `<tr class="${el ? 'cambia' : ''}"><td><code>${esc(r.id)}</code> <span class="no-tr">${esc(r.nombre)}</span></td><td>${E.ESTRATEGIAS[r.a.estrategia].label} · ${fmtH(r.tiempo)}</td>
      <td><select data-simc="${esc(r.id)}" id="simc-${esc(r.id)}" aria-label="Estrategia propuesta para ${esc(r.id)}">${opt('', 'Sin cambios', el)}${MEJ_OPC.map((k) => opt(k, `${E.ESTRATEGIAS[k].label} · ${E.fmtH(E.ESTRATEGIAS[k].rto)}`, el)).join('')}</select></td>
      <td class="c num" data-l="Listo ahora">${fmtH(r.fin)}</td><td class="c num" data-l="Listo después"><b>${fmtH(s2.fin)}</b></td></tr>`; }).join('');
  const antes = calc.kpi; const d = sim2.kpi;
  const par = (l, a, b, mejor) => `<div class="ba"><span>${l}</span><div><span class="ba-a num">${a}</span>${icon('arrowRight', 16)}<b class="num${mejor ? ' ok-t' : ''}">${b}</b></div></div>`;
  return `<section class="card"><div class="card-head"><h2>${minimo ? 'Plan mínimo' : 'Tu combinación'}</h2>${minimo ? '' : `<button type="button" class="btn sm ghost" data-act="sim-minimo">${icon('refresh', 15)}Volver al plan mínimo</button>`}</div>
    <p class="muted small">${minimo ? 'Consigue lo mismo que pasar todos los activos a hot standby y no le sobra nada: si quitas un cambio, alguna función empeora.' : 'Elige la estrategia de cada activo y mira el efecto al momento.'}</p>
    <div class="ba-grid">${par('Funciones a tiempo', `${antes.cumplenRto}/${antes.evaluables}`, `${d.cumplenRto}/${d.evaluables}`, d.cumplenRto > antes.cumplenRto)}${par('Exposición por incidente', eur(antes.exposicion), eur(d.exposicion), d.exposicion < antes.exposicion)}${par('NC mayores', antes.ncMayor, sim2.checks.filter((c) => c.sev === 'NC mayor' && !reglasOff().has(c.id)).length, true)}</div>
    <div class="table-wrap"><table class="tbl sim-tbl"><thead><tr><th>Activo</th><th>Ahora</th><th>Propuesta</th><th class="c">Listo ahora</th><th class="c">Listo después</th></tr></thead><tbody>${filas}</tbody></table></div>
    <div class="row end"><button type="button" class="btn primary" data-act="sim-aplicar"${n ? '' : ' disabled'}>${icon('check', 16)}Aplicar al plan</button></div>
    <p class="muted small">Se usa el tiempo típico de cada estrategia, no uno medido, y no se estima lo que cuesta implantarla. Confírmalo con una prueba.</p></section>
  ${tarde.length || dudas.length ? `<section class="card"><h2>Lo que no se arregla cambiando estos activos</h2><ul class="urg-list">${tarde.map((x) => { const c = raiz(x); return `<li><span class="dot crit"></span><div><b><code>${esc(x.id)}</code> <span class="no-tr">${esc(x.nombre)}</span></b><small>${`Vuelve a las ${fmtH(x.rtoAlcanzable)} con un RTO de ${fmtH(x.rto)}. Marca el ritmo: ${esc(causaTxt(c))}.`}</small>${c && c.tipo === 'proveedor' ? ' <small>Renegocia su plazo o busca un medio alternativo.</small>' : ''}</div></li>`; }).join('')}${dudas.map((x) => `<li><span class="dot warn"></span><div><b><code>${esc(x.id)}</code> <span class="no-tr">${esc(x.nombre)}</span></b><small>${esc(dudaTxt(x.duda))}</small></div></li>`).join('')}</ul></section>` : ''}
  ${m.sueltas.length ? `<section class="card"><h2>Si solo puedes hacer un cambio</h2><ol class="sueltas">${m.sueltas.slice(0, 5).map((x) => `<li><div><b><code>${esc(x.id)}</code> <span class="no-tr">${esc(nombreA(x.id))}</span></b><small>${`Pasar a ${E.ESTRATEGIAS[x.estrategia].label}`}</small></div><span class="rh-kv"><small>Ahorro por incidente</small><b>${eur(x.ahorro)}</b></span><span class="rh-kv"><small>Rescata</small><b>${esc(x.rescata.join(', ') || '—')}</b></span></li>`).join('')}</ol></section>` : ''}`;
}
/* Por qué no se puede afirmar que una función llega a tiempo */
const dudaTxt = (d) => !d ? '' : d.tipo === 'sin-dependencias' ? 'Sin calcular: no tiene dependencias identificadas.' : d.tipo === 'proveedor' ? `Sin calcular: ${nombreP(d.id)} no tiene plazo de restablecimiento.` : d.tipo === 'ciclo' ? `Sin calcular: ${d.id} está en un círculo de dependencias.` : `Sin calcular: depende de ${d.id}, que tampoco se puede calcular.`;
function simAplicar() {
  const c = sim().cambios || {}; const n = Object.keys(c).length; if (!n) return;
  const f = foto([ws.activeId]); state = sanitizeState(E.conCambios(state, c)); ui.sim.cambios = null; commit();
  ofrecerDeshacer(f, `Plan actualizado: ${plural(n, 'activo cambia', 'activos cambian')} de estrategia`);
}
