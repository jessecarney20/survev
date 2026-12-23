#!/usr/bin/env bash
# The pictures of the auras in the menus (client/public/img/auras), painted by the game's own code.
set -euo pipefail
cd "$(dirname "$0")/../../.."
work=$(mktemp -d)
node client/art/prismfall3d/people_look.mjs client/public/img/prismfall/people.bin "$work/figure.png" \
    '[{"wears":[{"figure":"outfitBase"}],"heading":284,"stance":{"tip":0.62,"handL":[0.5,0.95,1.2],"handR":[0.5,-0.95,1.2]}}]' \
    '{"bare":true,"px":128,"units":5.2,"columns":1}'
# (the names from the definitions)
looks=$(grep -oE '^    aura_\w+' shared/defs/gameObjects/auraDefs.ts | tr -d ' ' \
    | sed 's/.*/{"type":"&","level":3,"dusk":0.6}/' | paste -sd,)
node client/art/prismfall3d/aura_look.mjs "$work/figure.png" "$work/all.png" "[$looks]" \
    '{"px":56,"columns":7,"units":6.6,"up":0.86,"bare":true,"glass":true,"figurePx":128,"figureUnits":5.2,"flat":0.552,"high":0.947,"icon":192,"icons":"client/public/img/auras"}'
