#!/usr/bin/env bash
# The pictures of the auras in the menus (client/public/img/auras), painted by the game's own code.
set -euo pipefail
cd "$(dirname "$0")/../../.."
work=$(mktemp -d)
(cd server && VITEST=true STRIP=128 TURN=76 npx tsx ../client/art/prismfall3d/skin_icons.ts "$work" outfitBase)
# (the names from the definitions)
looks=$(grep -oE '^    aura_\w+' shared/defs/gameObjects/auraDefs.ts | tr -d ' ' \
    | sed 's/.*/{"type":"&","level":3,"dusk":0.6}/' | paste -sd,)
node client/art/prismfall3d/aura_look.mjs "$work/strip.png" "$work/all.png" "[$looks]" \
    '{"px":56,"columns":7,"units":6.5,"bare":true,"glass":true,"figurePx":128,"icon":192,"icons":"client/public/img/auras"}'
