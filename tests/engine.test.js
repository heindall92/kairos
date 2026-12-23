/* Pruebas del motor de Kairos (node --test). */
'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const E = require('../app/src/engine.js');
const CASOS = require('../app/data/casos.js');
const { proyectoDeCaso, expandirImpacto } = require('../app/data/proyecto.js');

const HOY = '2026-10-02';
const caso = (id) => proyectoDeCaso(CASOS.find((c) => c.id === id));
const ids = (r) => r.checks.map((c) => `${c.id}|${c.ambito.split(' ')[0]}`).sort();
const base = () => ({
  meta: { categoria: 'MEDIA' }, funciones: [], activos: [], proveedores: [],
  bcp: { equipo: [{ rol: 'Crisis', titular: 'A', suplente: 'B' }], activacion: { umbralHoras: 0.5, autorizado: 'A' }, comunicacion: { secundario: 'Móvil' }, sitio: { tipo: 'ninguno' } },
  pruebas: [], revision: { proxima: '2027-01-01', aprobadoPor: 'Dirección' }
});
const fn = (id, extra = {}) => ({ id, nombre: id, responsable: 'R', rto: 4, rpo: 1, mtpd: 24, costeHora: 100, impacto: expandirImpacto([[1, 0, 0, 0], [3, 0, 0, 0], [4, 0, 0, 0], [4, 0, 0, 0], [4, 0, 0, 0]]), dependencias: { activos: [], funciones: [], proveedores: [] }, ...extra });
const ac = (id, extra = {}) => ({ id, nombre: id, tipo: 'Servidor', estrategia: 'warm', dependeDe: [], procedimiento: { pasos: 'x', exito: 'y' }, ...extra });

test('formato de horas', () => {
  assert.equal(E.fmtH(0.25), '15 min');
  assert.equal(E.fmtH(2), '2 h');
  assert.equal(E.fmtH(25.75), '25,75 h');
  assert.equal(E.fmtH(72), '3 días');
  assert.equal(E.fmtH(null), '—');
});

test('curva de impacto: máximo por horizonte y nunca decreciente; MTPD y criticidad', () => {
  const f = { impacto: expandirImpacto([[0, 2, 0, 0], [1, 1, 3, 0], [0, 0, 0, 0], [4, 0, 0, 0], [0, 0, 0, 0]]) };
  const c = E.curvaImpacto(f);
  assert.deepEqual(c, [2, 3, 3, 4, 4]);
  assert.equal(E.mtpdMatriz(c), 72);
  assert.equal(E.criticidad(c), 'ALTA'); // alto a las 4 h
  assert.equal(E.criticidad([0, 1, 2, 3, 4]), 'MEDIA');
  assert.equal(E.criticidad([0, 0, 1, 2, 2]), 'BAJA');
  assert.equal(E.mtpdMatriz([0, 1, 2, 3, 3]), null);
});

test('ruta crítica de recuperación: los activos esperan a sus dependencias', () => {
  const r = E.recuperacionActivos([ac('RED', { estrategia: 'hot', tiempoRecuperacion: 0.25 }), ac('AD', { tiempoRecuperacion: 1, dependeDe: ['RED'] }), ac('APP', { tiempoRecuperacion: 2, dependeDe: ['AD', 'RED'] })]);
  assert.equal(r.fin.get('RED'), 0.25);
  assert.equal(r.inicio.get('AD'), 0.25);
  assert.equal(r.fin.get('APP'), 3.25);
  assert.deepEqual(r.orden, ['RED', 'AD', 'APP']);
  assert.deepEqual(r.ciclos, []);
});

test('sin tiempo propio se usa el típico de la estrategia', () => {
  assert.equal(E.tiempoActivo({ estrategia: 'cold' }), 24);
  assert.equal(E.tiempoActivo({ estrategia: 'hot' }), 0.25);
  assert.equal(E.tiempoActivo({}), 72);
  assert.equal(E.tiempoActivo({ estrategia: 'cold', tiempoRecuperacion: 6 }), 6);
});

test('detecta ciclos de dependencias entre activos', () => {
  const st = base();
  st.activos = [ac('A', { dependeDe: ['B'] }), ac('B', { dependeDe: ['A'] })];
  const r = E.calcular(st, { hoy: HOY });
  assert.ok(r.checks.some((c) => c.id === 'DEP-02' && c.sev === 'NC mayor'));
});

test('el RTO alcanzable recorre activos, proveedores y funciones de las que se depende', () => {
  const st = base();
  st.activos = [ac('A1', { tiempoRecuperacion: 1 }), ac('A2', { tiempoRecuperacion: 6, dependeDe: ['A1'] })];
  st.proveedores = [{ id: 'P1', nombre: 'Proveedor', slaHoras: 3, bcmVerificado: true }];
  st.funciones = [fn('F1', { rto: 8, dependencias: { activos: ['A2'], funciones: [], proveedores: [] } }), fn('F2', { rto: 4, dependencias: { activos: ['A1'], funciones: ['F1'], proveedores: ['P1'] } })];
  const r = E.calcular(st, { hoy: HOY });
  const f1 = r.fxById.get('F1'); const f2 = r.fxById.get('F2');
  assert.equal(f1.rtoAlcanzable, 7);
  assert.equal(f1.cumpleRto, true);
  assert.equal(f2.rtoAlcanzable, 7);
  assert.deepEqual(f2.rtoCausa, { tipo: 'funcion', id: 'F1' });
  assert.equal(f2.cumpleRto, false);
  assert.equal(f2.exposicion, 300); // 3 h por encima del RTO × 100 €/h
  assert.ok(r.checks.some((c) => c.id === 'DRP-01' && c.ambito.startsWith('F2')));
  assert.ok(r.checks.some((c) => c.id === 'DEP-01' && c.ambito.startsWith('F2')), 'F2 depende de una función con RTO mayor');
  assert.deepEqual(r.ordenRecuperacion.map((x) => x.id), ['A1', 'A2']);
});

test('el RPO solo lo determinan los activos que guardan datos', () => {
  const st = base();
  st.activos = [ac('RED', { datos: false, backup: { frecuenciaHoras: 168, offsite: true, cifrado: true, inmutable: true, ultimaRestauracion: '2026-09-30' } }),
    ac('BD', { datos: true, dependeDe: ['RED'], backup: { frecuenciaHoras: 4, offsite: true, cifrado: true, inmutable: true, ultimaRestauracion: '2026-09-30' } })];
  st.funciones = [fn('F1', { rpo: 1, dependencias: { activos: ['BD'], funciones: [], proveedores: [] } })];
  let r = E.calcular(st, { hoy: HOY });
  assert.equal(r.fxById.get('F1').rpoAlcanzable, 4);
  assert.equal(r.fxById.get('F1').rpoCausa, 'BD');
  assert.ok(r.checks.some((c) => c.id === 'BCK-01'));
  st.activos[1].backup.frecuenciaHoras = 0; // réplica síncrona
  r = E.calcular(st, { hoy: HOY });
  assert.equal(r.fxById.get('F1').cumpleRpo, true);
  assert.ok(!r.checks.some((c) => c.id === 'BCK-01'));
  st.activos[1].backup = { aplica: false };
  r = E.calcular(st, { hoy: HOY });
  assert.equal(r.fxById.get('F1').cumpleRpo, false, 'un activo con datos y sin copia no cumple ningún RPO');
});

test('RTO ≥ MTPD es inviable; MTPD por encima de la matriz es incoherente', () => {
  const st = base();
  st.funciones = [fn('F1', { rto: 24, mtpd: 24 }), fn('F2', { rto: 4, mtpd: 72 })];
  const r = E.calcular(st, { hoy: HOY });
  assert.ok(r.checks.some((c) => c.id === 'BIA-02' && c.ambito.startsWith('F1') && c.sev === 'NC mayor'));
  assert.ok(r.checks.some((c) => c.id === 'BIA-03' && c.ambito.startsWith('F2')), 'la matriz llega a «Crítico» a las 24 h');
});

test('el plan que se activa después del RTO más exigente es una NC mayor', () => {
  const st = base();
  st.funciones = [fn('F1', { rto: 2 })];
  st.bcp.activacion = { umbralHoras: 2, autorizado: 'Crisis' };
  const r = E.calcular(st, { hoy: HOY });
  const c = r.checks.find((x) => x.id === 'BCP-02');
  assert.equal(c.sev, 'NC mayor');
});

test('op.cont depende del nivel de disponibilidad (RD 311/2022, anexo II)', () => {
  const st = base();
  st.funciones = [fn('F1', { dependencias: { activos: ['A1'], funciones: [], proveedores: [] } })];
  st.activos = [ac('A1', { tiempoRecuperacion: 1 })];
  const con = (categoria, disponibilidad) => { st.meta = { categoria, disponibilidad }; return E.calcular(st, { hoy: HOY }); };
  const aplica = (r) => r.ens.map((e) => e.aplica);
  let r = con('ALTA');
  assert.ok(r.checks.some((c) => c.id === 'BCP-04'), 'ALTO exige medios alternativos');
  assert.ok(r.checks.some((c) => c.id === 'TST-01'));
  assert.deepEqual(aplica(r), [true, true, true, true]);
  r = con('MEDIA');
  assert.deepEqual(aplica(r), [true, false, false, false], 'MEDIO solo exige op.cont.1');
  assert.ok(!r.checks.some((c) => c.id === 'BCP-04'));
  assert.ok(r.checks.every((c) => !/op\.cont\.[234]/.test(c.ref)), 'no se cita una medida que no se exige');
  assert.deepEqual(aplica(con('BÁSICA')), [false, false, false, false], 'BAJO no exige ninguna');
  assert.deepEqual(aplica(con('ALTA', 'MEDIO')), [true, false, false, false], 'manda la disponibilidad, no la categoría');
  assert.equal(E.nivelD({ meta: { categoria: 'BÁSICA', disponibilidad: 'ALTO' } }), 'BAJO', 'la disponibilidad no puede superar la categoría');
});

test('pruebas: RTO medido peor que el objetivo y resultados sin acción', () => {
  const st = base();
  st.funciones = [fn('F1', { rto: 2, rpo: 1 })];
  st.pruebas = [{ id: 'T-01', fecha: '2026-09-01', tipo: 'simulacro', funciones: ['F1'], activos: [], rtoReal: 3, rpoReal: 0.5, resultado: 'Parcial', accion: '' }];
  let r = E.calcular(st, { hoy: HOY });
  assert.equal(r.checks.find((c) => c.id === 'TST-02').sev, 'NC mayor');
  assert.ok(r.checks.some((c) => c.id === 'TST-03'));
  st.pruebas[0].accion = 'Ampliar la réplica';
  r = E.calcular(st, { hoy: HOY });
  assert.equal(r.checks.find((c) => c.id === 'TST-02').sev, 'NC menor');
  assert.ok(!r.checks.some((c) => c.id === 'TST-03'));
});

test('caso TechServ: hallazgos esperados', () => {
  const r = E.calcular(caso('techserv'), { hoy: HOY });
  const got = ids(r);
  for (const exp of ['BCP-02|Activación', 'BCP-05|Sitio', 'DEP-01|F-01', 'DRP-01|F-01', 'DRP-01|F-03', 'BCK-01|F-02', 'TST-02|T-01', 'REV-01|Revisión', 'BCP-01|Responsable'])
    assert.ok(got.includes(exp), `falta ${exp}`);
  const f1 = r.fxById.get('F-01');
  assert.equal(f1.rtoAlcanzable, 25.75, 'la sede espera al gestor documental en cold standby a través de expedientes');
  assert.deepEqual(f1.rtoCausa, { tipo: 'funcion', id: 'F-03' });
  assert.equal(r.fxById.get('F-02').rpoAlcanzable, 0.5);
  assert.equal(r.ordenRecuperacion[0].id, 'A-02', 'la red se recupera primero');
  assert.equal(r.kpi.ncMayor, 14);
  assert.deepEqual(r.ens.map((e) => e.estado), ['No conforme', 'No conforme', 'No conforme', 'No conforme']);
});

test('caso Hospital: el laboratorio pierde el RTO por 6 minutos', () => {
  const r = E.calcular(caso('hospital'), { hoy: HOY });
  const lab = r.fxById.get('F-04');
  assert.ok(Math.abs(lab.rtoAlcanzable - 2.1) < 1e-9);
  assert.equal(lab.cumpleRto, false);
  assert.ok(ids(r).includes('BIA-03|F-02'));
  assert.equal(r.ens.find((e) => e.code === 'op.cont.4').estado, 'Conforme');
});

test('caso Ayuntamiento: categoría MEDIA, sin equipo ni pruebas', () => {
  const r = E.calcular(caso('ayuntamiento'), { hoy: HOY });
  const got = ids(r);
  assert.ok(got.includes('BCP-01|Equipo'));
  assert.ok(got.includes('TST-01|F-01'));
  assert.ok(!got.some((x) => x.startsWith('BCP-04')), 'op.cont.4 no se exige en MEDIA');
  assert.equal(r.ens.find((e) => e.code === 'op.cont.4').estado, 'No exigida');
});

test('todas las reglas citan su referencia y no hay identificadores repetidos', () => {
  const seen = new Set();
  for (const [id, titulo, ref] of E.REGLAS) { assert.ok(!seen.has(id)); seen.add(id); assert.ok(titulo.length > 10 && /ISO|ENS|CCN/.test(ref), id); }
  for (const c of CASOS) for (const ch of E.calcular(proyectoDeCaso(c), { hoy: HOY }).checks) assert.ok(seen.has(ch.id) && E.SEV.includes(ch.sev));
});

/* Ecosistema: sobre «yrd-ecosistema» con CTEM-Nexus */
const SOBRE_CTEM = require('./fixtures/ctem-a-kairos.json');

test('ecosistema: el BIA viaja como sobre «bia» con las funciones de cada activo', () => {
  const st = caso('techserv'); const r = E.calcular(st, { hoy: HOY });
  const s = E.aSobreBia(st, r, '1.1.0', new Date('2026-10-10T08:00:00.123Z'));
  assert.equal(s.format, 'yrd-ecosistema'); assert.equal(s.version, 1); assert.equal(s.tipo, 'bia');
  assert.deepEqual(s.origen, { herramienta: 'kairos', version: '1.1.0', generado: '2026-10-10T08:00:00Z' });
  assert.equal(s.datos.length, st.activos.length);
  const gd = s.datos.find((d) => d.activo === 'A-07');
  assert.equal(gd.nombre, 'Gestor documental');
  assert.ok(gd.funciones.some((f) => f.id === 'F-03' && f.rto === 4 && f.criticidad === 'ALTA'), 'expedientes usa el gestor documental');
  for (const d of s.datos) for (const f of d.funciones) assert.ok(['id', 'nombre', 'rto', 'rpo', 'mtpd', 'costeHora', 'criticidad'].every((k) => k in f));
  assert.doesNotThrow(() => JSON.parse(JSON.stringify(s)));
});

test('ecosistema: el sobre «activos» de CTEM-Nexus se sanea y lo ajeno se rechaza', () => {
  const cx = E.desdeCtem(SOBRE_CTEM);
  assert.equal(cx.generado, SOBRE_CTEM.origen.generado);
  assert.equal(Object.keys(cx.activos).length, SOBRE_CTEM.datos.length);
  assert.equal(cx.activos['A-01'].riesgoInterrupcion, 'alto');
  assert.deepEqual(E.desdeCtem(cx), cx, 'el estado guardado se vuelve a sanear sin cambios');
  assert.equal(E.desdeCtem({ ...SOBRE_CTEM, tipo: 'hallazgos' }), null);
  assert.equal(E.desdeCtem({ ...SOBRE_CTEM, origen: { ...SOBRE_CTEM.origen, herramienta: 'otra' } }), null);
  assert.equal(E.desdeCtem({ ...SOBRE_CTEM, version: 2 }), null);
  assert.equal(E.desdeCtem('x'), null);
  const raro = E.desdeCtem({ ...SOBRE_CTEM, datos: [{ activo: '<img src=x>', abiertos: 3 }, { activo: 'A-09', abiertos: -4, criticos: 1e12, kev: 'x', puntuacionMaxima: 900, riesgoInterrupcion: 'catastrófico', nombre: 'a\u0000b' }] });
  assert.deepEqual(Object.keys(raro.activos), ['A-09'], 'los identificadores que no lo son se descartan');
  assert.deepEqual(raro.activos['A-09'], { activo: 'A-09', nombre: 'a b', criticidad: 0, abiertos: 0, criticos: 1e6, altos: 0, kev: 0, rutasDeAtaque: 0, puntuacionMaxima: 100, peorHallazgo: '', riesgoInterrupcion: 'bajo' });
});

test('ecosistema: CTM-01 avisa si un activo de una función crítica tiene riesgo de interrupción alto', () => {
  const st = caso('techserv');
  const sin = E.calcular(st, { hoy: HOY });
  assert.ok(!sin.checks.some((c) => c.id === 'CTM-01'), 'sin exposición importada no hay aviso');
  st.ctem = E.desdeCtem(SOBRE_CTEM);
  const r = E.calcular(st, { hoy: HOY });
  const ctm = r.checks.filter((c) => c.id === 'CTM-01');
  const criticos = new Set(r.activos.filter((x) => x.critico).map((x) => x.a.id));
  const altos = Object.values(st.ctem.activos).filter((x) => x.riesgoInterrupcion === 'alto').map((x) => x.activo);
  const esperados = altos.filter((id) => criticos.has(id)).sort();
  assert.ok(esperados.length > 0, 'el ejemplo cruza al menos un activo crítico');
  assert.deepEqual(ctm.map((c) => c.ambito.split(' ')[0]).sort(), esperados);
  for (const c of ctm) { assert.equal(c.sev, 'NC menor'); assert.match(c.detalle, /CTEM-Nexus ve \d+ hallazgos? abiertos?/); }
  assert.equal(r.kpi.ncMenor, sin.kpi.ncMenor + ctm.length);
});

/* --- 1.2.0 --- */
const dep = (activos = [], funciones = [], proveedores = []) => ({ activos, funciones, proveedores });
const fx1 = (st, id = 'F1') => E.calcular(st, { hoy: HOY }).funciones.find((x) => x.id === id);

test('sin datos para calcular, una función no cuenta como «a tiempo»', () => {
  const st = base();
  st.funciones = [fn('F1')];
  let x = fx1(st);
  assert.equal(x.rtoAlcanzable, null); assert.equal(x.cumpleRto, null); assert.equal(x.duda.tipo, 'sin-dependencias');
  let r = E.calcular(st, { hoy: HOY });
  assert.equal(r.kpi.cumplenRto, 0); assert.equal(r.kpi.evaluables, 1); assert.equal(r.kpi.sinCalcular, 1); assert.equal(r.kpi.preparacion, 0);
  assert.ok(r.checks.some((c) => c.id === 'DEP-05'));
  st.funciones = [fn('F1', { dependencias: dep(['A1', 'A2']) })];
  st.activos = [ac('A1', { dependeDe: ['A2'], tiempoRecuperacion: 1 }), ac('A2', { dependeDe: ['A1'], tiempoRecuperacion: 1 })];
  x = fx1(st); assert.equal(x.cumpleRto, null); assert.equal(x.duda.tipo, 'ciclo');
  st.activos = [ac('A1', { tiempoRecuperacion: 1 })]; st.proveedores = [{ id: 'P1', nombre: 'P1', slaHoras: null }];
  st.funciones = [fn('F1', { dependencias: dep(['A1'], [], ['P1']) }), fn('F2', { dependencias: dep([], ['F1']) })];
  x = fx1(st); assert.equal(x.cumpleRto, null); assert.equal(x.duda.tipo, 'proveedor');
  assert.equal(fx1(st, 'F2').duda.tipo, 'funcion', 'la duda se hereda');
  st.activos[0].tiempoRecuperacion = 9;
  assert.equal(fx1(st).cumpleRto, false, 'si ya llega tarde, la duda no lo salva');
});

test('una prueba futura o planificada no es evidencia; una restauración probada actualiza la copia', () => {
  const st = base();
  st.funciones = [fn('F1', { dependencias: dep(['A1']) })];
  st.activos = [ac('A1', { tiempoRecuperacion: 1, datos: true, backup: { tipo: 'Diaria', frecuenciaHoras: 1, ultimaRestauracion: '2026-01-01', resultado: 'OK' } })];
  const p = (id, fecha, resultado = 'OK') => ({ id, fecha, tipo: 'restauracion', funciones: [], activos: ['A1'], rtoReal: null, rpoReal: null, resultado, accion: '' });
  st.pruebas = [p('T1', '2026-12-01')];
  let r = E.calcular(st, { hoy: HOY });
  assert.equal(r.pruebas.length, 0); assert.equal(r.planificadas.length, 1); assert.equal(r.activos[0].restauracion.fecha, '2026-01-01');
  st.pruebas = [p('T1', '2026-09-30', 'Planificada')];
  assert.equal(E.calcular(st, { hoy: HOY }).activos[0].restauracion.fecha, '2026-01-01', 'planificada y con la fecha pasada tampoco cuenta');
  st.pruebas = [p('T1', '2026-09-30')];
  r = E.calcular(st, { hoy: HOY });
  assert.equal(r.activos[0].restauracion.fecha, '2026-09-30'); assert.equal(r.activos[0].restauracion.prueba, 'T1');
  assert.ok(!r.checks.some((c) => c.id === 'BCK-02'));
});

test('simulador: la caída total sin activación coincide con el cálculo del panel', () => {
  for (const id of ['techserv', 'hospital', 'ayuntamiento']) {
    const st = caso(id); const c = E.calcular(st, { hoy: HOY });
    const sel = E.seleccionEscenario(st, 'total');
    const r = E.escenario(st, { tipo: 'total', ...sel, activacion: false });
    for (const x of r.funciones) {
      const y = c.funciones.find((f) => f.id === x.id);
      if (y.duda) { assert.equal(x.vuelve, null); continue; } // con dudas el simulador no da hora
      assert.ok(Math.abs(x.vuelve - y.rtoAlcanzable) < 1e-9, `${id} ${x.id}: ${x.vuelve} ≠ ${y.rtoAlcanzable}`);
    }
  }
});

test('simulador: ransomware y pérdida de la sede solo dan por buenas las copias que sobreviven', () => {
  const st = base(); const copia = { tipo: 'Diaria', frecuenciaHoras: 1, offsite: true, inmutable: false };
  st.funciones = [fn('F1', { dependencias: dep(['A1']) })];
  st.activos = [ac('A1', { estrategia: 'hot', tiempoRecuperacion: 0.25, datos: true, backup: copia })];
  const corre = (tipo) => E.escenario(st, { tipo, activos: ['A1'], proveedores: [], activacion: false }).funciones[0];
  let x = corre('ransomware'); assert.equal(x.vuelve, null); assert.equal(x.motivo, 'copia-cifrable');
  copia.inmutable = true; x = corre('ransomware');
  assert.ok(x.vuelve >= 24, 'la réplica hot no salva de un cifrado: se restaura desde copia');
  st.activos[0].backup = null; assert.equal(corre('ransomware').motivo, 'sin-copia');
  st.activos[0] = ac('A1', { estrategia: 'cold', tiempoRecuperacion: 10, datos: true, backup: { ...copia, offsite: false } });
  st.bcp.sitio = { tipo: 'warm', rtoActivacion: 2 };
  assert.equal(corre('sede').motivo, 'copia-en-sede');
  st.activos[0].backup.offsite = true; assert.ok(corre('sede').vuelve >= 10);
  st.bcp.sitio = { tipo: 'ninguno' }; assert.equal(corre('sede').motivo, 'sin-sitio');
});

test('simulador: solo se ven afectadas las funciones que dependen de lo que cae', () => {
  const st = base();
  st.funciones = [fn('F1', { dependencias: dep(['A2']) }), fn('F2', { dependencias: dep(['A3']) }), fn('F3', { dependencias: dep([], ['F1']) })];
  st.activos = [ac('A1', { tiempoRecuperacion: 1 }), ac('A2', { tiempoRecuperacion: 1, dependeDe: ['A1'] }), ac('A3', { tiempoRecuperacion: 1 })];
  const r = E.escenario(st, { tipo: 'activos', activos: ['A1'], proveedores: [], activacion: false });
  assert.deepEqual(r.funciones.filter((x) => x.afectada).map((x) => x.id).sort(), ['F1', 'F3']);
});

test('mejoras: el plan consigue lo mismo que todo en hot y no le sobra ningún cambio', () => {
  for (const id of ['techserv', 'hospital', 'ayuntamiento']) {
    const st = caso(id); const m = E.mejoras(st); const tarde = (cambios) => E.calcular(E.conCambios(st, cambios), { hoy: HOY }).funciones.filter((x) => x.cumpleRto === false).map((x) => x.id);
    const todo = Object.fromEntries(st.activos.map((a) => [a.id, 'hot']));
    assert.deepEqual(tarde(m.cambios), tarde(todo), id);
    for (const k of Object.keys(m.cambios)) { const menos = { ...m.cambios }; delete menos[k]; assert.ok(E.calcular(E.conCambios(st, menos), { hoy: HOY }).kpi.exposicion > E.calcular(E.conCambios(st, m.cambios), { hoy: HOY }).kpi.exposicion || tarde(menos).length > tarde(m.cambios).length, `${id}: sobra ${k}`); }
  }
  const st = caso('techserv'); const antes = JSON.stringify(st); E.mejoras(st); assert.equal(JSON.stringify(st), antes, 'no modifica el proyecto');
});

test('agenda: vencido, nunca hecho y fecha planificada solo para el ciclo en curso', () => {
  const st = base();
  st.funciones = [fn('F1', { dependencias: dep(['A1']) })];
  st.activos = [ac('A1', { tiempoRecuperacion: 1, datos: true, backup: { tipo: 'Diaria', frecuenciaHoras: 1, ultimaRestauracion: '2026-08-01', resultado: 'OK' } })];
  const ag = () => E.agenda(st, E.calcular(st, { hoy: HOY })); const rest = () => ag().find((x) => x.tipo === 'restauracion');
  assert.equal(rest().limite, '2026-08-31'); assert.equal(rest().vencida, true);
  assert.equal(ag().find((x) => x.tipo === 'ejercicio').nunca, true);
  st.agenda = { 'rest:A1': { fecha: '2026-10-10', base: '2026-08-01' } };
  assert.equal(rest().fecha, '2026-10-10');
  st.activos[0].backup.ultimaRestauracion = '2026-10-01';
  assert.notEqual(rest().fecha, '2026-10-10', 'hecha la restauración, la fecha planificada caduca');
});

test('agenda: el .ics cumple RFC 5545 (CRLF, líneas de 75 octetos, escapes, UID estable)', () => {
  const ev = [{ key: 'rest:A-01', fecha: '2026-12-31', titulo: 'Restauración; ñandú, «copia» ' + 'á'.repeat(90), detalle: 'Uno\nDos' }];
  const t = E.aIcs(ev, { dominio: 'p1' });
  assert.ok(t.endsWith('END:VCALENDAR\r\n')); assert.ok(!/[^\r]\n/.test(t));
  for (const l of t.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75, l);
  const u = t.replace(/\r\n /g, '');
  assert.match(u, /SUMMARY:Restauración\\; ñandú\\, «copia» á{90}/); assert.match(u, /DESCRIPTION:.*Uno\\nDos/);
  assert.match(u, /DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101/);
  const uid = (x) => x.match(/UID:(.+)/)[1]; assert.equal(uid(t), uid(E.aIcs(ev, { dominio: 'p1' }))); assert.notEqual(uid(t), uid(E.aIcs(ev, { dominio: 'p2' })));
});
