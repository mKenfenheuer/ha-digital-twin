#!/usr/bin/env bash
# Rebuild frontend/vendor/three.js: a tree-shaken ES module with the parts of
# three.js that render3d.js uses, plus OrbitControls. Run after using new
# THREE.* names in render3d.js.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
FRONTEND="$ROOT/custom_components/digital_twin/frontend"
VERSION="${THREE_VERSION:-0.187.0}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

NAMES=$(grep -o 'THREE\.[A-Za-z0-9_]*' "$FRONTEND/render3d.js" | sed 's/THREE\.//' | sort -u | grep -v '^OrbitControls$' | paste -sd, -)
cd "$WORK"
npm init -y >/dev/null
npm install --silent "three@$VERSION" esbuild@0.24.0
cat > entry.js <<JS
export { $NAMES } from "three";
export { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
JS
npx esbuild entry.js --bundle --format=esm --minify --legal-comments=none --outfile=out.js
{
  echo "/* three.js r${VERSION#0.} + OrbitControls — MIT License, Copyright © 2010-2026 three.js authors. https://github.com/mrdoob/three.js/blob/dev/LICENSE */"
  cat out.js
} > "$FRONTEND/vendor/three.js"
cp node_modules/three/LICENSE "$FRONTEND/vendor/THREE-LICENSE.txt"
echo "Wrote $FRONTEND/vendor/three.js"
