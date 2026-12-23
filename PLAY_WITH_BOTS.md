# Play against bots on your own computer

Bot lobbies fill every match with 50 computer players as soon as you join,
so you can play a full game on your own. Bots play like people: they loot and
break crates first, pick their fights, run from guns when they have none, fight
back when shot, take cover to reload and heal, and run from the gas. A match with
50 bots lasts about 7 minutes, about as long as a real one (around 46 are still
alive after the first minute, 36 after two and 25 after three).

## Windows: one click

**Easiest:** double-click `start-survev.bat`. It updates the game, starts it, makes a
link for friends (phones work too), and copies the link. Admin menu key: `admin123`.

First time only:

Download `play-windows.bat` from this repo and double-click it. It installs
Node.js, Git and pnpm, downloads the game to your user folder, starts it and
opens your browser. Run it again any time to play.

## 1. Install the tools (once)

- [Node.js](https://nodejs.org) version 22 or newer
- [Git](https://git-scm.com)
- pnpm: after installing Node.js, run `npm install -g pnpm`

## 2. Download and start the game

```sh
git clone https://github.com/jessecarney20/survev
cd survev
pnpm install
pnpm play
```

`pnpm play` sets up `survev-config.hjson` (Prismfall and the holiday map, bots on,
built-in database) and starts everything. When it says "The game is running",
open http://127.0.0.1:3000 and press Play Solo.

`pnpm play` runs the **fast version** of the game: a minified client and
pre-compiled servers. The first start, and the first start after an update or
an edit, builds it (seconds on a fast computer, a few minutes on a slow one);
later starts reuse the build. Compared with the developer servers, the menu
loads about 4 times faster (3 scripts instead of 174) and the page uses about a
third less memory in a match.

Stop it with Ctrl+C. Run `pnpm play` again next time.

Editing the game? `pnpm play:dev` starts the developer servers instead, which
reload as you save.

### Without a server

```sh
pnpm offline
```

puts the whole game, bots and all, into the folder `offline-build/`: plain files that
any web space can serve, with nothing running behind them. The match runs in the
player's own browser, so there are no friends in it, no accounts, and every skin is
unlocked. To try it: `npx serve offline-build`.

## 3. Share a link with friends (optional)

On Windows, double-click `share-with-friends.bat`. It installs Cloudflare's tunnel
tool, starts the game, makes the link, and copies it for you to paste to friends.

Or by hand:

Install [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/),
then, while the game is running, open a second terminal and run:

```sh
cloudflared tunnel --url http://127.0.0.1:3000
```

It prints a link ending in `trycloudflare.com`. Anyone with that link can play
on your computer while both windows stay open. The link changes each time.

## Prismfall (the first Play Solo button)

A frozen Christmas island split open by a crystal meteor. The trees, rocks,
crystals and new buildings are rendered in 3D with Blender. Tall things (pines,
crystal formations, the Heart's spire, the radio mast) show real perspective:
they lean away from you and show their sides as you move.

Places to land:

- **The Heart**: the shattered geode in the middle, with three ways in
- **Mirror Quarry** (north-west), **Violet Hollows** cave (north-east),
  **Astral Orrery** (east), **Glasswater Crossing** with its glass bridge (south),
  **Emberglass Village** (west)
- **Kringle Works** (south-east of the Heart): the toy factory. Conveyor belts,
  a sawtooth roof with skylights, good loot in the office
- **Starfall Crater** (south-west): a scorched meteor crater. The stairs on its
  north slope lead down to the **Geode Vault**, a glowing crystal cave bunker
  with top-tier loot
- **Frostbite Outpost** (north of the Heart): a sandbagged army post with a radio
  mast. Go in the concrete hut from the north to reach the **Frostbite Bunker**:
  an armory, a barracks and a radio room

Owner menu: **Go to landmark** teleports you to any of them.

The 3D art is made from Python scripts: see `client/art/prismfall3d/README.md`.
The map is in `shared/defs/maps/prismfallDefs.ts`, and the buildings and bunkers
are in `shared/defs/mapObjects/buildings/prismfallBuildingDefs.ts` and
`shared/defs/mapObjects/prismfallStructureDefs.ts`.

## North Pole (the second Play Solo button)

A whole new Christmas map where nothing comes from the original game: every
building, tree, rock, crate and prop was modeled in Blender.

- **Santa's Plaza** in the middle: cobblestones, strings of lights and a giant
  decorated tree (shoot it for presents)
- **Kringle Works** toy factory, the **Elf Post Office**, the **Reindeer Stables**,
  gingerbread cottages all over the island
- **Frozen Pond**, **Frostbite Outpost** (bunker underneath) and **Starfall Crater**
  (the Geode Vault underneath)
- Presents and ornaments to break open for loot, candy canes, snowmen, ice
  blocks and lamp posts for cover

## New guns

Six new guns, modeled in Blender, with their own stats and tracer colours. They
drop on every map:

| Gun | Kind | Ammo |
| --- | --- | --- |
| Candy Cane SMG | fast, steady SMG | 9mm |
| Nutcracker | pump shotgun with a tight spread | 12 gauge |
| Frostbite | bolt-action sniper | 7.62 |
| Sleighbell | light machine gun with a bell drum | 5.56 |
| Prism Blaster | rifle with a glowing crystal core | 5.56 |
| Icicle | marksman rifle with an icicle bayonet | 7.62 |

Owner menu: under **New guns**, tap a gun to hold it with a full magazine and
ammo, or press **New max** for the best gear with the Sleighbell and the Frostbite.

## Settings

In `survev-config.hjson`:

- `botLobbies: { enabled: true, botCount: 50, difficulty: "normal" }`: turn bots off,
  change how many join, or how well they play (`easy`, `normal`, `hard` or `pro`)
- `modes`: which maps and team sizes the Play buttons start

## Owner menu (F8)

`pnpm play` creates an owner key and prints it when the game starts. It is saved
in `survev-config.hjson` as `secrets.SURVEV_OWNER_KEY`; keep it private.

In a match, press **F8** (on a phone or tablet, tap the **Owner** button at the top) and enter the key once (your browser remembers it). You get:

- God mode, walk through walls, teleport to map pings
- Aimbot (locks on to the closest enemy) and spinbot (holding fire aims at your mouse so you can break things)
- ESP: lines and boxes on every enemy the game can see (red on your floor, orange on another floor); turn up View range to see farther
- OP rapid fire: every gun is automatic and fast (shotguns and snipers too), just hold the mouse
- View range, run speed and game speed sliders
- Spawn any item: guns, ammo, helmets, vests, backpacks, scopes, healing, outfits
- Max gear: level 3 armor and backpack, 15x scope, full ammo and healing, full boost, M249 and AWM-S
- New guns: tap any of the six new guns to hold it, or **New max** for max gear with only the new guns
  (Sleighbell and Frostbite)
- Bot difficulty: Easy, Normal, Hard or Pro
- Teleport to a random player
- Set or remove a role, heal yourself, skip the gas timer
- Switch between ground and bunker, load a new map,
  hold the match start

Anyone can open the F8 window, but the server ignores it without the right key.

## Accounts

Everybody can make an account on the start screen: a name and a password, no email.
Skins, loadout, level, stats, settings and key binds are kept with it and come back on
any device. Right after signing up the game shows a recovery code, the only way back in
for somebody who forgets the password.

Your own account, which owns every outfit, melee skin, emote, crosshair and heal/boost
effect, is there from the start:

- Name: `admin`
- Password: `admin123` (change it in `survev-config.hjson` under `localAccounts`)

Accounts live in a built-in database in `user-data/database` (no PostgreSQL needed). Back
that folder up and you have everybody's accounts. Passwords are only stored as salted
scrypt hashes, so nobody can read them there, not even you. To stop new sign-ups, set
`accounts: { signUp: false }` in `survev-config.hjson`.

## Coins and aura

Every match pays **coins** and changes your **aura**; the results screen shows both.

- Coins come from how long you lived, kills, your place and bosses. An average match pays
  about 60. After 2,500 in a day they get fewer, until the next day.
- Aura comes from doing something great: a long shot, a kill with almost no health left, a
  spree, the leader, a boss, a win. It goes down when something embarrassing happens to
  you: walking into the gas, blowing yourself up, being the first one out.
- In the match your aura glows brighter the more you earned in it, and everybody sees it.
  Your account keeps the sum. It unlocks new auras (ember at 300, frost at 1,000, up to
  the Living Legend at 50,000), which you put on in the Loadout.
- Guests can take what they earned along: whoever signs up within three days gets it.

Nothing counts for whoever uses the owner menu to help themselves in that match (god mode,
aimbot, giving themselves items). Everybody else in it still gets theirs.

## The market

The **Market** button on the start screen (you need an account to trade, everybody may look):

- **Shop**: eight things from the game itself, others every day (at midnight UTC).
- **Buy** and **Sell**: what players sell to each other. Everything has a lowest and a highest
  price, which depend on how rare it is; you choose one in between and get it as soon as
  somebody buys. 5 % of it go to the market. Who is in a hurry sells to the shop, for the
  lowest price.
- An item belongs to one player at a time. It stays with the seller, who can wear it, until it
  is sold. Coins and item change hands in one step on the server: either both or neither.
- What everybody has, what is earned with aura, and the owner's skins cannot be sold. The
  `admin` account has everything already, so it cannot trade: sign up for a normal account to
  try it. In a match the owner menu (F8) gives it 1,000 coins at a time.

The prices are in `shared/utils/market.ts`.

## Performance mode

For slower computers: tick **Performance mode** in Settings (the gear on the
start screen), or in the admin menu (F8, or Owner on phones). Anyone can use it,
no key needed. It renders at a lower resolution with lighter textures, turns off
light glows, footprints, snow puffs and the frost overlay, uses lighter snowfall,
and stops the menu animations. In a test at the Heart it raised the frame rate
from about 19 to 30 frames per second.

It turns itself on for very weak devices (2 GB of memory or 2 processor threads).
If a match runs below 40 frames per second, the menu offers to turn it on (once).

## Bots per match and difficulty

In the admin menu under **Bots**, slide **Bots per match** and press
**Save for next match**. The setting is stored in `survev-config.hjson`.

Pick a **Bot difficulty** in the same place. It changes the bots in the match you
are in right away, and every match after:

| Difficulty | How the bots play |
| --- | --- |
| Easy | slow to react, miss a lot, short bursts |
| Normal | like an average player (the default) |
| Hard | quick and accurate |
| Pro | near-perfect aim and very fast reactions |

To see how a match with bots plays out without playing it, run
`cd server && pnpm botSim --bots 50 --runs 3 --difficulty normal`. It plays whole
matches in seconds and prints how many are alive over time and what killed them.
