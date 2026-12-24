#!/usr/bin/env bash
#
# Regenerates the Blender-made Prismfall art and puts it into the game.
# Needs Blender 4 on the PATH and Python 3 with Pillow and numpy.
#
#   bash client/art/prismfall3d/regenerate.sh                  # everything (about 3 hours on 4 cores)
#   bash client/art/prismfall3d/regenerate.sh players          # player bodies and fists (under a minute)
#   bash client/art/prismfall3d/regenerate.sh map heart-floor pine-01   # chosen map assets
#   bash client/art/prismfall3d/regenerate.sh ground           # snow tile, Heart crack glow, player shading (seconds)
#   bash client/art/prismfall3d/regenerate.sh guns             # the six holiday guns
#   bash client/art/prismfall3d/regenerate.sh arsenal          # the 74 other guns
#   bash client/art/prismfall3d/regenerate.sh arsenal m870 awc # chosen ones
#   bash client/art/prismfall3d/regenerate.sh vehicles         # the snowmobiles and their parking deck
#   bash client/art/prismfall3d/regenerate.sh vehicles sled-stop   # chosen parts
#   bash client/art/prismfall3d/regenerate.sh snowcat          # the Snowcat: body, turret, wreck, ball, its pad
#   bash client/art/prismfall3d/regenerate.sh drop             # the sleigh, its reindeer and the parachutes
#   bash client/art/prismfall3d/regenerate.sh icewall          # the Ice Wall: its blocks, cracks and core
#   bash client/art/prismfall3d/regenerate.sh dragon           # the Ice Dragon: body, head, eight wing pictures
#   bash client/art/prismfall3d/regenerate.sh camp             # the winter camp behind the Loadout screen
#   bash client/art/prismfall3d/regenerate.sh people           # the players: every skin, helmet, vest and backpack as a model
#   bash client/art/prismfall3d/regenerate.sh people outfitElf # only try some of them out (writes to the render folder)
#   bash client/art/prismfall3d/regenerate.sh auras            # the pictures of the auras in the menus
#   bash client/art/prismfall3d/regenerate.sh lobby            # the clearing at night on the start screen
#   bash client/art/prismfall3d/regenerate.sh cards            # the pictures of the maps on the start screen
#   bash client/art/prismfall3d/regenerate.sh keyart           # the big pictures of the game's own ads
#   bash client/art/prismfall3d/regenerate.sh blast            # the explosions' fireball and the burning meteors
#   bash client/art/prismfall3d/regenerate.sh husky            # the husky: 16 pictures from 16 sides
#   bash client/art/prismfall3d/regenerate.sh frostmaw         # the Frostmaw, its breath, and everything it freezes
#
# The camp is one big picture at dusk and needs the OpenImageDenoise denoiser, which Ubuntu's own
# Blender lacks: point PRISMFALL_BPY at a Python that has the official "bpy" module (pip install bpy).
# So do the clearing and the map pictures of the start screen, the flames of the blasts and the clouds
# of the Frostmaw's breath. The portraits of the skins and the auras are painted by the game's own code
# in a browser and need Playwright.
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

arsenal() {
    blend "$HERE/arsenal.py" -- "$OUT/arsenal" "$@"
    python3 "$HERE/finish_guns.py" "$OUT/arsenal" --wider=1.25
}

melee() {
    blend "$HERE/melee.py" -- "$OUT/melee" "$@"
    python3 "$HERE/finish_gear.py" "$OUT/melee"
}

gear() {
    blend "$HERE/gear.py" -- "$OUT/gear" "$@"
    python3 "$HERE/finish_gear.py" "$OUT/gear"
}

vehicles() {
    blend "$HERE/vehicles.py" -- "$OUT/vehicles" "$@"
    python3 "$HERE/finish_vehicles.py" "$OUT/vehicles"
}

snowcat() {
    blend "$HERE/snowcat.py" -- "$OUT/snowcat" "$@"
    python3 "$HERE/finish_snowcat.py" "$OUT/snowcat"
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

blast() {
    "${PRISMFALL_BPY:-python3}" "$HERE/blast.py" "$OUT/blast"
    python3 "$HERE/finish_blast.py" "$OUT/blast"
}

husky() {
    blend "$HERE/husky.py" -- "$OUT/husky" "$@"
    python3 "$HERE/finish_husky.py" "$OUT/husky"
}

frostmaw() {
    blend "$HERE/frostmaw.py" -- "$OUT/frostmaw"
    python3 "$HERE/finish_frostmaw.py" "$OUT/frostmaw"
    "${PRISMFALL_BPY:-python3}" "$HERE/breath.py" "$OUT/breath"
    blend "$HERE/frozen.py" -- "$OUT/frozen"
    python3 "$HERE/finish_breath.py" "$OUT/breath" "$OUT/frozen"
    python3 "$HERE/ferns.py"
}

camp() {
    blend "$HERE/camp.py" -- "$OUT/camp"
    "${PRISMFALL_BPY:-python3}" "$HERE/render_camp.py" "$OUT/camp" 100
    python3 "$HERE/finish_camp.py" "$OUT/camp"
}

# (the models, the patterns on their clothes, and their portraits for the menus)
people() {
    if [ $# -gt 0 ]; then
        bash "$HERE/people.sh" "$OUT/people.bin" "$@"
        return
    fi
    python3 "$HERE/people_patterns.py"
    bash "$HERE/people.sh" "$HERE/../../public/img/prismfall/people.bin"
    node "$HERE/people_icons.mjs" "$HERE/../../public/img/loot"
    (cd "$HERE/../../../server" && VITEST=true npx tsx ../client/art/prismfall3d/disguise_icons.ts "$HERE/../../public/img/loot")
}

lobby() {
    "${PRISMFALL_BPY:-python3}" "$HERE/lobby.py" "$OUT/lobby"
    python3 "$HERE/finish_lobby.py" "$OUT/lobby"
}

cards() {
    "${PRISMFALL_BPY:-python3}" "$HERE/map_cards.py" "$OUT/cards" "$@"
    python3 "$HERE/finish_map_cards.py" "$OUT/cards"
}

# (the big pictures of the game's own ads)
keyart() {
    [ $# -gt 0 ] || set -- dragon snowcat husky market
    local name
    for name in "$@"; do "${PRISMFALL_BPY:-python3}" "$HERE/keyart.py" "$OUT/keyart" "$name"; done
    python3 "$HERE/finish_keyart.py" "$OUT/keyart" "$@"
}

case "$WHAT" in
    players) players "$@" ;;
    people) people "$@" ;;
    auras) bash "$HERE/auras.sh" ;;
    lobby) lobby ;;
    cards) cards "$@" ;;
    keyart) keyart "$@" ;;
    map) map "$@" ;;
    ground) ground ;;
    guns) guns ;;
    arsenal) arsenal "$@" ;;
    melee) melee "$@" ;;
    gear) gear "$@" ;;
    vehicles) vehicles "$@" ;;
    snowcat) snowcat "$@" ;;
    drop) drop "$@" ;;
    icewall) icewall ;;
    dragon) dragon "$@" ;;
    camp) camp ;;
    blast) blast ;;
    husky) husky "$@" ;;
    frostmaw) frostmaw ;;
    all)
        ground
        players
        map
        guns
        melee
        gear
        arsenal
        vehicles
        snowcat
        drop
        icewall_core
        dragon
        camp
        blast
        husky
        frostmaw
        people
        bash "$HERE/auras.sh"
        lobby
        cards
        ;;
    *)
        echo "usage: regenerate.sh [all|players|people [names...]|auras|lobby|cards [maps...]|map [names...]|ground|guns|arsenal [names...]|melee [names...]|gear [names...]|vehicles [names...]|snowcat [names...]|drop [names...]|icewall|dragon [names...]|camp|blast|husky [poses...]|frostmaw]" >&2
        exit 1
        ;;
esac
echo "done: rebuild the game (pnpm play) to see the new art"
