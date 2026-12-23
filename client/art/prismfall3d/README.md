# Prismfall 3D art (Blender)

Every model is built by Python scripts that run inside Blender, so the art can
be edited as text and rendered again. Each scene is also saved as an editable
`.blend` in [`blend/`](blend/) with clearly named objects (`Warden_Strap`,
`Geode_Wall_1`, `Pine01_Tier3_Branch07`...), materials (`M_Brass_Brushed`,
`M_Snow_Soft`...), the game camera (`CAM_Game_TopDown`, with its pixels per
unit and band cuts stored as custom properties), the key light
(`L_Key_TopLeft`) and a `README_export` text block that says how it is exported.

## Regenerate everything with one command

```sh
bash client/art/prismfall3d/regenerate.sh                 # everything (about 3 hours on 4 cores)
bash client/art/prismfall3d/regenerate.sh players         # player bodies and fists (under a minute)
bash client/art/prismfall3d/regenerate.sh map heart-floor pine-01   # chosen map assets
bash client/art/prismfall3d/regenerate.sh ground          # snow ground, Heart crack glow, player shading
bash client/art/prismfall3d/regenerate.sh arsenal m870 awc   # chosen guns
bash client/art/prismfall3d/regenerate.sh melee katana    # chosen melee weapons
bash client/art/prismfall3d/regenerate.sh gear icon:frag  # chosen ammo, medicine, armour, grenades …
bash client/art/prismfall3d/regenerate.sh people|auras|lobby|cards   # the players, and the start screen's pictures
bash client/art/prismfall3d/regenerate.sh vehicles|snowcat|drop|icewall|dragon|camp|blast|husky|frostmaw   # everything made since
```

You need Blender 4 (on Ubuntu: `sudo apt install blender`) and Python 3 with
Pillow and numpy. Renders go to `$PRISMFALL_RENDER_DIR` (default
`/tmp/prismfall3d-renders`); the finished sprites go straight into
`client/public/img`. Add `--check` after asset names to build the scenes in
seconds without rendering, and `PREVIEW_PERCENT=25` in front of a `map` command
for a quick small preview (do not finish previews into the game). The `camp` is
a night picture and needs Blender's denoiser, which Ubuntu's own build lacks:
`pip install bpy` into any Python and name it in `$PRISMFALL_BPY`.

## Files

| File | What it holds |
| --- | --- |
| `style.py` | The shared look: palette, materials, the key light, the gameplay camera, edge bevels, saving `.blend` files |
| `players.py`, `finish_players.py` | Player bodies (round shells) and fists, the default (tinted by each outfit) and the four Prismfall skins, including the Prism Warden |
| `review_players.py`, `review_props.py` | Review sheets: players turned through 8 directions and props, at gameplay size on snow, grass and dark water |
| `pines.py` | The tree kit: shared branch and snow-cap meshes, three snowy pines, fairy-light pines for the open map, the decorated pine for destinations, the giant gift tree, and the snowy juniper shrub players hide in |
| `heart.py` | The Heart Geode floor and walls, and the fissures (tapered dark grooves with light inside, brightest by the core) shared with the animated glow overlays |
| `stock3d.py` | Survev's stock props in the Prismfall style, matching their collision: peppermint barrel, steel fuel drum, wood crate, steel-bracketed crate, olive ammo crate, the blue gift crate, the grain silo, the hedgehog, stumps and rubble, Santa's sleigh (and its empty wreck), the camps' campfire and the pirate chest |
| `roofs.py` | 3D roofs for the stock red houses and barns (hip roofs with shingles, a lit skylight, chimney and Christmas lights; a red corrugated barn with cupolas and a weathervane; the outhouse, shack, hut and containers; the police station's slate hip roofs and flat roofs with HVAC units and a radio mast; the bank's roofs with brass trim and a lit skylight; the greenhouse's frosted glass on white iron glazing bars, the beds showing through), covering exactly the area of the stock roof drawings |
| `containers.py` | The shipping containers from inside, each in its own colour: a plywood floor, corrugated walls seen from above, snow blown in, and the two doors lying in the snow |
| `interiors.py` | Lit floors for the stock buildings: each keeps its stock floor drawing and adds relief, varnish, warm light from above, daylight through the windows and soft shade along the walls (walls and windows from `interiors.json`, written by `export_interiors.ts`; textures by `floor_textures.cjs`) |
| `furniture.py` | 3D furniture for the stock buildings, lit from above so it can turn with a floor plan |
| `village.py` | Emberglass Village's cobbled streets and plaza (one height-field surface, no seams) |
| `bridge.py` | Glasswater Bridge: planks, rails, the broken notch, icicles, the entrances |
| `lib3d.py` | Scene setup for map renders (top-down camera, key light, shadow catcher), basic shapes, the band renderer |
| `assets.py` | Obstacles: crystal clusters, giant formations, the Heart spire, rocks, the meteor, the radio mast |
| `plans.py` | Floor plans of Kringle Works, Starfall Crater, the Geode Vault, Frostbite Outpost and the Frostbite Bunker. It also writes their collision walls to `shared/defs/mapObjects/buildings/prismfallPlans.ts` |
| `build_plans.py` | Those buildings in 3D. Kringle Works has candy-striped chimneys, the brass gear sign and the gift-loading yard |
| `landmarks3d.py` | Mirror Quarry (with its cyan crystal cuts), Violet Hollows (the violet skylight, cave mouths, and the drift of snow lit by daylight under the skylight), the Astral Orrery (brass bands) and the river |
| `northpole.py` | Every object of the North Pole map, and the gingerbread houses also used in the village |
| `render_all.py` | Renders everything (or the names you give it) with Cycles and saves the `.blend` sources |
| `finish.py` | Halves the renders into game sprites in `client/public/img/map/prismfall3d-*.png` and writes the band heights to `shared/defs/mapObjects/obstacles/prismfall3dBands.ts` |
| `guns.py`, `finish_guns.py` | The six holiday guns: from the side for the icon, and from above, held in the hands. Its parts (tubes, lathes, crystals, bows, bells) are what the other guns are built from too |
| `melee.py`, `gear.py` | Every melee weapon, from fists to naginatas; and ammo, medicine, scopes, armour, backpacks and grenades: as icons, on a player and in the hands. `finish_gear.py` makes the game pictures of both |
| `arsenal.py`, `edge.py` | Every other gun of the game, 74 of them, from one kit of receivers, barrels, stocks, scopes and magazines; `edge.py` draws the thin dark edge round every item picture. `finish_guns.py --wider=1.25` finishes them, and `shared/defs/gameObjects/itemArt.ts` puts them into the game |
| `player_shading.py` | The world-fixed sphere shading and soft shadow drawn on players |
| `snow_tile.py` | The seamless snow ground (`client/public/img/prismfall/snow-tile.png`, 32 px per unit) |
| `vehicles.py`, `finish_vehicles.py` | The two snowmobiles (body, skis, track, wreck) and their parking deck |
| `snowcat.py`, `finish_snowcat.py` | The Snowcat: its body lit from sixteen directions, tracks, plough, cannon turret, wreck, snowball, crater and parking pad |
| `drop.py`, `finish_drop.py` | The sleigh everyone jumps from, its reindeer and the parachutes |
| `icewall.py`, `finish_icewall.py` | The Ice Wall's core, cracks and shards (its blocks are map assets) |
| `dragon.py`, `finish_dragon.py` | The Ice Dragon: body, head, tail and eight wing pictures |
| `husky.py`, `finish_husky.py` | The husky that comes along with you: running, sitting, barking, digging and asleep, from sixteen sides, on one sheet |
| `frostmaw.py`, `finish_frostmaw.py` | The Frostmaw, the gun with the Ice Dragon's head: in the hands and as loot |
| `breath.py`, `frozen.py`, `ferns.py`, `finish_breath.py` | What it does: the clouds of its breath, the block of ice round somebody who froze solid and its splinters, the floes on the water, the frost on people's backs and the ferns that grow over your screen |
| `camp.py`, `camp_rug.py`, `render_camp.py`, `finish_camp.py` | The winter camp behind the Loadout screen: cabin, fire, snowmobile, husky, trees and lights at dusk, the knitted rug you stand on, and the list of lamps the game lets twinkle |
| `blast.py`, `finish_blast.py` | The explosions' fireball and the burning meteors, picture by picture, on one sheet (needs `$PRISMFALL_BPY` too) |
| `people.py`, `people_body.py`, `people_kit.py`, `people_gear.py` | The players as live 3D models: heads, faces, hair, coats, boots, helmets, vests and backpacks, written into one file (`people.bin`) that `client/src/people/` moves and paints. `people.sh` makes all of them, one Blender for each processor core |
| `people_outfits.py`, `people_season.py`, `people_patterns.py` | What they wear: one function for each skin, the nine of the season pass, and the cloth, scales and camouflage on them |
| `people_look.mjs`, `people_icons.mjs`, `disguise_icons.ts`, `aura_look.mjs`, `auras.sh` | Pictures painted by the game's own code: test sheets of the characters, the portraits of the skins, the auras in the menus |
| `lobby.py`, `finish_lobby.py` | The clearing at night on the start screen, in layers that move against each other (needs `$PRISMFALL_BPY` too) |
| `map_cards.py`, `finish_map_cards.py` | The small pictures of the maps on the start screen (needs `$PRISMFALL_BPY` too) |
| `logo.py` | The PRISMFALL title, cut from ice |
| `sounds.py` | Makes the newer sounds from scratch (`python3 sounds.py <name>`) |
| `orchestra.py`, `music.py` | The original Prismfall music, played by an orchestra made of numpy. `python3 music.py menu` (or `flight`, `boss`, `final`, `victory`, `defeat`) writes a piece of the game's own soundtrack to `client/public/audio/music/` (loops that go round without a seam, in up to two layers; `client/src/soundtrack.ts` plays them), `python3 music.py trailer OUT.wav` the trailer's |
| `regenerate.sh` | The one command that runs all of the above |

## The style

- **Camera.** Orthographic, straight down, like the game. Map art is 32 pixels per
  game unit (24 for the biggest landmark floors); the game shows about 34 px per
  unit at 1080p. Renders are made at twice the size and halved, for clean edges.
- **Light.** One broad key light from the top-left of the screen, 48 degrees up;
  shadows fall to the bottom-right. Things the game rotates (player bodies and
  fists) are lit from straight above instead; the world-fixed overlay in
  `client/src/objects/player.ts` adds the top-left key in the game.
- **Palette.** Charcoal, spruce green, cranberry red, brushed brass, amethyst and
  glacier cyan, plus snow, ice, wood and stone. The brightest values are kept
  for ice edges, lit windows and the Heart Geode's core.
- **Edges.** Crystals get broad flat facets with painted faces (a dark base, one
  saturated face, one bright cut face) that read the same at any angle; metal
  gets a narrow bevel that catches the light at game size; wood gets soft
  rounded edges; stone gets chipped, faceted ones.
- **Grounds blend in.** Floors fade out or end in snow at their edges, so the
  island's own ground shows through and nothing looks pasted on.

## Players

The body is a 140 px sprite (scale 0.25, 64 px per unit): a 63.5 px round shell
plus a 3 px outline, 66.5 px in all like the original art, centred on its
rotation centre, front of the player toward +x. Fists are 76 px sprites (scale
0.175), centred, with their outline out to 36 px, so the game's hand positions,
spacing and draw order are unchanged. Check them with:

```sh
python3 client/art/prismfall3d/review_players.py /tmp/players.png default prism-warden
```

## Height bands

Tall objects are rendered in **height bands**. Band 0 is the ground slice plus
the whole object's shadow. Each higher band is the part of the model between two
heights. In the game (`client/src/objects/obstacle.ts`), each band is pushed away
from the screen centre by `height / (100 - height)` of its distance from the
camera, like real perspective from an eye 100 units up, so pines and crystal
formations lean and show their sides as you walk past. Bands taller than a
player are drawn over players, like tree tops. In performance mode one flat
picture (`-flat.png`) is drawn instead.

To add a 3D obstacle, add a builder and an entry to a registry (`ASSETS` in
`assets.py`, `PINE_ASSETS` in `pines.py`...), render and finish it, then define
the obstacle in `shared/defs/mapObjects/obstacles/prismfallObstacleDefs.ts` with
`sprite: "prismfall3d-<name>-0.img"`, `scale: 16 / <pixels per unit>` and
`bands: bands3d("<name>")`.
