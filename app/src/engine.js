/* Kairos · motor de continuidad de negocio (BIA, BCP y DRP).
 * Funciones puras, sin DOM: se usan en la app y en las pruebas de Node.
 *
 * Modelo
 *  - Funciones de negocio con impacto por horizonte temporal y dimensión, RTO, RPO, MTPD y coste por hora.
 *  - Dependencias: de otras funciones, de activos TIC y de proveedores.
 *  - Activos TIC con estrategia de recuperación, tiempo de recuperación, dependencias y copias de seguridad.
 *  - Plan de continuidad: equipo de crisis, activación, comunicación, sitio alternativo.
 *  - Pruebas con RTO y RPO medidos.
 *
 * Cálculo principal: el RTO alcanzable de una función es el instante en que termina la recuperación de todo
 * lo que necesita, recorriendo la cadena de dependencias (ruta crítica). Se compara con el RTO objetivo y
 * con el MTPD, y el RPO objetivo con la frecuencia real de las copias. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.KairosEngine = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HORIZONTES = [
    { k: 'h1', label: '1 h', h: 1 }, { k: 'h4', label: '4 h', h: 4 }, { k: 'h24', label: '24 h', h: 24 },
    { k: 'h72', label: '72 h', h: 72 }, { k: 'd7', label: '7 días', h: 168 }
  ];
  const DIMENSIONES = [
    { k: 'op', label: 'Operativo' }, { k: 'le', label: 'Legal y regulatorio' },
    { k: 're', label: 'Reputación' }, { k: 'pe', label: 'Personas' }
  ];
  const NIVELES = ['Ninguno', 'Bajo', 'Medio', 'Alto', 'Crítico'];
  const CATEGORIAS = ['BÁSICA', 'MEDIA', 'ALTA'];
  const NIVELES_D = ['BAJO', 'MEDIO', 'ALTO'];
  /* Las medidas op.cont y mp.info.6 del ENS se exigen según el nivel de la dimensión de disponibilidad (RD 311/2022,
   * anexo II), no según la categoría. Si el proyecto no lo indica, se toma el máximo que permite su categoría. */
  function nivelD(st) {
    const m = (st && st.meta) || {};
    // La categoría es el máximo de las cinco dimensiones: la disponibilidad no puede superarla
    const tope = { 'BÁSICA': 'BAJO', ALTA: 'ALTO' }[m.categoria] || 'MEDIO';
    return NIVELES_D.includes(m.disponibilidad) && NIVELES_D.indexOf(m.disponibilidad) < NIVELES_D.indexOf(tope) ? m.disponibilidad : tope;
  }
  const EXIGE_ENS = { 'op.cont.1': ['MEDIO', 'ALTO'], 'op.cont.2': ['ALTO'], 'op.cont.3': ['ALTO'], 'op.cont.4': ['ALTO'],
    'mp.info.6 R1': ['MEDIO', 'ALTO'], 'mp.info.6 R2': ['ALTO'] };
  const exigeEns = (code, nivel) => !EXIGE_ENS[code] || EXIGE_ENS[code].includes(nivel);
  /* La referencia de cada incidencia solo cita la medida del ENS si el nivel del sistema la exige */
  const refAplicable = (ref, nivel) => ref.split(' · ').filter((x) => { const m = x.match(/op\.cont\.\d|mp\.info\.6 R\d/); return !m || exigeEns(m[0], nivel); }).join(' · ').replace(/^(op|mp)\./, 'ENS $1.').replace(/ · (?=(?:op|mp)\.)/g, (m, i, t) => (t.slice(0, i).includes('ENS ') ? m : ' · ENS '));
  /* Estrategias de recuperación (ISO 22301 § 8.3) y tiempo de recuperación típico en horas */
  const ESTRATEGIAS = {
    hot: { label: 'Hot standby', rto: 0.25, desc: 'Réplica síncrona y conmutación automática' },
    warm: { label: 'Warm standby', rto: 4, desc: 'Réplica periódica y conmutación semiautomática' },
    cloud: { label: 'Cloud DR', rto: 4, desc: 'Instancias en la nube activadas bajo demanda' },
    cold: { label: 'Cold standby', rto: 24, desc: 'Restauración manual desde copia' },
    ninguna: { label: 'Sin estrategia', rto: 72, desc: 'Sin medio de recuperación definido' }
  };
  const TIPOS_ACTIVO = ['Servidor', 'Base de datos', 'Aplicación', 'Red', 'Identidad', 'Almacenamiento', 'Nube', 'Puesto de trabajo'];
  const TIPOS_PRUEBA = {
    restauracion: { label: 'Restauración de copia', periodo: 30 },
    tabletop: { label: 'Ejercicio de mesa', periodo: 365 },
    simulacro: { label: 'Simulacro técnico', periodo: 90 },
    failover: { label: 'Conmutación real', periodo: 365 }
  };
  const RESULTADOS = ['OK', 'Parcial', 'Fallido', 'Planificada', 'Cancelado'];
  const SEV = ['NC mayor', 'NC menor', 'Observación'];

  const num = (v, d = null) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
  const isBlank = (v) => v === null || v === undefined || String(v).trim() === '';
  const r2 = (x) => Math.round(x * 100) / 100;
  const fmtH = (h) => {
    if (h === null || h === undefined || !Number.isFinite(h)) return '—';
    if (h === 0) return '0 h';
    if (h < 1) return `${Math.round(h * 60)} min`;
    if (h >= 48 && h % 24 === 0) return `${h / 24} días`;
    return `${r2(h)} h`.replace('.', ',');
  };
  const sumaDias = (iso, n) => { const t = new Date(iso + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const diasEntre = (a, b) => Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86400000);

  /* ---------- Impacto ---------- */
  function curvaImpacto(f) {
    // Máximo de las dimensiones en cada horizonte; la curva no puede bajar con el tiempo
    let prev = 0;
    return HORIZONTES.map((hz) => {
      const fila = (f.impacto && f.impacto[hz.k]) || {};
      const m = Math.max(prev, ...DIMENSIONES.map((d) => num(fila[d.k], 0)));
      prev = m; return m;
    });
  }
  /* MTPD indicado por la matriz: primer horizonte en que el impacto llega a «Crítico» (inaceptable) */
  function mtpdMatriz(curva) { const i = curva.findIndex((v) => v >= 4); return i < 0 ? null : HORIZONTES[i].h; }
  function criticidad(curva) {
    if (curva[2] >= 4 || curva[1] >= 3) return 'ALTA';    // crítico en 24 h o alto en 4 h
    if (curva[3] >= 3 || curva[2] >= 3) return 'MEDIA';   // alto en 72 h
    return 'BAJA';
  }
  const tieneImpacto = (f) => HORIZONTES.some((hz) => DIMENSIONES.some((d) => num(f.impacto && f.impacto[hz.k] && f.impacto[hz.k][d.k], 0) > 0));

  /* ---------- Recuperación de activos: ruta crítica ---------- */
  function tiempoActivo(a) {
    const t = num(a.tiempoRecuperacion);
    if (t !== null && t >= 0) return t;
    return (ESTRATEGIAS[a.estrategia] || ESTRATEGIAS.ninguna).rto;
  }
  /* Orden topológico de los activos (primero aquello de lo que dependen otros) e instante de fin de recuperación.
   * Los activos sin dependencias se recuperan en paralelo desde t=0. Devuelve también los ciclos. */
  function recuperacionActivos(activos) {
    const byId = new Map(activos.map((a) => [a.id, a]));
    const fin = new Map(); const inicio = new Map(); const estado = new Map(); const ciclos = []; const orden = [];
    const visitar = (id, pila) => {
      if (estado.get(id) === 2) return fin.get(id);
      if (estado.get(id) === 1) { ciclos.push([...pila.slice(pila.indexOf(id)), id]); return 0; }
      const a = byId.get(id); if (!a) return 0;
      estado.set(id, 1); pila.push(id);
      let ini = 0;
      for (const d of a.dependeDe || []) if (byId.has(d)) ini = Math.max(ini, visitar(d, pila));
      pila.pop(); estado.set(id, 2);
      inicio.set(id, ini); fin.set(id, ini + tiempoActivo(a)); orden.push(id);
      return fin.get(id);
    };
    for (const a of activos) visitar(a.id, []);
    return { fin, inicio, orden, ciclos };
  }

  /* RTO alcanzable de cada función (memoizado; los ciclos entre funciones se detectan). Además del instante y de lo que
   * marca el ritmo, devuelve lo que impide afirmar que llega a tiempo: no tener dependencias identificadas, depender de
   * un proveedor sin plazo o de elementos en círculo. «t» es entonces solo un mínimo. */
  function alcanzables({ funciones, activos, proveedores }, rec) {
    const fById = new Map(funciones.map((f) => [f.id, f])); const aById = new Map(activos.map((a) => [a.id, a])); const pById = new Map(proveedores.map((p) => [p.id, p]));
    const enCiclo = new Set(rec.ciclos.flat()); const tocaCiclo = new Map();
    const activoEnCiclo = (id, visto = new Set()) => {
      if (tocaCiclo.has(id)) return tocaCiclo.get(id);
      if (enCiclo.has(id)) return true;
      if (!enCiclo.size || visto.has(id) || !aById.has(id)) return false;
      visto.add(id); const r = (aById.get(id).dependeDe || []).some((d) => activoEnCiclo(d, visto)); tocaCiclo.set(id, r); return r;
    };
    const alc = new Map(); const fEstado = new Map(); const ciclosF = [];
    const alcanzable = (id, pila = []) => {
      if (fEstado.get(id) === 2) return alc.get(id);
      if (fEstado.get(id) === 1) { ciclosF.push([...pila.slice(pila.indexOf(id)), id]); return { t: 0, causa: null, duda: { tipo: 'ciclo', id } }; }
      const f = fById.get(id); if (!f) return { t: 0, causa: null, duda: null };
      fEstado.set(id, 1); pila.push(id);
      const dep = f.dependencias || {}; let n = 0;
      let best = { t: 0, causa: null }; let duda = null;
      const subir = (t, causa) => { if (t > best.t) best = { t, causa }; };
      for (const aId of dep.activos || []) if (aById.has(aId)) { n++; subir(rec.fin.get(aId), { tipo: 'activo', id: aId }); if (activoEnCiclo(aId)) duda = duda || { tipo: 'ciclo', id: aId }; }
      for (const pId of dep.proveedores || []) { const p = pById.get(pId); if (!p) continue; n++; const sla = num(p.slaHoras); if (sla !== null) subir(sla, { tipo: 'proveedor', id: pId }); else duda = duda || { tipo: 'proveedor', id: pId }; }
      for (const fId of dep.funciones || []) if (fById.has(fId) && fId !== id) { n++; const r = alcanzable(fId, pila); subir(r.t, { tipo: 'funcion', id: fId }); if (r.duda) duda = duda || (r.duda.tipo === 'ciclo' ? r.duda : { tipo: 'funcion', id: fId }); }
      if (!n) duda = { tipo: 'sin-dependencias', id };
      pila.pop(); fEstado.set(id, 2); const out = { ...best, duda }; alc.set(id, out);
      return out;
    };
    for (const f of funciones) alcanzable(f.id);
    return { alcanzable, ciclosF };
  }

  /* ---------- Cálculo principal ---------- */
  function calcular(st, opts = {}) {
    const hoy = opts.hoy || new Date().toISOString().slice(0, 10);
    const funciones = st.funciones || []; const activos = st.activos || []; const proveedores = st.proveedores || [];
    const fById = new Map(funciones.map((f) => [f.id, f]));
    const aById = new Map(activos.map((a) => [a.id, a]));
    const pById = new Map(proveedores.map((p) => [p.id, p]));
    const rec = recuperacionActivos(activos);

    // Activos que necesita una función, incluidos los de sus activos (cierre transitivo)
    const cierreActivos = (ids) => {
      const out = new Set(); const pila = [...ids];
      while (pila.length) { const id = pila.pop(); if (out.has(id) || !aById.has(id)) continue; out.add(id); pila.push(...(aById.get(id).dependeDe || [])); }
      return out;
    };
    const { alcanzable, ciclosF } = alcanzables({ funciones, activos, proveedores }, rec);

    const fx = funciones.map((f) => {
      const curva = curvaImpacto(f);
      const rto = num(f.rto); const rpo = num(f.rpo); const mtpd = num(f.mtpd); const coste = num(f.costeHora, 0);
      const a = alcanzable(f.id);
      const act = cierreActivos((f.dependencias && f.dependencias.activos) || []);
      // RPO alcanzable: la copia menos frecuente entre los activos que guardan datos de la función. Las copias de
      // configuración (red, directorio, servidores sin estado) no determinan la pérdida de datos de negocio.
      let rpoAlc = null; let rpoCausa = null; let sinCopia = null;
      for (const aId of act) {
        const a0 = aById.get(aId); if (a0.datos !== true) continue;
        const b = a0.backup; const fr = b && b.aplica !== false ? num(b.frecuenciaHoras) : null;
        if (fr === null) { sinCopia = sinCopia || aId; continue; }
        if (rpoAlc === null || fr > rpoAlc) { rpoAlc = fr; rpoCausa = aId; }
      }
      const crit = criticidad(curva);
      return {
        id: f.id, nombre: f.nombre, f, curva, criticidad: crit, critica: crit !== 'BAJA',
        mtpdMatriz: mtpdMatriz(curva), rto, rpo, mtpd, costeHora: coste,
        rtoAlcanzable: a.duda && a.duda.tipo === 'sin-dependencias' ? null : a.t, rtoCausa: a.causa, duda: a.duda, rpoAlcanzable: sinCopia ? Infinity : rpoAlc, rpoCausa: sinCopia || rpoCausa, sinCopia,
        activos: [...act],
        // Fuera de plazo se sabe siempre; «a tiempo» solo se afirma si no queda ninguna duda
        cumpleRto: rto === null ? null : a.t > rto + 1e-9 ? false : a.duda ? null : true,
        cumpleRpo: rpo === null ? null : sinCopia ? false : rpoAlc === null ? null : rpoAlc <= rpo + 1e-9,
        viable: rto === null || mtpd === null ? null : rto < mtpd,
        exposicion: rto === null ? 0 : Math.max(0, a.t - rto) * coste,
        impactoRto: (rto || 0) * coste,
        impactoAlcanzable: a.t * coste
      };
    });
    const fxById = new Map(fx.map((x) => [x.id, x]));

    // Objetivo que debe cumplir cada activo: el menor RTO y RPO de las funciones que lo necesitan
    const ax = activos.map((a) => {
      const usan = fx.filter((x) => x.activos.includes(a.id));
      const rtos = usan.map((x) => x.rto).filter((v) => v !== null);
      const rpos = usan.map((x) => x.rpo).filter((v) => v !== null);
      return { id: a.id, nombre: a.nombre, a, inicio: rec.inicio.get(a.id) || 0, fin: rec.fin.get(a.id) || 0, tiempo: tiempoActivo(a),
        funciones: usan.map((x) => x.id), critico: usan.some((x) => x.critica),
        rtoObjetivo: rtos.length ? Math.min(...rtos) : null, rpoObjetivo: rpos.length ? Math.min(...rpos) : null };
    });
    // Orden de recuperación: respeta dependencias; a igualdad, primero lo que exige menor RTO
    const pos = new Map(rec.orden.map((id, i) => [id, i]));
    const axOrden = [...ax].sort((p, q) => (p.inicio - q.inicio) || ((p.rtoObjetivo ?? 1e9) - (q.rtoObjetivo ?? 1e9)) || (pos.get(p.id) - pos.get(q.id)));
    axOrden.forEach((x, i) => { x.orden = i + 1; });

    // Pruebas: la más reciente por activo y por función
    const pruebas = (st.pruebas || []).slice().sort((p, q) => String(q.fecha).localeCompare(String(p.fecha)));
    // Una prueba planificada o con fecha futura todavía no es evidencia
    const hechas = pruebas.filter((p) => p.resultado !== 'Planificada' && (!p.fecha || p.fecha <= hoy));
    for (const x of ax) x.restauracion = ultimaRestauracion(x.a, hechas);
    const ultimaPrueba = (id) => hechas.find((p) => p.resultado !== 'Cancelado' && ((p.activos || []).includes(id) || (p.funciones || []).includes(id)));

    const checks = auditar(st, { fx, fxById, ax, aById, pById, rec, ciclosF, hoy, ultimaPrueba, pruebas: hechas });
    const kpi = {
      funciones: fx.length,
      criticas: fx.filter((x) => x.critica).length,
      conObjetivos: fx.filter((x) => x.rto !== null && x.rpo !== null && x.mtpd !== null).length,
      cumplenRto: fx.filter((x) => x.cumpleRto === true).length,
      evaluables: fx.filter((x) => x.rto !== null).length, // las que no se pueden confirmar cuentan: no están a tiempo
      sinCalcular: fx.filter((x) => x.rto !== null && x.cumpleRto === null).length,
      exposicion: fx.reduce((s, x) => s + x.exposicion, 0),
      peorBrecha: fx.reduce((m, x) => (x.rto !== null ? Math.max(m, (x.rtoAlcanzable || 0) - x.rto) : m), 0),
      activos: ax.length,
      pruebas: pruebas.length,
      ncMayor: checks.filter((c) => c.sev === 'NC mayor').length,
      ncMenor: checks.filter((c) => c.sev === 'NC menor').length,
      obs: checks.filter((c) => c.sev === 'Observación').length
    };
    kpi.preparacion = kpi.evaluables ? kpi.cumplenRto / kpi.evaluables : 0;
    const ens = estadoEns(st, checks);
    return { hoy, funciones: fx, fxById, activos: ax, ordenRecuperacion: axOrden, ciclos: { activos: rec.ciclos, funciones: ciclosF }, checks, kpi, ens, pruebas: hechas, planificadas: pruebas.filter((p) => p.resultado !== 'Cancelado' && p.fecha && (p.resultado === 'Planificada' || p.fecha > hoy)) };
  }

  /* Última restauración de un activo: la anotada en su copia o, si es posterior, la de una prueba de restauración */
  function ultimaRestauracion(a, pruebas) {
    const b = a.backup || {}; let r = { fecha: b.ultimaRestauracion || '', resultado: b.resultado || 'Pendiente', prueba: null };
    for (const p of pruebas) if (p.tipo === 'restauracion' && p.resultado !== 'Cancelado' && p.fecha && (p.activos || []).includes(a.id) && p.fecha > r.fecha) r = { fecha: p.fecha, resultado: p.resultado, prueba: p.id };
    return r;
  }

  /* ---------- Preauditoría: reglas ---------- */
  const REGLAS = [
    ['BIA-01', 'Función crítica sin objetivos de recuperación', 'ISO 22301 § 8.2.2 · ENS op.cont.1'],
    ['BIA-02', 'RTO igual o superior al MTPD', 'ISO 22301 § 8.2.2'],
    ['BIA-03', 'MTPD más largo de lo que admite el impacto', 'ISO 22301 § 8.2.2'],
    ['BIA-04', 'Función sin valoración de impacto', 'ISO 22301 § 8.2.2'],
    ['BIA-05', 'Función sin responsable', 'ISO 22301 § 5.3'],
    ['DEP-01', 'Dependencia que se recupera después de lo que exige la función', 'ISO 22301 § 8.2.2'],
    ['DEP-02', 'Dependencias circulares', 'ISO 22301 § 8.2.2'],
    ['DEP-03', 'Proveedor con un plazo de servicio mayor que el RTO', 'ISO 22301 § 8.3 · ISO/IEC 27001 A.5.22'],
    ['DEP-04', 'Proveedor crítico sin continuidad verificada', 'ISO/IEC 27001 A.5.22 · A.5.23'],
    ['DEP-05', 'Función sin dependencias identificadas', 'ISO 22301 § 8.2.2'],
    ['DRP-01', 'RTO no alcanzable con la estrategia actual', 'ISO 22301 § 8.3 · ENS op.cont.2'],
    ['DRP-02', 'Activo de una función crítica sin estrategia de recuperación', 'ISO 22301 § 8.3 · ENS op.cont.2'],
    ['DRP-03', 'Activo sin procedimiento de recuperación documentado', 'ISO 22301 § 8.4.4'],
    ['BCK-01', 'RPO no alcanzable con la frecuencia de copia', 'ISO/IEC 27001 A.8.13 · ENS mp.info.6'],
    ['BCK-02', 'Sin prueba de restauración reciente', 'ISO/IEC 27001 A.8.13 · ENS mp.info.6 R1'],
    ['BCK-03', 'Copias sin ejemplar fuera de la sede (3-2-1)', 'ISO/IEC 27001 A.8.13 · ENS mp.info.6 R2'],
    ['BCK-04', 'Copias sin cifrar', 'ISO/IEC 27001 A.8.13 · A.8.24 · ENS mp.info.6'],
    ['BCK-05', 'Sin copia inmutable o desconectada', 'ISO/IEC 27001 A.8.13 · CCN-STIC 817'],
    ['BCP-01', 'Rol del equipo de crisis sin suplente', 'ISO 22301 § 8.4.2'],
    ['BCP-02', 'Criterio de activación ausente o más lento que el RTO', 'ISO 22301 § 8.4.2'],
    ['BCP-03', 'Sin canal de comunicación independiente de los sistemas', 'ISO 22301 § 8.4.3'],
    ['BCP-04', 'Disponibilidad ALTA sin medios alternativos', 'ENS op.cont.4 · ISO 22301 § 8.3'],
    ['BCP-05', 'El sitio alternativo tarda más en activarse que el RTO', 'ENS op.cont.4 · ISO 22301 § 8.3'],
    ['TST-01', 'Función crítica sin ninguna prueba', 'ENS op.cont.3 · ISO 22301 § 8.5'],
    ['TST-02', 'Prueba con RTO o RPO medido peor que el objetivo', 'ENS op.cont.3 · ISO 22301 § 8.5'],
    ['TST-03', 'Prueba fallida o parcial sin acción correctiva', 'ISO 22301 § 10.1'],
    ['TST-04', 'Última prueba hace más de un año', 'ENS op.cont.3 · ISO 22301 § 8.5'],
    ['REV-01', 'Revisión del BIA vencida o sin fecha', 'ISO 22301 § 9.1 · ENS op.cont.1'],
    ['REV-02', 'Plan sin aprobación de la dirección', 'ISO 22301 § 5.1 · § 5.2'],
    ['CTM-01', 'Activo de una función crítica con riesgo de interrupción alto por exposición técnica (CTEM-Nexus)', 'ISO 22301 § 8.2.3 · ENS op.cont.1 · op.exp.4']
  ];
  const REGLA = Object.fromEntries(REGLAS.map(([id, titulo, ref]) => [id, { titulo, ref }]));

  function auditar(st, c) {
    const out = []; const cat = CATEGORIAS.includes(st.meta && st.meta.categoria) ? st.meta.categoria : 'MEDIA';
    const nivel = nivelD(st);
    const exigeContinuidad = cat !== 'BÁSICA'; // severidad de los requisitos de ISO 22301: más laxa en sistemas de categoría BÁSICA
    const add = (id, sev, ambito, detalle, recomendacion) => out.push({ id, sev, ambito, titulo: REGLA[id].titulo, detalle, recomendacion, ref: refAplicable(REGLA[id].ref, nivel) });
    const nf = (id) => (c.fxById.get(id) || { nombre: id }).nombre;
    const na = (id) => (c.aById.get(id) || { nombre: id }).nombre;

    for (const x of c.fx) {
      const f = x.f; const amb = `${x.id} · ${x.nombre}`;
      if (!tieneImpacto(f)) add('BIA-04', 'NC menor', amb, 'No hay impacto valorado en ningún horizonte. Sin él no se puede justificar la criticidad ni el MTPD.', 'Valorar el impacto operativo, legal, reputacional y sobre las personas a 1 h, 4 h, 24 h, 72 h y 7 días.');
      if (x.critica && (x.rto === null || x.rpo === null || x.mtpd === null)) {
        const falta = [x.rto === null && 'RTO', x.rpo === null && 'RPO', x.mtpd === null && 'MTPD'].filter(Boolean).join(', ');
        add('BIA-01', 'NC mayor', amb, `Criticidad ${x.criticidad} sin ${falta}.`, 'Fijar los objetivos con el responsable de la función y aprobarlos con la dirección.');
      }
      if (x.viable === false) add('BIA-02', 'NC mayor', amb, `RTO ${fmtH(x.rto)} frente a un MTPD de ${fmtH(x.mtpd)}: la función se recupera cuando el daño ya es inaceptable.`, 'Reducir el RTO por debajo del MTPD o revisar el MTPD con la dirección.');
      if (x.mtpd !== null && x.mtpdMatriz !== null && x.mtpd > x.mtpdMatriz) add('BIA-03', 'NC menor', amb, `MTPD declarado ${fmtH(x.mtpd)}; la matriz de impacto alcanza «Crítico» a las ${fmtH(x.mtpdMatriz)}.`, `Bajar el MTPD a ${fmtH(x.mtpdMatriz)} o revisar la valoración del impacto.`);
      if (x.duda && x.duda.tipo === 'sin-dependencias') add('DEP-05', x.critica ? 'NC menor' : 'Observación', amb, 'No consta de qué activos, funciones o proveedores depende: no se puede calcular cuándo vuelve.', 'Enlazar en su ficha todo lo que necesita para volver a funcionar.');
      if (isBlank(f.responsable)) add('BIA-05', 'Observación', amb, 'La función no tiene responsable de negocio asignado.', 'Asignar un responsable que valide el impacto y los objetivos.');
      if (x.rto !== null) {
        for (const fId of (f.dependencias && f.dependencias.funciones) || []) {
          const d = c.fxById.get(fId); if (!d || d.rto === null) continue;
          if (d.rto > x.rto) add('DEP-01', 'NC mayor', amb, `Depende de ${d.id} · ${d.nombre}, con RTO ${fmtH(d.rto)}, mayor que su propio RTO de ${fmtH(x.rto)}.`, `Alinear el RTO de ${d.id} a ${fmtH(x.rto)} como máximo o eliminar la dependencia.`);
        }
        for (const pId of (f.dependencias && f.dependencias.proveedores) || []) {
          const p = c.pById.get(pId); if (!p) continue; const sla = num(p.slaHoras);
          if (sla === null) add('DEP-03', x.critica ? 'NC menor' : 'Observación', amb, `El proveedor ${p.nombre} no tiene plazo de restablecimiento acordado.`, 'Incluir en el contrato un plazo de restablecimiento compatible con el RTO.');
          else if (sla > x.rto) add('DEP-03', x.critica ? 'NC mayor' : 'NC menor', amb, `${p.nombre} se compromete a ${fmtH(sla)}; la función necesita ${fmtH(x.rto)}.`, 'Renegociar el acuerdo de nivel de servicio o disponer de un proveedor o medio alternativo.');
        }
        if (x.cumpleRto === false) {
          const cz = x.rtoCausa; const quien = !cz ? '' : cz.tipo === 'activo' ? `el activo ${cz.id} · ${na(cz.id)}` : cz.tipo === 'proveedor' ? `el proveedor ${(c.pById.get(cz.id) || {}).nombre || cz.id}` : `la función ${cz.id} · ${nf(cz.id)}`;
          add('DRP-01', x.critica ? 'NC mayor' : 'NC menor', amb, `RTO objetivo ${fmtH(x.rto)}; con las estrategias actuales la función vuelve a las ${fmtH(x.rtoAlcanzable)}. Marca el ritmo ${quien}.${x.costeHora ? ` Exposición: ${Math.round(x.exposicion).toLocaleString('es-ES')} € por incidente.` : ''}`, 'Mejorar la estrategia del elemento que marca el ritmo (p. ej. de cold a warm standby) o reconsiderar el RTO.');
        }
      }
      if (x.cumpleRpo === false && x.sinCopia) add('BCK-01', x.critica ? 'NC mayor' : 'NC menor', amb, `RPO objetivo ${fmtH(x.rpo)}; ${c.aById.get(x.sinCopia).nombre} guarda datos de la función y no tiene copia definida.`, `Definir la copia de ${x.sinCopia} con una frecuencia de ${fmtH(x.rpo)} como máximo.`);
      else if (x.cumpleRpo === false) add('BCK-01', x.critica ? 'NC mayor' : 'NC menor', amb, `RPO objetivo ${fmtH(x.rpo)}; la copia de ${c.aById.get(x.rpoCausa).nombre} se hace cada ${fmtH(x.rpoAlcanzable)}.`, `Aumentar la frecuencia de copia o replicar ${x.rpoCausa} para que la pérdida máxima no supere ${fmtH(x.rpo)}.`);
      for (const pId of (f.dependencias && f.dependencias.proveedores) || []) {
        const p = c.pById.get(pId); if (p && x.critica && !p.bcmVerificado) add('DEP-04', 'Observación', `${p.id} · ${p.nombre}`, `Sostiene la función crítica ${x.id} y no se ha verificado su plan de continuidad.`, 'Solicitar evidencias del plan de continuidad del proveedor y de sus pruebas.');
      }
      if (x.critica && exigeContinuidad && !c.ultimaPrueba(x.id) && !x.activos.some((aId) => c.ultimaPrueba(aId))) add('TST-01', 'NC mayor', amb, 'Ninguna prueba registrada sobre la función ni sobre sus activos.', 'Planificar al menos un ejercicio de mesa y una restauración de los activos que la sostienen.');
    }
    for (const cyc of c.rec.ciclos) add('DEP-02', 'NC mayor', cyc.join(' → '), 'Los activos dependen unos de otros en círculo: no existe un orden de recuperación posible.', 'Romper el ciclo identificando qué componente puede arrancar sin el otro.');
    for (const cyc of c.ciclosF) add('DEP-02', 'NC mayor', cyc.join(' → '), 'Las funciones dependen unas de otras en círculo.', 'Revisar el mapa de dependencias con los responsables de cada función.');

    for (const x of c.ax) {
      const a = x.a; const amb = `${a.id} · ${a.nombre}`;
      if (x.critico && (!a.estrategia || a.estrategia === 'ninguna')) add('DRP-02', exigeContinuidad ? 'NC mayor' : 'NC menor', amb, `Sostiene ${x.funciones.join(', ')} y no tiene estrategia de recuperación.`, 'Elegir hot, warm, cold standby o recuperación en la nube según el RTO de las funciones.');
      const pr = a.procedimiento || {};
      if (x.critico && (isBlank(pr.pasos) || isBlank(pr.exito))) add('DRP-03', 'NC menor', amb, `Falta ${[isBlank(pr.pasos) && 'el paso a paso', isBlank(pr.exito) && 'el criterio de éxito'].filter(Boolean).join(' y ')}.`, 'Documentar pasos ejecutables por un técnico sin conocimiento previo y cómo se verifica que funciona.');
      const b = a.backup;
      if (b && b.aplica !== false) {
        const lim = x.critico && a.datos === true ? 30 : 90; // datos de funciones críticas: mensual; configuración y resto: trimestral
        const rest = x.restauracion; const ult = rest.fecha;
        const sevR = x.critico && a.datos === true ? 'NC mayor' : 'NC menor';
        if (!ult) add('BCK-02', sevR, amb, 'No consta ninguna prueba de restauración.', `Restaurar una muestra y registrar fecha, responsable y resultado (al menos cada ${lim} días).`);
        else { const d = diasEntre(ult, c.hoy); if (d > lim) add('BCK-02', sevR, amb, `Última restauración el ${ult}, hace ${d} días (límite: ${lim}).`, 'Repetir la prueba de restauración y registrar el resultado.'); }
        if (rest.resultado === 'Fallido') add('BCK-02', 'NC mayor', amb, 'La última prueba de restauración falló.', 'Corregir la causa y repetir la prueba.');
        if (!b.offsite) add('BCK-03', x.critico ? 'NC menor' : 'Observación', amb, 'No hay copia fuera de la sede principal.', 'Aplicar la regla 3-2-1: tres copias, dos soportes, una fuera de la sede.');
        if (!b.cifrado) add('BCK-04', 'NC menor', amb, 'Las copias no están cifradas.', 'Cifrar las copias en tránsito y en reposo y custodiar las claves aparte.');
        if (x.critico && a.datos === true && !b.inmutable) add('BCK-05', 'Observación', amb, 'Ninguna copia inmutable o desconectada: un ransomware podría cifrar también las copias.', 'Mantener al menos una copia inmutable o fuera de línea.');
      }
    }

    // Exposición técnica importada de CTEM-Nexus: un ciberataque es el escenario de interrupción más probable
    const ctem = (st.ctem && st.ctem.activos) || {};
    for (const x of c.ax) {
      const e = ctem[x.a.id];
      if (!e || !x.critico || e.riesgoInterrupcion !== 'alto') continue;
      add('CTM-01', 'NC menor', `${x.a.id} · ${x.a.nombre}`, `Sostiene ${x.funciones.join(', ')}. CTEM-Nexus ve ${e.abiertos} hallazgo${e.abiertos === 1 ? '' : 's'} abierto${e.abiertos === 1 ? '' : 's'} (${e.criticos} crítico${e.criticos === 1 ? '' : 's'}, ${e.kev} explotado${e.kev === 1 ? '' : 's'} activamente) y ${e.rutasDeAtaque} ruta${e.rutasDeAtaque === 1 ? '' : 's'} de ataque${e.peorHallazgo ? `; el peor: ${e.peorHallazgo}` : ''}.`, 'Coordinar con seguridad la corrección de esos hallazgos y ensayar en el BCP el escenario de ciberataque sobre este activo.');
    }

    const bcp = st.bcp || {};
    for (const r of bcp.equipo || []) if (!isBlank(r.titular) && isBlank(r.suplente)) add('BCP-01', exigeContinuidad ? 'NC menor' : 'Observación', r.rol || 'Equipo de crisis', `${r.titular} no tiene suplente: si no está disponible, el plan se detiene.`, 'Designar un suplente con la misma autoridad y formación.');
    if ((bcp.equipo || []).length === 0 || (bcp.equipo || []).every((r) => isBlank(r.titular))) add('BCP-01', exigeContinuidad ? 'NC mayor' : 'NC menor', 'Equipo de crisis', 'No hay equipo de crisis designado.', 'Designar al menos responsable de crisis, de recuperación técnica y de comunicación, con suplentes.');
    const minRtoCrit = Math.min(...c.fx.filter((x) => x.critica && x.rto !== null).map((x) => x.rto));
    const umbral = num(bcp.activacion && bcp.activacion.umbralHoras);
    if (umbral === null || isBlank(bcp.activacion && bcp.activacion.autorizado)) add('BCP-02', exigeContinuidad ? 'NC menor' : 'Observación', 'Activación', 'No hay umbral objetivo de activación o persona autorizada para activar el plan.', 'Fijar un umbral de tiempo sin servicio que active el plan sin esperar a una decisión ad hoc.');
    else if (Number.isFinite(minRtoCrit) && umbral >= minRtoCrit) add('BCP-02', 'NC mayor', 'Activación', `El plan se activa a las ${fmtH(umbral)} y la función crítica más exigente tiene un RTO de ${fmtH(minRtoCrit)}: se activaría con el objetivo ya incumplido.`, `Bajar el umbral de activación por debajo de ${fmtH(minRtoCrit)}.`);
    const com = bcp.comunicacion || {};
    if (isBlank(com.secundario)) add('BCP-03', exigeContinuidad ? 'NC menor' : 'Observación', 'Comunicación', 'No hay canal secundario que funcione con los sistemas caídos.', 'Definir un canal alternativo (telefonía móvil, mensajería externa, lista de contactos impresa).');
    const site = bcp.sitio || {};
    const hayCritica = c.fx.some((x) => x.critica);
    if (nivel === 'ALTO' && hayCritica && (!site.tipo || site.tipo === 'ninguno')) add('BCP-04', 'NC mayor', 'Sitio alternativo', 'Sistema de nivel ALTO de disponibilidad sin sitio alternativo ni medios alternativos documentados.', 'Disponer de un sitio de recuperación o de medios manuales probados para los servicios esenciales.');
    const rtoSitio = num(site.rtoActivacion);
    if (site.tipo && site.tipo !== 'ninguno' && rtoSitio !== null && Number.isFinite(minRtoCrit) && rtoSitio > minRtoCrit) add('BCP-05', 'NC mayor', 'Sitio alternativo', `Activar el sitio alternativo lleva ${fmtH(rtoSitio)}; la función crítica más exigente necesita ${fmtH(minRtoCrit)}.`, 'Mejorar la preparación del sitio alternativo o revisar qué funciones dependen de él.');

    for (const p of c.pruebas) {
      if (p.resultado === 'Cancelado') continue;
      const amb = `${p.id} · ${(TIPOS_PRUEBA[p.tipo] || {}).label || p.tipo} · ${p.fecha || 'sin fecha'}`;
      const objs = [...(p.funciones || []).map((id) => c.fxById.get(id)).filter(Boolean)];
      const rtoReal = num(p.rtoReal); const rpoReal = num(p.rpoReal);
      const peorRto = objs.filter((x) => x.rto !== null && rtoReal !== null && rtoReal > x.rto);
      const peorRpo = objs.filter((x) => x.rpo !== null && rpoReal !== null && rpoReal > x.rpo);
      if (peorRto.length || peorRpo.length) {
        const txt = [peorRto.length && `RTO medido ${fmtH(rtoReal)} frente a ${peorRto.map((x) => `${fmtH(x.rto)} (${x.id})`).join(', ')}`, peorRpo.length && `RPO medido ${fmtH(rpoReal)} frente a ${peorRpo.map((x) => `${fmtH(x.rpo)} (${x.id})`).join(', ')}`].filter(Boolean).join('; ');
        add('TST-02', isBlank(p.accion) ? 'NC mayor' : 'NC menor', amb, `${txt}.${isBlank(p.accion) ? ' Sin acción correctiva.' : ` Acción en curso: ${p.accion}`}`, 'Corregir la causa, repetir la prueba y actualizar el BIA si el objetivo no es realista.');
      }
      if ((p.resultado === 'Fallido' || p.resultado === 'Parcial') && isBlank(p.accion)) add('TST-03', p.resultado === 'Fallido' ? 'NC mayor' : 'NC menor', amb, `Resultado «${p.resultado}» sin acción correctiva asignada.`, 'Registrar la acción, el responsable y la fecha límite.');
    }
    const ultimaGlobal = c.pruebas.find((p) => p.resultado !== 'Cancelado' && p.fecha);
    if (exigeContinuidad && ultimaGlobal && diasEntre(ultimaGlobal.fecha, c.hoy) > 365) add('TST-04', 'NC menor', 'Programa de pruebas', `La última prueba es del ${ultimaGlobal.fecha}.`, 'Ejecutar al menos un ejercicio al año sobre los servicios críticos.');

    const rv = st.revision || {};
    if (!rv.proxima) add('REV-01', 'NC menor', 'Revisión', 'No hay fecha de próxima revisión.', 'Programar la revisión al menos anual y ante cambios significativos.');
    else if (rv.proxima < c.hoy) add('REV-01', 'NC menor', 'Revisión', `La revisión programada para el ${rv.proxima} está vencida.`, 'Revisar el BIA y el plan y registrar la nueva versión.');
    if (isBlank(rv.aprobadoPor)) add('REV-02', 'NC menor', 'Aprobación', 'No consta quién aprueba el plan.', 'Aprobar el BIA y el plan en el comité de dirección y conservar el acta.');

    const peso = { 'NC mayor': 0, 'NC menor': 1, 'Observación': 2 };
    return out.sort((p, q) => peso[p.sev] - peso[q.sev] || p.id.localeCompare(q.id));
  }

  /* Estado de las medidas de continuidad del ENS (RD 311/2022, Anexo II) según el nivel de disponibilidad */
  function estadoEns(st, checks) {
    const nivel = nivelD(st);
    const reglas = { 'op.cont.1': ['BIA-', 'DEP-', 'REV-'], 'op.cont.2': ['DRP-', 'BCP-01', 'BCP-02', 'BCP-03', 'BCK-'], 'op.cont.3': ['TST-'], 'op.cont.4': ['BCP-04', 'BCP-05'] };
    const nombres = { 'op.cont.1': 'Análisis de impacto', 'op.cont.2': 'Plan de continuidad', 'op.cont.3': 'Pruebas periódicas', 'op.cont.4': 'Medios alternativos' };
    return Object.keys(nombres).map((code) => {
      const own = checks.filter((ch) => reglas[code].some((p) => ch.id.startsWith(p)));
      const aplica = exigeEns(code, nivel);
      const may = own.filter((x) => x.sev === 'NC mayor').length; const men = own.filter((x) => x.sev === 'NC menor').length;
      return { code, nombre: nombres[code], aplica, ncMayor: may, ncMenor: men, estado: !aplica ? 'No exigida' : may ? 'No conforme' : men ? 'Con incidencias' : 'Conforme' };
    });
  }

  /* ---------- Simulador: qué pasa si cae algo ----------
   * A diferencia del cálculo principal (cae todo a la vez), aquí solo se recupera lo afectado; lo demás sigue en pie.
   * Cada tipo de incidente invalida unos medios de recuperación u otros. «fin: null» es que con lo declarado no hay
   * forma demostrable de recuperar el activo, y «motivo» dice por qué. */
  const ESCENARIOS = {
    total: { label: 'Caída total', desc: 'Todos los activos y proveedores fallan a la vez. Es el supuesto del panel.' },
    ransomware: { label: 'Ransomware', desc: 'El cifrado llega también a las réplicas: solo sirven las copias inmutables o desconectadas.' },
    sede: { label: 'Pérdida de la sede', desc: 'Incendio, inundación o corte prolongado: solo sirve lo que está fuera de la sede.' },
    activos: { label: 'Fallo de un activo', desc: 'Caen los activos que elijas; se ve hasta dónde llega el efecto.' },
    proveedor: { label: 'Caída de un proveedor', desc: 'Un tercero deja de prestar servicio hasta el plazo que tiene comprometido.' }
  };
  function seleccionEscenario(st, tipo) {
    const act = st.activos || []; const prov = st.proveedores || [];
    if (tipo === 'total') return { activos: act.map((a) => a.id), proveedores: prov.map((p) => p.id) };
    if (tipo === 'ransomware') return { activos: act.filter((a) => a.tipo !== 'Red' && a.tipo !== 'Nube').map((a) => a.id), proveedores: [] };
    if (tipo === 'sede') return { activos: act.filter((a) => a.tipo !== 'Nube' && a.estrategia !== 'cloud').map((a) => a.id), proveedores: [] };
    if (tipo === 'proveedor') return { activos: [], proveedores: prov.slice(0, 1).map((p) => p.id) };
    return { activos: act.slice(0, 1).map((a) => a.id), proveedores: [] };
  }
  function escenario(st, op = {}) {
    const tipo = ESCENARIOS[op.tipo] ? op.tipo : 'total';
    const activos = st.activos || []; const funciones = st.funciones || []; const proveedores = st.proveedores || [];
    const def = seleccionEscenario(st, tipo); const caenA = new Set(op.activos || def.activos); const caenP = new Set(op.proveedores || def.proveedores);
    const aById = new Map(activos.map((a) => [a.id, a])); const pById = new Map(proveedores.map((p) => [p.id, p])); const fById = new Map(funciones.map((f) => [f.id, f]));
    const bcp = st.bcp || {}; const site = bcp.sitio || {}; const umbral = num(bcp.activacion && bcp.activacion.umbralHoras);
    const espera = op.activacion ? umbral || 0 : 0;
    const sinCopiaDe = (a) => !a.backup || a.backup.aplica === false || num(a.backup.frecuenciaHoras) === null;

    /* Tiempo propio de un activo afectado y desde cuándo puede empezar */
    const propio = (a) => {
      const t = tiempoActivo(a); const auto = a.estrategia === 'hot'; const desde = auto ? 0 : espera;
      if (tipo === 'ransomware') {
        if (a.datos === true && sinCopiaDe(a)) return { motivo: 'sin-copia' };
        if (a.datos === true && a.backup.inmutable !== true) return { motivo: 'copia-cifrable' };
        const replica = a.estrategia === 'hot' || a.estrategia === 'warm';
        return { t: replica ? Math.max(t, ESTRATEGIAS.cold.rto) : t, desde: espera, nota: replica ? 'replica' : null };
      }
      if (tipo === 'sede' && (a.estrategia === 'cold' || a.estrategia === 'ninguna' || !a.estrategia)) {
        if (a.datos === true && sinCopiaDe(a)) return { motivo: 'sin-copia' };
        if (a.datos === true && a.backup.offsite !== true) return { motivo: 'copia-en-sede' };
        if (!site.tipo || site.tipo === 'ninguno') return { motivo: 'sin-sitio' };
        const s = num(site.rtoActivacion); if (s === null) return { motivo: 'sitio-sin-plazo' };
        return { t, desde: espera + s, nota: 'sitio' };
      }
      return { t, desde };
    };
    const res = new Map(); const enCurso = new Set();
    const activo = (id) => {
      if (res.has(id)) return res.get(id);
      if (enCurso.has(id)) return { fin: null, motivo: 'ciclo', origen: id };
      enCurso.add(id);
      const a = aById.get(id); const cae = caenA.has(id); let ini = 0; let bloqueo = null; let arrastra = false; let origen = id;
      for (const d of a.dependeDe || []) {
        if (!aById.has(d)) continue; const r = activo(d);
        if (r.fin === null) { bloqueo = bloqueo || r; continue; }
        if (r.fin > 0) arrastra = true;
        if (r.fin > ini) { ini = r.fin; if (!cae) origen = r.origen; }
      }
      let out = { id, afectado: cae, arrastrado: !cae && (arrastra || !!bloqueo), inicio: ini, fin: ini, motivo: null, origen, nota: null };
      if (cae) {
        const p = propio(a);
        if (p.motivo) out = { ...out, fin: null, motivo: p.motivo, origen: id };
        else { const i = Math.max(ini, p.desde || 0); out = { ...out, inicio: i, fin: i + p.t, nota: p.nota || null }; }
      }
      if (bloqueo && out.motivo === null) out = { ...out, fin: null, motivo: bloqueo.motivo, origen: bloqueo.origen };
      enCurso.delete(id); res.set(id, out); return out;
    };
    activos.forEach((a) => activo(a.id));

    const rf = new Map(); const fCurso = new Set();
    const funcion = (id) => {
      if (rf.has(id)) return rf.get(id);
      if (fCurso.has(id)) return { t: null, motivo: 'ciclo', causa: { tipo: 'funcion', id } };
      fCurso.add(id); const dep = fById.get(id).dependencias || {}; let out = { t: 0, motivo: null, causa: null };
      const ver = (t, motivo, causa) => { if (out.t === null) return; if (t === null) out = { t: null, motivo, causa }; else if (t > out.t) out = { t, motivo: null, causa }; };
      for (const a of dep.activos || []) if (res.has(a)) { const r = res.get(a); ver(r.fin, r.motivo, { tipo: 'activo', id: r.fin === null ? r.origen : a }); }
      for (const p of dep.proveedores || []) if (caenP.has(p) && pById.has(p)) ver(num(pById.get(p).slaHoras), 'proveedor-sin-plazo', { tipo: 'proveedor', id: p });
      for (const f of dep.funciones || []) if (fById.has(f) && f !== id) { const r = funcion(f); ver(r.t, r.motivo, r.t === null ? r.causa : { tipo: 'funcion', id: f }); }
      fCurso.delete(id); rf.set(id, out); return out;
    };
    /* Datos perdidos: los de los activos afectados que se restauran desde copia */
    const cierre = (ids, out = new Set()) => { for (const id of ids) if (aById.has(id) && !out.has(id)) { out.add(id); cierre(aById.get(id).dependeDe || [], out); } return out; };
    const fx = funciones.map((f) => {
      const r = funcion(f.id); const rto = num(f.rto); const rpo = num(f.rpo); const mtpd = num(f.mtpd); const coste = num(f.costeHora, 0);
      const datos = [...cierre((f.dependencias && f.dependencias.activos) || [])].filter((id) => caenA.has(id) && aById.get(id).datos === true);
      const perdida = datos.length ? (datos.some((id) => sinCopiaDe(aById.get(id))) ? null : Math.max(...datos.map((id) => num(aById.get(id).backup.frecuenciaHoras)))) : 0;
      const n = f.dependencias ? ['activos', 'funciones', 'proveedores'].reduce((s, k) => s + (f.dependencias[k] || []).length, 0) : 0;
      return { id: f.id, nombre: f.nombre, rto, rpo, mtpd, vuelve: r.t, motivo: r.motivo, causa: r.causa, sinDatos: n === 0,
        afectada: r.t === null || r.t > 0 || r.causa !== null, aTiempo: rto === null || n === 0 ? null : r.t !== null && r.t <= rto + 1e-9,
        superaMtpd: mtpd === null ? null : r.t === null || r.t > mtpd, perdida, cumpleRpo: rpo === null ? null : perdida !== null && perdida <= rpo + 1e-9,
        coste: r.t === null ? null : r.t * coste, costeHora: coste };
    });
    const af = fx.filter((x) => x.afectada);
    return { tipo, seleccion: { activos: activos.map((a) => a.id).filter((id) => caenA.has(id)), proveedores: proveedores.map((p) => p.id).filter((id) => caenP.has(id)) }, espera, umbralDefinido: umbral !== null,
      activos: activos.map((a) => ({ ...res.get(a.id), nombre: a.nombre })), funciones: fx,
      kpi: { afectadas: af.length, enPie: fx.length - af.length, aTiempo: af.filter((x) => x.aTiempo === true).length, tarde: af.filter((x) => x.aTiempo === false && x.vuelve !== null).length, sinVuelta: af.filter((x) => x.vuelve === null).length, superanMtpd: af.filter((x) => x.superaMtpd).length,
        coste: af.reduce((s, x) => s + (x.coste || 0), 0), costeAbierto: af.some((x) => x.coste === null && x.costeHora > 0) } };
  }

  /* ---------- Mejoras: qué cambiar para llegar a tiempo ----------
   * Un cambio pone a un activo una estrategia más rápida con su tiempo típico. El plan mínimo parte de cambiarlo todo y
   * quita o rebaja cambios mientras no se pierda ninguna función: lo que queda es irreducible (ninguno sobra). */
  function conCambios(st, cambios) {
    return { ...st, activos: (st.activos || []).map((a) => (cambios[a.id] && ESTRATEGIAS[cambios[a.id]] ? { ...a, estrategia: cambios[a.id], tiempoRecuperacion: null } : a)) };
  }
  function valorar(st) {
    const { alcanzable } = alcanzables({ funciones: st.funciones || [], activos: st.activos || [], proveedores: st.proveedores || [] }, recuperacionActivos(st.activos || []));
    const tarde = []; const inciertas = []; let exposicion = 0; const t = {};
    for (const f of st.funciones || []) { const rto = num(f.rto); const r = alcanzable(f.id); t[f.id] = r.t; if (rto === null) continue; if (r.t > rto + 1e-9) { tarde.push(f.id); exposicion += (r.t - rto) * num(f.costeHora, 0); } else if (r.duda) inciertas.push(f.id); }
    return { tarde, inciertas, exposicion, t };
  }
  function mejoras(st) {
    const base = valorar(st); const activos = st.activos || []; const aById = new Map(activos.map((a) => [a.id, a])); const fById = new Map((st.funciones || []).map((f) => [f.id, f]));
    // Solo interesan los activos que sostienen, directa o indirectamente, a una función que llega tarde
    const rel = new Set(); const vf = new Set();
    const deA = (id) => { if (aById.has(id) && !rel.has(id)) { rel.add(id); (aById.get(id).dependeDe || []).forEach(deA); } };
    const deF = (id) => { if (!fById.has(id) || vf.has(id)) return; vf.add(id); const d = fById.get(id).dependencias || {}; (d.activos || []).forEach(deA); (d.funciones || []).forEach(deF); };
    base.tarde.forEach(deF);
    const opciones = (a) => ['warm', 'hot'].filter((k) => ESTRATEGIAS[k].rto < tiempoActivo(a) - 1e-9);
    const cand = activos.filter((a) => rel.has(a.id) && opciones(a).length);
    // Vale si no llega tarde ninguna otra y las que no tienen arreglo con activos quedan igual de cerca que cambiándolo todo
    const igual = (v, obj) => v.tarde.length === obj.tarde.length && v.tarde.every((x) => obj.tarde.includes(x) && v.t[x] <= obj.t[x] + 1e-9);

    const cambios = Object.fromEntries(cand.map((a) => [a.id, 'hot'])); const tope = valorar(conCambios(st, cambios));
    // Primero se intenta dejar como está lo que menos tarda: es lo que menos aporta
    for (const a of [...cand].sort((p, q) => tiempoActivo(p) - tiempoActivo(q) || p.id.localeCompare(q.id))) {
      const sin = { ...cambios }; delete sin[a.id];
      if (igual(valorar(conCambios(st, sin)), tope)) { delete cambios[a.id]; continue; }
      if (opciones(a).includes('warm') && igual(valorar(conCambios(st, { ...cambios, [a.id]: 'warm' })), tope)) cambios[a.id] = 'warm';
    }
    const plan = valorar(conCambios(st, cambios));
    const sueltas = [];
    for (const a of cand) for (const k of opciones(a)) {
      const v = valorar(conCambios(st, { [a.id]: k })); const rescata = base.tarde.filter((f) => !v.tarde.includes(f));
      if (base.exposicion - v.exposicion > 0.5 || rescata.length) sueltas.push({ id: a.id, estrategia: k, ahorro: base.exposicion - v.exposicion, rescata });
    }
    sueltas.sort((p, q) => q.rescata.length - p.rescata.length || q.ahorro - p.ahorro || (p.estrategia === 'warm' ? -1 : 1));
    // Si la opción lenta de un activo consigue lo mismo que la rápida, la rápida sobra
    const utiles = sueltas.filter((x) => x.estrategia === 'warm' || !sueltas.some((y) => y.id === x.id && y.estrategia === 'warm' && y.ahorro >= x.ahorro - 0.5 && y.rescata.length >= x.rescata.length));
    return { base, cambios, plan, sinArreglo: tope.tarde, sueltas: utiles.slice(0, 8), candidatos: cand.map((a) => a.id) };
  }

  /* ---------- Agenda: lo que vence y cuándo ---------- */
  function agenda(st, c) {
    const hoy = c.hoy; const out = []; const plan = (st && st.agenda) || {};
    // «base» identifica el ciclo: al registrar la prueba cambia, y la fecha planificada para el anterior deja de valer
    const add = (key, tipo, ref, nombre, limite, base, extra = {}) => {
      const p = plan[key]; const planificada = p && p.base === base ? p.fecha : '';
      out.push({ key, tipo, ref, nombre, limite, base, planificada, fecha: planificada || limite, vencida: limite < hoy || base === 'nunca', nunca: base === 'nunca', ...extra });
    };
    for (const x of c.activos) {
      const b = x.a.backup; if (!b || b.aplica === false) continue;
      const dias = x.critico && x.a.datos === true ? 30 : 90; const u = x.restauracion.fecha;
      add(`rest:${x.id}`, 'restauracion', x.id, x.nombre, u ? sumaDias(u, dias) : hoy, u || 'nunca', { dias });
    }
    for (const x of c.funciones.filter((f) => f.critica)) {
      const u = c.pruebas.find((p) => p.resultado !== 'Cancelado' && p.fecha && (p.funciones || []).includes(x.id));
      add(`ejer:${x.id}`, 'ejercicio', x.id, x.nombre, u ? sumaDias(u.fecha, 365) : hoy, u ? u.fecha : 'nunca', { dias: 365 });
    }
    const rv = (st.revision && st.revision.proxima) || '';
    add('rev', 'revision', '', '', rv || hoy, rv || 'nunca');
    for (const p of c.planificadas) out.push({ key: `prueba:${p.id}`, tipo: 'prueba', ref: p.id, nombre: (TIPOS_PRUEBA[p.tipo] || {}).label || p.tipo, limite: p.fecha, base: p.fecha, planificada: p.fecha, fecha: p.fecha, vencida: p.fecha < hoy, nunca: false, fija: true });
    const vistas = new Set();
    for (const ch of c.checks) {
      const k = `${ch.id}|${ch.ambito}`.slice(0, 200); const a = st.acciones && st.acciones[k];
      if (!a || !a.fecha || a.estado === 'Hecha' || vistas.has(k)) continue; vistas.add(k);
      out.push({ key: `acc:${k}`, tipo: 'accion', ref: ch.id, nombre: ch.titulo, ambito: ch.ambito, responsable: a.responsable || '', limite: a.fecha, base: a.fecha, planificada: a.fecha, fecha: a.fecha, vencida: a.fecha < hoy, nunca: false, fija: true });
    }
    return out.sort((p, q) => p.fecha.localeCompare(q.fecha) || p.key.localeCompare(q.key));
  }
  /* Calendario iCalendar (RFC 5545): días completos, aviso una semana antes, líneas de 75 octetos como máximo */
  function aIcs(eventos, { dominio = 'kairos', ahora = new Date(), aviso = '', nombre = 'KAIROS' } = {}) {
    const e = (t) => String(t ?? '').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
    const oct = (ch) => { const n = ch.codePointAt(0); return n < 0x80 ? 1 : n < 0x800 ? 2 : n < 0x10000 ? 3 : 4; };
    const pliega = (l) => { let out = ''; let n = 0; for (const ch of l) { const k = oct(ch); if (n + k > 75) { out += '\r\n '; n = 1; } out += ch; n += k; } return out; };
    const d = (iso) => iso.replace(/-/g, ''); const sello = ahora.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const uid = (k) => { let h = 5381; let g = 52711; for (let i = 0; i < k.length; i++) { h = ((h * 33) ^ k.charCodeAt(i)) >>> 0; g = ((g * 31) + k.charCodeAt(i)) >>> 0; } return h.toString(16).padStart(8, '0') + g.toString(16).padStart(8, '0'); };
    const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//KAIROS//Agenda de continuidad//ES', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${e(nombre)}`];
    for (const x of eventos) L.push('BEGIN:VEVENT', `UID:${uid(dominio + '|' + x.key)}@kairos`, `DTSTAMP:${sello}`, `DTSTART;VALUE=DATE:${d(x.fecha)}`, `DTEND;VALUE=DATE:${d(sumaDias(x.fecha, 1))}`, `SUMMARY:${e(x.titulo)}`, ...(x.detalle ? [`DESCRIPTION:${e(x.detalle)}`] : []), 'TRANSP:TRANSPARENT', 'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${e(aviso || x.titulo)}`, 'TRIGGER:-P7D', 'END:VALARM', 'END:VEVENT');
    L.push('END:VCALENDAR');
    return L.map(pliega).join('\r\n') + '\r\n';
  }

  /* Instantánea para el historial del panel */
  function instantanea(r) {
    return { preparacion: r.kpi.preparacion, ncMayor: r.kpi.ncMayor, ncMenor: r.kpi.ncMenor, exposicion: Math.round(r.kpi.exposicion) };
  }

  /* ---------- Ecosistema: sobre «yrd-ecosistema» con CTEM-Nexus ---------- */
  const ECO = 'yrd-ecosistema';
  const isO = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const tx = (v, n) => (typeof v === 'string' ? v : typeof v === 'number' && isFinite(v) ? String(v) : '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n || 200);
  const ent = (v, max) => { const x = typeof v === 'number' && isFinite(v) ? Math.round(v) : 0; return Math.max(0, Math.min(max || 1e6, x)); };
  /** BIA como sobre «bia»: cada activo con las funciones que lo usan y sus objetivos (CTEM-Nexus calcula la criticidad). */
  function aSobreBia(st, c, version, ahora) {
    const datos = c.activos.map((x) => ({
      activo: x.a.id, nombre: x.a.nombre, tipo: x.a.tipo, responsable: tx(x.a.responsable, 120), dependeDe: [...(x.a.dependeDe || [])],
      funciones: x.funciones.map((id) => { const f = c.fxById.get(id); return { id, nombre: f ? f.nombre : id, rto: f ? f.rto : null, rpo: f ? f.rpo : null, mtpd: f ? f.mtpd : null, costeHora: f ? f.costeHora : 0, criticidad: f ? f.criticidad : null }; })
    }));
    const m = st.meta || {};
    return { format: ECO, version: 1, origen: { herramienta: 'kairos', version: String(version || ''), generado: (ahora || new Date()).toISOString().replace(/\.\d{3}Z$/, 'Z') }, tipo: 'bia', proyecto: tx(m.organizacion || m.nombre, 120), datos };
  }
  /** Riesgo de interrupción que exporta CTEM-Nexus (sobre «activos»), saneado. Devuelve null si no lo es. */
  function desdeCtem(o) {
    if (!isO(o)) return null;
    const sobre = o.format === ECO;
    if (sobre && (o.version !== 1 || !isO(o.origen) || o.origen.herramienta !== 'ctem-nexus' || o.tipo !== 'activos' || !Array.isArray(o.datos))) return null;
    const lista = sobre ? o.datos : isO(o.activos) ? Object.values(o.activos) : null;
    if (!lista) return null;
    const activos = {};
    for (const d of lista.slice(0, 2000)) {
      if (!isO(d) || !/^[\w.-]{1,40}$/.test(tx(d.activo, 40))) continue;
      activos[tx(d.activo, 40)] = { activo: tx(d.activo, 40), nombre: tx(d.nombre, 160), criticidad: ent(d.criticidad, 5), abiertos: ent(d.abiertos), criticos: ent(d.criticos), altos: ent(d.altos), kev: ent(d.kev),
        rutasDeAtaque: ent(d.rutasDeAtaque), puntuacionMaxima: Math.max(0, Math.min(100, Number(d.puntuacionMaxima) || 0)), peorHallazgo: tx(d.peorHallazgo, 200),
        riesgoInterrupcion: ['alto', 'medio', 'bajo'].includes(d.riesgoInterrupcion) ? d.riesgoInterrupcion : 'bajo' };
    }
    return { generado: tx(sobre ? o.origen.generado : o.generado, 40), proyecto: tx(o.proyecto, 120), activos };
  }

  return { nivelD, exigeEns, NIVELES_D, sumaDias, ESCENARIOS, seleccionEscenario, escenario, mejoras, conCambios, agenda, aIcs, ultimaRestauracion, aSobreBia, desdeCtem, HORIZONTES, DIMENSIONES, NIVELES, CATEGORIAS, ESTRATEGIAS, TIPOS_ACTIVO, TIPOS_PRUEBA, RESULTADOS, SEV, REGLAS,
    num, isBlank, fmtH, diasEntre, curvaImpacto, mtpdMatriz, criticidad, tiempoActivo, recuperacionActivos, calcular, auditar, estadoEns, instantanea };
});
