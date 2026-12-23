/* ---------- Agenda: qué toca, cuándo y qué está vencido ---------- */
const AG_IC = { restauracion: 'hardDrive', ejercicio: 'users', revision: 'fileCheck', prueba: 'flask', accion: 'listChecks' };
const agTitulo = (x) => ({ restauracion: `Restauración de ${x.ref} · ${x.nombre}`, ejercicio: `Ejercicio sobre ${x.ref} · ${x.nombre}`, revision: 'Revisión del BIA y del plan', prueba: `${x.nombre} · ${x.ref}` }[x.tipo] || `${x.ref} · ${x.nombre}`);
const agItems = () => E.agenda(state, calc);
const agVencidas = () => agItems().filter((x) => x.vencida).length;
function agDetalle(x) {
  if (x.tipo === 'accion') return `Acción correctiva · ${x.ambito}${x.responsable ? ' · ' + x.responsable : ''}`;
  if (x.tipo === 'prueba') return 'Prueba planificada';
  if (x.tipo === 'revision') return x.nunca ? 'Sin fecha de próxima revisión' : `Prevista para el ${fmtDate(x.limite)}`;
  return x.nunca ? `Nunca se ha hecho · cada ${x.dias} días` : `Última: ${fmtDate(x.base)} · cada ${x.dias} días`;
}
function agBadge(x) {
  const hoy = today(); const n = E.diasEntre(hoy, x.limite);
  if (x.nunca) return '<span class="badge crit">Pendiente</span>';
  if (n < 0) return `<span class="badge crit">Vencida hace ${plural(-n, 'día', 'días')}</span>`;
  return `<span class="badge ${n <= 7 ? 'warn' : 'neutral'}">${n === 0 ? 'Vence hoy' : `Vence en ${plural(n, 'día', 'días')}`}</span>`;
}
function agTarea(x) {
  const btn = { restauracion: ['ag-hacer', 'Registrar'], ejercicio: ['ag-hacer', 'Registrar'], revision: ['ag-ir', 'Abrir'], prueba: ['ag-ir', 'Abrir'], accion: ['ag-ir', 'Abrir'] }[x.tipo];
  return `<li class="tarea${x.vencida ? ' vencida' : ''}"><span class="t-ic">${icon(AG_IC[x.tipo], 18)}</span><div class="t-txt"><b>${esc(agTitulo(x))}</b><small>${esc(agDetalle(x))}</small></div>${agBadge(x)}
    <div class="t-acc">${x.fija ? `<span class="small muted">${esc(fmtDate(x.fecha))}</span>` : `<input type="date" data-ag="${esc(x.key)}" id="ag-${esc(x.key.replace(/[^\w-]/g, '_'))}" min="${today()}" value="${esc(x.planificada)}" aria-label="Planificar: ${esc(agTitulo(x))}" title="Planificar para">`}<button type="button" class="btn sm" data-act="${btn[0]}" data-id="${esc(x.key)}">${btn[1]}</button></div></li>`;
}
function agCalendario(items) {
  const hoy = today(); const mes = ui.agMes || hoy.slice(0, 7); const [y, m] = mes.split('-').map(Number);
  const ini = new Date(Date.UTC(y, m - 1, 1)); const hueco = (ini.getUTCDay() + 6) % 7; const dias = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const por = new Map(); for (const x of items) { if (!por.has(x.fecha)) por.set(x.fecha, []); por.get(x.fecha).push(x); }
  const fmt = (o) => new Intl.DateTimeFormat(locale(), { timeZone: 'UTC', ...o });
  const cab = [0, 1, 2, 3, 4, 5, 6].map((i) => { const d = new Date(Date.UTC(2024, 0, 1 + i)); return `<th scope="col"><abbr title="${fmt({ weekday: 'long' }).format(d)}">${fmt({ weekday: 'short' }).format(d).replace('.', '').slice(0, 3)}</abbr></th>`; }).join('');
  const celdas = []; for (let i = 0; i < hueco; i++) celdas.push('<td></td>');
  for (let d = 1; d <= dias; d++) {
    const iso = `${mes}-${String(d).padStart(2, '0')}`; const ev = por.get(iso) || []; const cls = `${iso === hoy ? ' hoy' : ''}${ui.agDia === iso ? ' on' : ''}`;
    celdas.push(ev.length ? `<td><button type="button" class="dia ev${cls}" data-act="ag-dia" data-v="${iso}" aria-pressed="${ui.agDia === iso}" aria-label="${esc(fmt({ day: 'numeric', month: 'long' }).format(new Date(iso)))}: ${ev.length}">${d}<span class="pts" aria-hidden="true">${ev.slice(0, 3).map((x) => `<i class="${x.vencida ? 'v' : ''}"></i>`).join('')}</span></button></td>` : `<td><span class="dia${cls}">${d}</span></td>`);
  }
  while (celdas.length % 7) celdas.push('<td></td>');
  const filas = []; for (let i = 0; i < celdas.length; i += 7) filas.push(`<tr>${celdas.slice(i, i + 7).join('')}</tr>`);
  const tit = fmt({ month: 'long', year: 'numeric' }).format(ini);
  return `<section class="card cal"><div class="card-head"><h2 class="no-tr">${tit[0].toUpperCase() + tit.slice(1)}</h2><div class="row"><button type="button" class="icon-btn sm" data-act="ag-mes" data-v="-1" aria-label="Mes anterior">${icon('chevronLeft', 18)}</button><button type="button" class="btn sm" data-act="ag-mes" data-v="0">Hoy</button><button type="button" class="icon-btn sm" data-act="ag-mes" data-v="1" aria-label="Mes siguiente">${icon('chevronRight', 18)}</button></div></div>
    <table class="mes no-tr"><thead><tr>${cab}</tr></thead><tbody>${filas.join('')}</tbody></table>
    <div class="legend"><span><i class="lg s-over"></i>Vencida</span><span><i class="lg s-mayor"></i>Programada</span></div></section>`;
}
function vAgenda() {
  const items = agItems(); const hoy = today(); const en30 = E.sumaDias(hoy, 30);
  const grupos = ui.agDia ? [[fmtDate(ui.agDia), items.filter((x) => x.fecha === ui.agDia)]] : [['Vencido o sin hacer', items.filter((x) => x.vencida)], ['Próximos 30 días', items.filter((x) => !x.vencida && x.fecha <= en30)], ['Más adelante', items.filter((x) => !x.vencida && x.fecha > en30)]];
  return `${pageHead('ISO 22301 § 8.5 y § 9.1 · ENS op.cont.3', 'Agenda', 'Restauraciones, ejercicios, revisión del plan y acciones correctivas con su fecha límite. Sale de los datos del proyecto: al registrar una prueba, su siguiente fecha se recalcula.', `<button type="button" class="btn" data-act="ag-ics"${items.length ? '' : ' disabled'}>${icon('calendar', 16)}Llevar al calendario (.ics)</button>`)}
  <div class="ag-grid">${agCalendario(items)}
    <div class="ag-list">${ui.agDia ? `<div class="row"><button type="button" class="btn sm ghost" data-act="ag-dia" data-v="${esc(ui.agDia)}">${icon('x', 15)}Ver todas las fechas</button></div>` : ''}
      ${grupos.filter((g) => g[1].length).map(([t, l]) => `<section class="card"><div class="card-head"><h2>${esc(t)}</h2><span class="count${t.startsWith('Vencido') ? ' crit' : ''}">${l.length}</span></div><ul class="tareas">${l.map(agTarea).join('')}</ul></section>`).join('') || emptyState('calendar', 'Nada en esta fecha', 'Elige otro día o vuelve a la lista completa.')}</div></div>`;
}
function agHacer(key) {
  const x = agItems().find((i) => i.key === key); if (!x) return;
  const id = nextId('T-', state.pruebas); const f = foto([ws.activeId]); const rest = x.tipo === 'restauracion';
  state.pruebas.unshift({ id, fecha: today(), tipo: rest ? 'restauracion' : 'tabletop', funciones: rest ? [] : [x.ref], activos: rest ? [x.ref] : [], rtoReal: null, rpoReal: null, resultado: 'OK', gaps: '', accion: '', responsable: '' });
  ui.tOpen = id; state = sanitizeState(state); commit(); go('pruebas'); ofrecerDeshacer(f, `Prueba ${id} registrada con fecha de hoy: revisa el resultado`);
}
function agIr(key) {
  const x = agItems().find((i) => i.key === key); if (!x) return;
  if (x.tipo === 'prueba') { ui.tOpen = x.ref; go('pruebas'); return; }
  ui.preTab = x.tipo === 'revision' ? 'revision' : 'hallazgos'; ui.sevFiltro = 'todas'; go('preauditoria');
}
function agIcs() {
  const hoy = today(); const items = agItems();
  // Lo vencido se pone hoy: una cita en el pasado no avisa a nadie
  const ev = items.map((x) => ({ key: x.key, fecha: x.fecha < hoy ? hoy : x.fecha, titulo: `${tr(agTitulo(x))}`, detalle: `${state.meta.nombre || state.meta.organizacion}\n${tr(agDetalle(x))}` }));
  saveFile(`${slug()}_agenda_${hoy}.ics`, E.aIcs(ev, { dominio: ws.activeId || 'kairos', nombre: `KAIROS · ${state.meta.nombre || state.meta.organizacion || ''}` }), 'text/calendar;charset=utf-8');
}
