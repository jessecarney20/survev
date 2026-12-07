# Prismfall 3D art (Blender)

Everything here is built from Python. There are no `.blend` files, so every model
can be edited as text and rendered again.

| File | What it holds |
| --- | --- |
| `lib3d.py` | Scene setup (top-down camera, sun from the top-left, shadow catcher), materials, basic shapes, the band renderer |
| `assets.py` | Obstacles: crystal clusters, giant formations, the Heart spire, pines, rocks, the meteor, the radio mast |
| `plans.py` | Floor plans of Kringle Works, Starfall Crater, the Geode Vault, Frostbite Outpost and the Frostbite Bunker. It also writes their collision walls to `shared/defs/mapObjects/buildings/prismfallPlans.ts` |
| `build_plans.py` | The 3D models of those buildings, floors and roofs |
| `render_all.py` | Renders everything (or the names you give it) with Cycles |
| `finish.py` | Halves the renders into game sprites in `client/public/img/map/prismfall3d-*.png` and writes the band heights to `shared/defs/mapObjects/obstacles/prismfall3dBands.ts` |
| `northpole.py` | Every object of the North Pole map: presents, ornaments, candy canes, snowmen, ice, lamps, benches, the giant tree, the gingerbread house, post office, stables, plaza and pond |
| `guns.py`, `finish_guns.py` | The six new guns: a side view for the loot icon (`img/loot/loot-weapon-3d-*.png`) and a top view held in the hands (`img/guns/gun-3d-*-top.png`) |
| `player_shading.py` | The sphere shading and soft shadow drawn on players in Prismfall and the North Pole |
| `snow_tile.py` | The seamless snow ground (`client/public/img/prismfall/snow-tile.png`) |

## Rendering

You need Blender 4 (on Ubuntu: `sudo apt install blender`) and Python 3 with Pillow and numpy.

```sh
# everything (about 40 minutes on 4 CPU cores)
blender -b --factory-startup -P client/art/prismfall3d/render_all.py -- /tmp/renders
# or only some assets
blender -b --factory-startup -P client/art/prismfall3d/render_all.py -- /tmp/renders pine-01 workshop-roof
# turn the renders into sprites
python3 client/art/prismfall3d/finish.py /tmp/renders
# the guns
blender -b --factory-startup -P client/art/prismfall3d/guns.py -- /tmp/gun-renders
python3 client/art/prismfall3d/finish_guns.py /tmp/gun-renders
# after changing walls in plans.py
python3 client/art/prismfall3d/plans.py
```

Add `--check` after the output folder to build every scene without rendering. It
catches mistakes in seconds.

## How the 3D look works

- The camera looks straight down like the game camera, so the art lines up with
  collision. Light comes from the top-left and shadows fall to the bottom-right,
  matching the rest of Prismfall.
- Tall objects are rendered in **height bands**. Band 0 is the ground slice plus
  the whole object's shadow. Each higher band is the part of the model between
  two heights. In the game (`client/src/objects/obstacle.ts`), each band is
  pushed away from the screen centre by `height / (100 - height)` of its
  distance from the camera, like real perspective from an eye 100 units up. As
  you walk past a crystal formation or a pine, you see it lean and show its
  sides.
- Bands taller than a player are drawn over players, like tree tops.

To add a 3D obstacle, add a builder and an entry to `ASSETS` in `assets.py`,
then render and finish it. Then define the obstacle in
`shared/defs/mapObjects/obstacles/prismfallObstacleDefs.ts` with
`sprite: "prismfall3d-<name>-0.img"`, `scale: 16 / <pixels per unit>` and
`bands: bands3d("<name>")`.
