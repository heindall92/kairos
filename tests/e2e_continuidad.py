"""Prueba end-to-end de lo que llegó con la 1.2.0: simulador, mejoras, agenda y .ics, importación con comparación,
deshacer, nivel de disponibilidad, funciones sin confirmar, buscador sin acentos, ayudas, inglés y móvil.

Uso:  python3 tests/e2e_continuidad.py
"""
import json
import pathlib
import re
import sys
import tempfile

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent.parent
APP = (ROOT / "dist" / "index.html").as_uri() + "?test"
OUT = pathlib.Path(tempfile.mkdtemp(prefix="kairos-"))
K = "window.__KAIROS__"
HOY = "2026-10-02T10:00:00"
checks = []


def ok(cond, msg):
    checks.append((bool(cond), msg))
    print(("  ✔ " if cond else "  ✘ ") + msg)


# Texto visible y atributos que se leen, sin lo marcado como dato del usuario
TEXTOS = """() => { const o = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const e = w.currentNode.parentElement; if (!e.closest('script,style,textarea,.no-tr,[hidden]')) o.push(w.currentNode.nodeValue.trim()); }
  document.querySelectorAll('[aria-label],[title],[placeholder],[data-l]').forEach((e) => { if (!e.closest('.no-tr')) for (const a of ['aria-label', 'title', 'placeholder', 'data-l']) if (e.getAttribute(a)) o.push(e.getAttribute(a)); });
  return o; }"""
ESPANOL = re.compile(r"[¿¡«»ñáéíóú]|\b(de|la|el|los|las|que|con|sin|para|una|hace|días|cada|se|del)\b", re.I)

with sync_playwright() as p:
    b = p.chromium.launch()
    errors = []

    def nueva(**kw):
        ctx = b.new_context(accept_downloads=True, reduced_motion="reduce", timezone_id="Europe/Madrid", **kw)
        ctx.add_init_script("window.__csp = []; document.addEventListener('securitypolicyviolation', e => window.__csp.push(e.violatedDirective))")
        pg = ctx.new_page(); pg.route("**/*", lambda r: r.abort() if r.request.url.startswith("http") else r.continue_())
        pg.clock.set_fixed_time(HOY)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        pg.goto(APP); pg.wait_for_selector("#view h1")
        return pg

    page = nueva(viewport={"width": 1440, "height": 900})
    J = page.evaluate
    go = lambda v: J(f"{K}.go('{v}')")
    toast = lambda: page.locator("#toast").inner_text()
    deshacer = lambda: page.click('#toast [data-act="deshacer"]')

    def importar(nombre, datos):
        f = OUT / nombre; f.write_text(json.dumps(datos) if not isinstance(datos, str) else datos, encoding="utf-8")
        go("inicio")
        with page.expect_file_chooser() as fc:
            page.click('#view [data-act="import-json"]')
        fc.value.set_files(str(f)); page.wait_for_timeout(200)

    print("Simulador")
    J(f"{K}.openCase('techserv')"); original = J(f"JSON.stringify({K}.state)")
    page.click('#top [data-phase="planificar"]'); page.click('#top [data-view="simulador"]')
    ok(page.locator(".sim-card").count() == 5, "Cinco tipos de incidente")
    ok("3 funciones no tienen vuelta demostrable" in page.locator(".stage h2").inner_text(), "Ransomware en TechServ: tres funciones sin vuelta demostrable")
    ok("su copia no es inmutable" in page.locator(".sim-list").inner_text(), "Cada función explica por qué no vuelve")
    page.click('.chip[data-v="A-04"]')
    ok(page.locator('.chip[data-v="A-04"]').get_attribute("aria-pressed") == "false", "Quitar un activo del incidente recalcula")
    ok(J("document.activeElement.dataset.v") == "A-04", "El foco se queda en la ficha pulsada")
    page.click('[data-act="sim-reset"]')
    ok(page.locator('.chip[data-v="A-04"]').get_attribute("aria-pressed") == "true", "«Selección por defecto» la recupera")
    page.click('.sim-card[data-v="proveedor"]'); page.wait_for_timeout(30)
    ok(page.locator('.chip[data-k="act"]').count() == 0 and page.locator('.chip[data-k="prov"].on').count() >= 1, "La caída de un proveedor solo pide proveedores")
    ok(J(f"JSON.stringify({K}.state)") == original, "Simular no modifica el proyecto")
    page.click('.sim-card[data-v="ransomware"]'); page.click('[data-act="sim-prueba"]')
    t = J(f"{K}.state.pruebas[0]")
    ok(t["resultado"] == "Planificada" and t["fecha"] == "2026-10-16" and "F-01" in t["gaps"], "El ejercicio de mesa queda planificado a 14 días con lo previsto")
    ok(not any(x["id"] == t["id"] for x in J(f"{K}.calc.pruebas")), "Un ejercicio planificado no cuenta como prueba hecha")
    deshacer(); ok(J(f"{K}.state.pruebas.length") == 3, "Deshacer lo retira")

    print("Mejoras")
    go("simulador"); page.click('[data-tab="mejoras"]')
    ok("4/6" in page.locator(".ba").first.inner_text() and "15.200" in page.locator(".ba").nth(1).inner_text(), "Plan mínimo de TechServ: de 3 a 4 funciones a tiempo y 15.200 € de exposición")
    ok(page.locator("tr.cambia").count() == 1, "Basta con cambiar un activo")
    page.select_option('[data-simc="A-07"]', ""); ok("3/6" in page.locator(".ba .num").nth(1).inner_text() and page.locator('[data-act="sim-aplicar"]').is_disabled(), "Sin cambios no hay nada que aplicar")
    page.click('[data-act="sim-minimo"]'); page.click('[data-act="sim-aplicar"]')
    ok(J(f"{K}.state.activos.find(a => a.id === 'A-07').estrategia") == "hot" and J(f"{K}.calc.kpi.cumplenRto") == 4, "Aplicar cambia el plan y el panel lo refleja")
    page.locator("h1").click(); page.keyboard.press("Control+z")
    ok(J(f"{K}.state.activos.find(a => a.id === 'A-07').estrategia") == "cold", "Ctrl+Z lo deshace")

    print("Agenda")
    page.click('#top [data-phase="verificar"]'); page.click('#top [data-view="agenda"]')
    venc = page.locator(".tarea.vencida").count()
    ok(venc > 0 and page.locator('#top [data-view="agenda"] .count').inner_text() == str(venc), f"El aviso de la pestaña cuenta lo vencido ({venc})")
    key = 'input[data-ag="rest:A-04"]'
    page.fill(key, "2026-10-20"); page.locator(key).dispatch_event("change")
    ok(J(f"{K}.state.agenda['rest:A-04'].fecha") == "2026-10-20" and page.locator('.dia.ev[data-v="2026-10-20"]').count() == 1, "Planificar una fecha la pone en el calendario")
    page.click('.dia[data-v="2026-10-20"]'); ok(page.locator(".tarea").count() == 1, "Pulsar un día filtra la lista"); page.click('.dia[data-v="2026-10-20"]')
    page.click('[data-act="ag-mes"][data-v="1"]'); ok("Noviembre" in page.locator(".cal h2").inner_text(), "Navegar al mes siguiente")
    with page.expect_download() as d:
        page.click('[data-act="ag-ics"]')
    ics = pathlib.Path(d.value.path()).read_bytes().decode("utf-8")
    ok(d.value.suggested_filename.endswith("_agenda_2026-10-02.ics") and ics.count("BEGIN:VEVENT") == len(J(f"{K}.agenda()")) and "DTSTART;VALUE=DATE:20261020" in ics, "El .ics lleva una cita por tarea")
    ok(min(re.findall(r"DTSTART;VALUE=DATE:(\d+)", ics)) == "20261002", "Lo vencido se cita hoy, no en el pasado")
    page.click('[data-act="ag-hacer"][data-id="rest:A-04"]')
    ok(J(f"{K}.calc.activos.find(a => a.id === 'A-04').restauracion.fecha") == "2026-10-02", "Registrar la restauración actualiza la copia")
    ok("rest:A-04" not in [x["key"] for x in J(f"{K}.agenda()") if x["vencida"]], "Y deja de estar vencida")

    print("Deshacer")
    go("funciones"); page.click('[data-act="f-toggle"][data-id="F-02"]'); page.click('[data-act="del-funcion"]'); page.wait_for_timeout(50)
    ok(J(f"{K}.state.funciones.length") == 5 and "Deshacer" in toast(), "Eliminar una función ofrece deshacer")
    deshacer(); ok(J(f"{K}.state.funciones.length") == 6, "Deshacer la devuelve")
    page.click('[data-act="reset-case"]')
    ok(J(f"JSON.stringify({K}.state.pruebas)") == json.dumps(json.loads(original)["pruebas"], ensure_ascii=False, separators=(",", ":")), "Restablecer el caso")
    deshacer(); ok(len(J(f"{K}.state.pruebas")) == 4, "También se puede deshacer")
    go("panel"); page.click(".datos summary"); page.fill('[data-set="meta.nombre"]', "Otro nombre"); page.locator('[data-set="meta.nombre"]').blur()
    page.locator("h1").click(); page.keyboard.press("Control+z")
    ok(J(f"{K}.state.meta.nombre") == "Otro nombre" and len(J(f"{K}.state.pruebas")) == 4, "Tras editar, lo anterior ya no se deshace: no se pierde un cambio posterior")

    print("Datos del proyecto y nivel de disponibilidad")
    aplica = lambda: [e["aplica"] for e in J(f"{K}.calc.ens")]
    page.select_option("#mt-disp", "MEDIO")
    ok(aplica() == [True, False, False, False], "Categoría ALTA con disponibilidad MEDIA: solo se exige op.cont.1")
    page.select_option("#mt-cat", "BÁSICA"); ok(aplica() == [False] * 4 and page.locator("#mt-disp option").count() == 1, "Con categoría BÁSICA no cabe otra disponibilidad que la baja")
    page.select_option("#mt-cat", "ALTA"); page.select_option("#mt-disp", ""); ok(aplica() == [True] * 4, "Disponibilidad ALTA: se exigen las cuatro")

    print("Funciones sin confirmar")
    J(f"{K}.openCase('ayuntamiento')"); go("funciones"); n = J(f"{K}.calc.kpi.cumplenRto")
    page.locator('#view [data-act="add-funcion"]').first.click()
    J(f"(() => {{ const f = {K}.state.funciones.at(-1); f.rto = 8; {K}.commit(); }})()"); go("panel")
    ok(J(f"{K}.calc.kpi.sinCalcular") == 1 and J(f"{K}.calc.kpi.cumplenRto") == n and "sin confirmar" in page.locator(".stage").inner_text(), "Una función sin dependencias no cuenta como «a tiempo»")

    print("Importar con comparación")
    copia = {"app": "kairos", "version": "1.2.0", "fecha": "2026-09-01T00:00:00Z",
             "ws": {"profile": {"nombre": "Otra persona"}, "settings": {"idioma": "en"}, "projects": [
                 {"id": "p-ajeno", "kind": "own", "nombre": "De la copia", "updated": "2026-09-01T00:00:00Z"},
                 {"id": "demo-techserv", "kind": "demo", "caseId": "techserv", "nombre": "TechServ", "updated": "2026-09-01T00:00:00Z"}]},
             "proyectos": [{"id": "p-ajeno", "state": json.loads(original)}, {"id": "demo-techserv", "state": json.loads(original)}]}
    importar("copia.json", copia)
    ok(page.locator(".imp-item").count() == 2 and "Nuevo" in page.locator(".imp-item").first.inner_text() and "Distinto" in page.locator(".imp-item").nth(1).inner_text(), "La copia se compara proyecto a proyecto antes de guardar")
    ok(page.locator('.imp-item:nth-child(2) [data-v="mantener"]').get_attribute("aria-pressed") == "true", "Lo más reciente es lo de aquí: por defecto se conserva")
    ok("se conserva" in page.locator("#view").inner_text(), "Avisa de los proyectos que no están en la copia")
    antes = len(J(f"{K}.ws.projects")); page.click('[data-act="imp-si"]')
    ok(len(J(f"{K}.ws.projects")) == antes + 1 and J(f"{K}.ws.settings.idioma") == "es", "Solo entra lo elegido; perfil y ajustes no se tocan")
    deshacer(); ok(len(J(f"{K}.ws.projects")) == antes and J("localStorage.getItem('kairos/v1/p/p-ajeno')") is None and J("Object.keys(localStorage).filter(k => k.includes('p-ajeno')).length") == 0, "Deshacer retira lo importado, también del almacenamiento")
    mio = json.loads(original); mio["meta"]["nombre"] = "Sede"; mio.pop("caseId", None)
    importar("uno.json", mio); ok(J(f"{K}.state.meta.nombre") == "Sede", "Un proyecto nuevo entra directamente")
    mio["meta"]["nombre"] = "SEDE"; mio["funciones"] = mio["funciones"][:3]; importar("dos.json", mio)
    ok(page.locator(".imp-item .seg button").count() == 3 and "−3" in page.locator(".dif").inner_text(), "Si ya existe con ese nombre, enseña qué cambia y pregunta")
    page.click('[data-act="imp-op"][data-v="copia"]'); page.click('[data-act="imp-si"]')
    ok(J(f"{K}.state.meta.nombre") == "SEDE (importado)" and J(f"{K}.state.funciones.length") == 3, "«Guardar los dos» crea una copia")
    go("inicio"); J("""(t) => { const dt = new DataTransfer(); dt.items.add(new File([t], 'x.json', { type: 'application/json' }));
      for (const e of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(e, { bubbles: true, cancelable: true, dataTransfer: dt })); }""", json.dumps(mio | {"meta": mio["meta"] | {"nombre": "Soltado"}}))
    page.wait_for_timeout(200); ok(J(f"{K}.state.meta.nombre") == "Soltado" and not J("document.documentElement.hasAttribute('data-arrastra')"), "Soltar un fichero en cualquier parte lo importa")
    importar("roto.json", "{no es json"); ok(page.locator("#toast.err").count() == 1, "Un fichero roto avisa y no cambia nada")

    print("Buscador y ayudas")
    J(f"{K}.openCase('techserv')")

    def busca(q):
        page.keyboard.press("Control+k"); page.fill(".pal-in input", q); page.wait_for_timeout(30)
        r = page.locator(".pal-list").inner_text(); page.keyboard.press("Escape"); return r
    ok("Nóminas" in busca("nominas"), "Encuentra «Nóminas» sin escribir la tilde")
    ok("Operador de fibra" in busca("fibra operador"), "Encuentra proveedores con las palabras en otro orden")
    ok("BCK-01" in busca("rpo no alcanzable"), "Encuentra incidencias")
    ok("Simular: Ransomware" in busca("ransom"), "Lanza una simulación desde el buscador")
    page.keyboard.press("Control+k"); page.fill(".pal-in input", "ransom"); page.keyboard.press("Enter")
    ok(page.locator("#view h1").inner_text() == "Simulador", "Enter abre el simulador")
    page.keyboard.press("g"); page.keyboard.press("g"); ok(page.locator("#view h1").inner_text() == "Agenda", "Atajo G G abre la agenda")
    go("funciones"); page.click('[data-act="f-toggle"][data-id="F-01"]'); page.locator('.fld[data-tip^="RTO"]').first.scroll_into_view_if_needed(); page.wait_for_timeout(120); page.mouse.move(2, 2); page.locator('.fld[data-tip^="RTO"]').first.hover()
    ok("Debe ser menor que el MTPD" in page.locator(".tip:not([hidden])").inner_text(), "El campo RTO explica qué es")

    print("Inglés")
    page.click('[data-act="set"][data-k="idioma"][data-v="en"]')
    raros = set(); datos = J(f"JSON.stringify({K}.state)")
    propios = sorted({x for x in re.findall(r'"((?:[^"\\]|\\.)*)"', datos) if len(x) > 3}, key=len, reverse=True)

    def mira():
        for t in J(TEXTOS):
            for x in propios:
                t = t.replace(x, "")
            t = re.sub(r"[A-Z]-\d+ · .*?…", "", t)
            if ESPANOL.search(t) and t not in ("Español", "Yoandy Ramírez Delgado"):
                raros.add(t)
    for c in ["techserv", "ayuntamiento", "hospital"]:
        J(f"{K}.openCase('{c}')"); datos = J(f"JSON.stringify({K}.state)")
        propios = sorted({x for x in re.findall(r'"((?:[^"\\]|\\.)*)"', datos) if len(x) > 3}, key=len, reverse=True)
        page.wait_for_timeout(20); J("document.querySelector('#toast').hidden = true; document.querySelector('#toast').textContent = ''")
        for v in ["panel", "simulador", "agenda", "pruebas", "crisis"]:
            go(v); mira()
            if v == "simulador":
                for i in range(5):
                    page.locator(".sim-card").nth(i).click(); mira()
                page.click('[data-tab="mejoras"]'); mira()
    go("importar"); mira()
    ok(not raros, f"Las vistas nuevas no dejan español sin traducir ({sorted(raros)[:4]})")

    print("Móvil (390 px)")
    mp = nueva(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
    mp.evaluate(f"{K}.openCase('techserv')")
    for v in ["simulador", "agenda", "importar"]:
        mp.evaluate(f"{K}.go('{v}')"); mp.wait_for_timeout(30)
        over = mp.evaluate("document.documentElement.scrollWidth - window.innerWidth"); ok(over <= 0, f"{v}: sin desplazamiento horizontal ({over})")
        if v == "simulador":
            ok(mp.evaluate("(() => { const r = document.querySelector('.subnav [aria-current]').getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; })()"), "La pestaña activa queda a la vista")
            mp.locator('[data-tab="mejoras"]').tap(); ok(mp.evaluate("document.querySelector('[data-simc]').getBoundingClientRect().right <= innerWidth"), "En móvil las propuestas se ven sin desplazar la tabla")
    mp.locator('.avatar-btn').tap(); mp.locator('.menu .solo-movil').tap()
    ok(mp.evaluate(f"{K}.ws.settings.idioma") == "en", "En móvil se puede cambiar el idioma")

    ok(J("window.__csp.length") == 0 and mp.evaluate("window.__csp.length") == 0, "Sin infracciones de la CSP")
    ok(not errors, f"Sin errores de JavaScript ({errors[:3]})")
    b.close()

failed = [m for c, m in checks if not c]
print(f"\n{len(checks) - len(failed)}/{len(checks)} comprobaciones superadas")
sys.exit(1 if failed else 0)
