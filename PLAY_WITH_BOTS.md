# Play against bots on your own computer

Bot lobbies fill every match with 50 computer players as soon as you join,
so you can play a full game on your own. Bots pick up guns and gear, fight,
heal, and run from the gas.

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

## Settings

In `survev-config.hjson`:

- `botLobbies: { enabled: true, botCount: 50 }`: turn bots off or change how many join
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
- Teleport to a random player
- Set or remove a role, heal yourself, skip the gas timer
- Switch between ground and bunker, load a new map,
  hold the match start

Anyone can open the F8 window, but the server ignores it without the right key.

## Your account

Sign in from the start screen ("Log In / Create Account") with:

- Username: `admin`
- Password: `admin123`

This account owns every outfit, melee skin, emote, crosshair and heal/boost effect.
Your loadout is saved to the account. Accounts are stored in a built-in database in
`user-data/database` (no PostgreSQL needed). Change the password in `survev-config.hjson`
under `localAccounts`.

## Performance mode

For slower computers: tick **Performance mode** in Settings (the gear on the
start screen), or in the admin menu (F8, or Owner on phones). Anyone can use it,
no key needed. It renders at a lower resolution with lighter textures, turns off
light glows, footprints, snow puffs and the frost overlay, uses lighter snowfall,
and stops the menu animations. In a test at the Heart it raised the frame rate
from about 19 to 30 frames per second.

It turns itself on for very weak devices (2 GB of memory or 2 processor threads).
If a match runs below 40 frames per second, the menu offers to turn it on (once).

## Bots per match

In the admin menu under **Bots**, slide **Bots per match** and press
**Save for next match**. The setting is stored in `survev-config.hjson`.
