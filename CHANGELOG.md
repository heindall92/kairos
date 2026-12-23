# Cambios

## 1.2.0 · diciembre de 2026

**Correcciones que cambian resultados.** Conviene revisar los proyectos ya hechos.
- **El ENS exigía de más.** La app pedía op.cont.1 desde categoría BÁSICA y op.cont.2 y op.cont.3 desde MEDIA. Según el anexo II del RD 311/2022, estas medidas dependen del nivel de **disponibilidad**: op.cont.1 desde MEDIO y op.cont.2, op.cont.3 y op.cont.4 solo en ALTO. Hay un campo nuevo para ese nivel; si se deja vacío, se toma el que corresponde a la categoría. mp.info.6 cita también sus refuerzos R1 y R2.
- **Falsos «a tiempo».** Una función sin dependencias, con un proveedor sin plazo o dentro de un círculo contaba como recuperada a tiempo. Ahora sale «Sin confirmar» y no suma. Regla nueva **DEP-05**: función sin dependencias identificadas. Ya son 30 reglas.
- **Pruebas futuras.** Una prueba con fecha futura contaba como evidencia. Ahora es una prueba planificada y no cuenta hasta que se registra su resultado.
- **Restauraciones.** Registrar una prueba de restauración no actualizaba la copia. Ahora cuenta la más reciente de las dos.
- **Referencias ISO 22301.** Las reglas del análisis de impacto citan § 8.2.2; citaban § 8.2.3, que es la evaluación de riesgos.
- **«Hoy» es la fecha local**, no la UTC.

**Nuevo.**
- **Simulador:** qué cae y cuándo vuelve con un ransomware, la pérdida de la sede, el fallo de un activo o la caída de un proveedor. Prepara un ejercicio de mesa con lo previsto.
- **Mejoras:** el plan mínimo para llegar a tiempo, con el antes y el después, y lo que no se arregla cambiando activos. Se aplica con un botón.
- **Agenda:** restauraciones, ejercicios, revisión y acciones con su fecha límite, calendario, planificación y exportación .ics.
- **Importar comparando:** una copia o un proyecto que ya existe se compara antes de guardar nada. Antes, restaurar una copia sustituía todo sin avisar. Se puede soltar el fichero en cualquier parte.
- **Deshacer** (Ctrl/⌘ + Z) para borrados, restablecer un caso, importar y aplicar mejoras.
- **Datos del proyecto** editables desde el Panel: antes no se podían cambiar tras crearlo.
- **Buscador** sin acentos ni orden de palabras, con proveedores, equipo de crisis, pruebas, incidencias y glosario.
- **Ayudas** en los campos con siglas y cambio de idioma en el móvil.

**Pruebas.** 26 del motor (antes 18), 161 de extremo a extremo (antes 102) y axe con 0 infracciones también en las vistas nuevas. Las de navegador van en paralelo. La CI se fija en `ubuntu-24.04`, la última que admite Playwright 1.56.

## 1.1.2 · octubre de 2026

- **Herramientas GRC del autor:** Ayuda → Acerca de pasa a nueve herramientas. Se suma **Atlas GRC**, que enseña la ISO/IEC 27001 desde cero con lecciones, prácticas, simulacros CertiProf y la ciudad de Albatrel que crece contigo. La frase de resumen empieza por «Atlas te enseña la norma».
- **Pruebas.** La e2e de Acerca de comprueba las nueve tarjetas y los enlaces a la web y al código de Atlas.

## 1.1.1 · octubre de 2026

- **Herramientas GRC del autor:** Ayuda → Acerca de pasa a ocho herramientas. Se suma **MCP-Shield**, que audita las configuraciones MCP de los asistentes de IA (Claude Desktop, Cursor, VS Code): cadena de suministro, secretos, ficheros y *tool poisoning*. Sus hallazgos entran en CTEM-Nexus 1.2.1 con su sobre `yrd-ecosistema` y llegan a Rosetta como evidencia por control.
- **Un cambio justo antes de recargar o cerrar ya no se pierde.** El guardado se aplaza 200 ms para agrupar cambios seguidos y nada lo adelantaba al cerrar la página. La CI lo destapó: «La exposición importada sobrevive a la recarga» fallaba cuando la recarga llegaba antes de los 200 ms. Ahora se escribe en el acto al ocultar o cerrar la página (`pagehide` y `visibilitychange`) y antes de abrir otro proyecto.
- **Pruebas.** La e2e de Acerca de comprueba las ocho tarjetas.

## 1.1.0 · octubre de 2026

**Ecosistema con CTEM-Nexus** (sobre común `yrd-ecosistema`, versión 1).
- **Exportar el BIA:** Exportar → Ecosistema → *BIA para CTEM-Nexus* descarga un sobre `bia` con cada activo, las funciones que lo usan y sus objetivos (RTO, RPO, MTPD, coste por hora y criticidad). CTEM-Nexus lo usa para fijar la criticidad de negocio.
- **Importar la exposición:** el sobre `activos` de CTEM-Nexus trae por activo los hallazgos abiertos, críticos y explotados (KEV), las rutas de ataque, el peor hallazgo y el riesgo de interrupción. Se valida y se sanea; un sobre de otra herramienta se rechaza. «Importar un proyecto» también lo reconoce y no sustituye el proyecto abierto.
- **Recuperación:** los activos expuestos llevan la etiqueta «Exposición alta» o «media» y su ficha enseña el detalle técnico.
- **Regla CTM-01** (NC menor, ISO 22301 § 8.2.3 · ENS op.cont.1 · op.exp.4): activo de una función crítica con riesgo de interrupción alto. Ya son 29 reglas.
- **Herramientas GRC del autor:** el bloque de Acerca de pasa a siete herramientas (se suman CTEM-Nexus, ENS AD Auditor, con su panel en GitHub Pages, y Norvik) y explica que comparten formato de intercambio.
- **Pruebas:** 3 del motor (18) y 13 de extremo a extremo (102). axe sigue con 0 infracciones, ahora también con la exposición importada.

## 1.0.1 · octubre de 2026

- **Herramientas GRC del autor:** Ayuda → Acerca de muestra tarjetas para abrir ARGOS, Rosetta y ENS Compliance Studio o ver su código; KAIROS figura como «Estás aquí».
- **Perfil:** los seis colores del avatar no se veían. El estilo de los círculos usaba `all: unset` y borraba el fondo que pone cada color; ahora se ven en claro y en oscuro.
- **Pruebas:** 6 comprobaciones nuevas de extremo a extremo (89 en total). Verifican que los colores del avatar y del acento se ven y son distintos, que el color del avatar cambia también el acento y que las tarjetas de herramientas enlazan bien.

## 1.0.0 · octubre de 2026

Primera versión, construida a partir de la plantilla formativa de BIA y BCP del módulo de GRC del máster.

**Cálculo.** Lo que la plantilla solo recoge, KAIROS lo calcula:
- **Ruta crítica de recuperación.** Cada activo empieza cuando terminan aquellos de los que depende. Cada función vuelve cuando terminan sus activos, las funciones de las que depende y el plazo de sus proveedores. De ahí salen el RTO alcanzable, quién marca el ritmo y la exposición económica por incidente.
- **MTPD desde la matriz.** Se calcula a partir de la matriz de impacto: 5 horizontes × 4 dimensiones, sin que el impacto pueda bajar con el tiempo. La criticidad sale de la misma matriz.
- **RPO alcanzable.** Solo cuentan los activos que guardan datos de la función; la frecuencia 0 equivale a réplica síncrona.
- **Preauditoría y estado ENS.** 28 reglas de ISO 22301, ISO/IEC 27001 y ENS, y estado de op.cont.1 a op.cont.4 según la categoría.

**Interfaz.**
- Navegación por fases (Analizar · Planificar · Verificar) y Reloj de recuperación.
- Cápsula de pestañas en móvil.
- Tema claro y oscuro, español e inglés.

**Entregables.**
- Plan de continuidad e informe de preauditoría en Markdown.
- Libro Excel de 7 hojas, plan de acción en CSV y proyecto en JSON.

**Seguridad.**
- Un único HTML autocontenido con CSP por hashes y ninguna petición de red.
- Validación por esquema de todo lo que entra y defensa ante prototype pollution, XSS e inyección de fórmulas.

**Calidad.**
- 15 pruebas del motor y 83 comprobaciones de extremo a extremo.
- axe-core sin infracciones en claro y oscuro, a 1440 y 390 px.
