#!/usr/bin/env bash
# Ejecuta todas las pruebas: construcción, motor (Node), app en navegador (Playwright) y accesibilidad (axe-core).
# Las de navegador van en paralelo, cada una en su proceso; la salida se muestra entera y en orden.
set -euo pipefail
cd "$(dirname "$0")"
echo "== Construcción de la app"; node app/build.js
echo "== Motor · node --test"; node --test tests/engine.test.js
D=$(mktemp -d); trap 'rm -rf "$D"' EXIT
nombres=("App en navegador · Playwright" "Simulador, agenda, importación y deshacer · Playwright" "Accesibilidad · claro 1440" "Accesibilidad · claro 390" "Accesibilidad · oscuro 1440" "Accesibilidad · oscuro 390")
ordenes=("tests/e2e_app.py" "tests/e2e_continuidad.py" "tests/a11y_app.py light 1440" "tests/a11y_app.py light 390" "tests/a11y_app.py dark 1440" "tests/a11y_app.py dark 390")
pids=()
for i in "${!ordenes[@]}"; do
  # shellcheck disable=SC2086 # cada orden lleva sus argumentos separados por espacios
  python3 ${ordenes[$i]} >"$D/$i" 2>&1 & pids+=($!)
done
fallo=0
for i in "${!ordenes[@]}"; do
  estado=0; wait "${pids[$i]}" || estado=$?
  echo "== ${nombres[$i]}"; cat "$D/$i"
  [ "$estado" -eq 0 ] || { fallo=1; echo "== FALLA: ${ordenes[$i]}"; }
done
[ "$fallo" -eq 0 ] || exit 1
echo "== Todo en verde"
