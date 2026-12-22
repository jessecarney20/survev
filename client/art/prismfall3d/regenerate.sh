#!/usr/bin/env bash
#
# Regenerates the Blender-made Prismfall art and puts it into the game.
# Needs Blender 4 on the PATH and Python 3 with Pillow and numpy.
#
#   bash client/art/prismfall3d/regenerate.sh                  # everything (about 2 hours on 4 cores)
#   bash client/art/prismfall3d/regenerate.sh players          # player bodies and fists (under a minute)
#   bash client/art/prismfall3d/regenerate.sh map heart-floor pine-01   # chosen map assets
#   bash client/art/prismfall3d/regenerate.sh ground           # snow tile, Heart crack glow, player shading (seconds)
#   bash client/art/prismfall3d/regenerate.sh guns             # the six new guns
#   bash client/art/prismfall3d/regenerate.sh vehicles         # the snowmobiles and their parking deck
#   bash client/art/prismfall3d/regenerate.sh vehicles sled-stop   # chosen parts
#   bash client/art/prismfall3d/regenerate.sh drop             # the sleigh, its reindeer and the parachutes
#   bash client/art/prismfall3d/regenerate.sh icewall          # the Ice Wall: its blocks, cracks and core
#   bash client/art/prismfall3d/regenerate.sh dragon           # the Ice Dragon: body, head, eight wing pictures
#
# Renders go to $PRISMFALL_RENDER_DIR (default /tmp/prismfall3d-renders); the
# finished sprites go straight into client/public/img and the band heights into
# shared/defs/mapObjects/obstacles/prismfall3dBands.ts. Each Blender scene is
# also saved, editable, to client/art/prismfall3d/blend/<asset>.blend.
#
# Asset names are the keys of the registries in render_all.py (pine-01,
# heart-floor, village-floor, bridge-deck, workshop-roof, ...).
# Add --check after the names to build the scenes without rendering.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="${PRISMFALL_RENDER_DIR:-/tmp/prismfall3d-renders}"
WHAT="${1:-all}"
[ $# -gt 0 ] && shift

blend() { blender -b --factory-startup -P "$@"; }

players() {
    blend "$HERE/players.py" -- "$OUT/players" "$@"
    python3 "$HERE/finish_players.py" "$OUT/players"
}

map() {
    # the lit floors (interiors.py) need the buildings' walls and the stock floors as textures
    (cd "$HERE/../../.." && npx tsx client/art/prismfall3d/export_interiors.ts)
    node "$HERE/floor_textures.cjs" "$OUT/floortex"
    export PRISMFALL_FLOOR_TEX="$OUT/floortex"
    blend "$HERE/render_all.py" -- "$OUT/map" "$@"
    python3 "$HERE/finish.py" "$OUT/map"
}

ground() {
    python3 "$HERE/snow_tile.py"
    python3 "$HERE/heart.py"
    python3 "$HERE/player_shading.py"
}

guns() {
    blend "$HERE/guns.py" -- "$OUT/guns"
    python3 "$HERE/finish_guns.py" "$OUT/guns"
}

vehicles() {
    blend "$HERE/vehicles.py" -- "$OUT/vehicles" "$@"
    python3 "$HERE/finish_vehicles.py" "$OUT/vehicles"
}

drop() {
    blend "$HERE/drop.py" -- "$OUT/drop" "$@"
    python3 "$HERE/finish_drop.py" "$OUT/drop"
}

icewall() {
    blend "$HERE/render_all.py" -- "$OUT/icewall" ice-wall-1 ice-wall-2 ice-wall-3
    python3 "$HERE/finish.py" "$OUT/icewall"
    icewall_core
}

icewall_core() {
    blend "$HERE/icewall.py" -- "$OUT/icewall-core"
    python3 "$HERE/finish_icewall.py" "$OUT/icewall-core"
}

dragon() {
    blend "$HERE/dragon.py" -- "$OUT/dragon" "$@"
    python3 "$HERE/finish_dragon.py" "$OUT/dragon"
}

case "$WHAT" in
    players) players "$@" ;;
    map) map "$@" ;;
    ground) ground ;;
    guns) guns ;;
    vehicles) vehicles "$@" ;;
    drop) drop "$@" ;;
    icewall) icewall ;;
    dragon) dragon "$@" ;;
    all)
        ground
        players
        map
        guns
        vehicles
        drop
        icewall_core
        dragon
        ;;
    *)
        echo "usage: regenerate.sh [all|players|map [names...]|ground|guns|vehicles [names...]|drop [names...]|icewall|dragon [names...]]" >&2
        exit 1
        ;;
esac
echo "done: rebuild the game (pnpm play) to see the new art"
