# Play against bots on your own computer

Bot lobbies fill every match with 50 computer players as soon as you join,
so you can play a full game on your own. They play like people, because they have
no more than people have: eight directions to walk in, a mouse that takes a moment
to get somewhere, a screen that ends at its edges, and ears. They go from house to
house and open what is in there, put their gun away to run faster, step out from
behind a tree for a burst and back to reload, switch to the second gun when the first
one is empty, run from guns when they have none, go and see who is shooting over
there, and leave for the next circle in time. Some of them are on a phone.
A match with 50 bots lasts about 7 minutes, about as long as a real one.

**In Duo and Squad they play with you.** Your squad is filled up with bots, unless you
switch **Auto Fill** off in the team menu. They jump when you jump, stay with you, shoot
at whoever shoots at you, tell you when they see somebody, and get you back on your feet.
Put a ping on the map and they come. Ask for bandages or ammo with the emotes, and
whoever has some to spare brings it. What lies at your feet they leave to you. The other
squads play together the same way.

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
open http://127.0.0.1:3000, pick a map and press **Play**.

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
player's own browser, so there are no friends in it. To try it: `npx serve offline-build`.

People sign up and sign in there as they do on a server, with a name and a password:

- `admin` / `admin123` is the owner: every skin and aura, and the admin menu (the crown
  button) opens without a key. The page can be read by everyone who has it, and so can this password:
  whoever plays there can sign in as the owner of their own game. Nobody else's game is
  touched by that, each has its own.
- Matches pay coins, aura and pass XP, and the two quests of the day count. A new account
  begins with 1,000 coins. What a guest earns waits three days for them to sign up.
- The battle pass, the shop and the market are all there. The others in the market are
  bots, and say so. What a player puts up for sale finds a buyer sooner or later,
  depending on the price, also while the page is closed.
- Everything is kept in the browser, up to ten accounts. On a page that can keep something
  online for its visitors (an artifact on claude.ai with the `db` and `user` capabilities),
  it is kept there too, and is the same on all their devices. Of a password only a salted
  hash is kept, and it is sent to nobody else.
- The premium row of the pass is a free test purchase there: no real money in this version.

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

## Prismfall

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

Admin menu: **Match**, then **Go to a place** teleports you to any of them.

The 3D art is made from Python scripts: see `client/art/prismfall3d/README.md`.
The map is in `shared/defs/maps/prismfallDefs.ts`, and the buildings and bunkers
are in `shared/defs/mapObjects/buildings/prismfallBuildingDefs.ts` and
`shared/defs/mapObjects/prismfallStructureDefs.ts`.

## North Pole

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

Admin menu: under **Items**, tap one of the **New guns** to hold it with a full magazine
and ammo, or press **Max gear, new guns** under **Me** for the best gear with the Sleighbell
and the Frostbite.

## Settings

In `survev-config.hjson`:

- `botLobbies: { enabled: true, botCount: 50, difficulty: "real" }`: turn bots off,
  change how many join, or how well they play (`easy`, `normal`, `hard`, `pro` or
  `real`, a mix of all of them)
- `modes`: which maps and team sizes people can pick on the start screen

## Admin menu

There are four ways in:

- the gold **Admin** button with the crown on the start screen
- the **Admin** button in every match (on the left; on phones below the map)
- **F8**, anywhere
- a line in the menu of a match (Esc), and one in your account window

You see these buttons if you are signed in as `admin`, if this browser knows the owner key,
or if you sit at the computer that the game runs on. Nobody else does.

Signed in as `admin` at the computer that the game runs on, the menu opens right away. Anywhere
else, also through a link you shared, it asks for the owner key once, and your browser
remembers it. `pnpm play` makes the key and prints it when the game starts. It is saved in
`survev-config.hjson` as `secrets.SURVEV_OWNER_KEY`; keep it private. Whoever does not have it
can press F8, but the server does nothing for them, and after a few wrong tries they have to
wait.

What is in it:

- **Me**: max gear (level 3 armor and backpack, 15x scope, all the ammo and healing, M249
  and AWM-S, or the new guns), heal yourself, god mode, rapid fire, aimbot, a line to every
  enemy, walking through walls, teleporting to where you ping the map, run speed, view
  range, spinning. The switches are remembered for your next matches.
- **Items**: every gun, melee weapon, grenade, armor, scope, heal, ammo and perk with its
  picture. Tap one: guns land in your hands, the rest at your feet. Or type a name. Below
  that the snowmobiles, the Snowcat, a husky, and roles.
- **Match**: go to a place on the map or to a random player, call the Ice Dragon, wake the
  Frost Golem, make the next red zone come, change floors, a new map, game speed, hold the
  start, time of day.
- **Bots**: how good they are and how many. Both count from the next match on; how good they
  are also changes in the match you are in.
- **More**: 1,000 coins for your account, show an ad, performance mode, lock the menu again.

Bots, coins, time of day and the switches also work from the start screen.

## Accounts

Everybody can make an account on the start screen: a name and a password, no email.
Skins, loadout, level, stats, settings and key binds are kept with it and come back on
any device. Right after signing up the game shows a recovery code, the only way back in
for somebody who forgets the password.

Your own account, which owns every outfit, melee skin, emote, crosshair and heal/boost
effect, is there from the start:

- Name: `admin`
- Password: `admin123` (change it in `survev-config.hjson` under `localAccounts`)

Accounts live in a built-in database in `user-data/database` (no PostgreSQL needed).
Passwords are only stored as salted scrypt hashes, so nobody can read them there, not even
you. To stop new sign-ups, set `accounts: { signUp: false }` in `survev-config.hjson`.

The game looks after that folder by itself:

- Only one server at a time can open it. A second one says so and stops, because two of them
  writing at once would ruin it.
- When it starts, and at midnight while it runs, it puts a copy into `user-data/backups` if
  the last one is older than twelve hours, and keeps ten of them. If the folder ever cannot be
  opened (the power went out, for example), the newest copy takes its place, and the damaged
  folder stays next to it.
- Now and then, copy `user-data/backups` to another disk or a USB stick: that is what helps
  when the computer itself breaks.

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

Nothing counts for whoever uses the admin menu to help themselves in that match (god mode,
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
  try it. The admin menu gives whoever is signed in 1,000 coins at a time (**More**).

The prices are in `shared/utils/market.ts`.

## The battle pass

**The Long Night** is a season of 50 levels. Matches give XP (50 to 150 most of the time, more
with a boss or a win), two quests a day give more, and every level has something in it.

- The **free** row is for everybody: 26 rewards, with three skins that exist nowhere else.
- The **premium** row has 50 more, with six skins of its own up to **The Long Night** at level
  50, five auras and 1,600 coins. It is bought once, and what somebody has levelled up
  already counts.
- What is only in the pass never comes up in the shop. Things from the premium row can be sold
  on the market after a week.

The rewards are in `shared/defs/gameObjects/passDefs.ts` and the quests in `questDefs.ts` next
to it. Another season is another entry there, with its name in `passType` in
`survev-config.hjson`: everybody starts at level 1 again and keeps what they have.

### Selling the battle pass

On your own computer the premium row is a **test purchase**: one press, nothing is paid. To
sell it for real money you need an account with [Stripe](https://stripe.com), in your own name
(they take the cards and send you the money, and your server never sees a card number), and
your game on a server with its own `https://` address. Then, in `survev-config.hjson`:

```hjson
payments: {
    stripeSecretKey: sk_test_...
    stripeWebhookSecret: whsec_...
    passPrice: 499
    currency: usd
    testCheckout: false
}
```

1. Stripe's dashboard, **Developers > API keys**: copy the secret key. Take the one that begins
   with `sk_test_` first. With it everything works, but only with
   [pretend cards](https://docs.stripe.com/testing).
2. **Developers > Webhooks**: add `https://your-site/api/payments/stripe` for the events
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `charge.refunded`
   and `charge.dispute.closed`. It shows the `whsec_` secret. This is how the game hears that
   somebody has paid; without it nobody gets anything.
3. Restart the game, buy the pass once with a pretend card, and look at the start screen: it
   says that premium is yours. Then swap both secrets for the live ones.

`passPrice` is in cents. When you give somebody their money back in Stripe's dashboard, the
game takes back the premium row by itself, with everything from it that they still have.

Keep both secrets to yourself: they belong in `survev-config.hjson`, which is never uploaded.
Selling to people also means rules that depend on where you live (taxes, a right to their money
back, a parent's permission for children), and only sell what is yours to sell: the season's
skins were made for this version, while the name and the art of the original game belong to
others.

## Ads between matches

When somebody is done with a match and goes on to the next one, an ad may come first. There is
never one during a match, after the very first match on a device, after a match that was over
within 45 seconds, or for anybody who has bought the battle pass. At least two minutes lie
between two of them.

Until you change something, the game shows ads for itself: the battle pass, the auras, the
market, the Ice Dragon... They pay nothing. All of it is set in `survev-config.hjson`:

```hjson
ads: {
    enabled: true
    freeMatches: 1
    secondsBetween: 120
    skipAfter: 5
    googleClient: ""
    googleTest: true
    forChildren: false
    own: []
    house: true
}
```

`enabled: false` takes all of them away, and `house: false` only the game's own. To see what
they look like, open the admin menu, then **More** and **Show an ad**.

**Your own ads**, for another page of yours or for somebody who pays you for it: put the
picture into `client/public/img/ads/` (a wide one, about 1280 x 800) and add it to the list.
They come instead of the game's own, one after the other.

```hjson
own: [
    {
        picture: img/ads/mine.webp
        title: My Other Game
        text: Now with dragons.
        button: Play It
        link: https://example.com
    }
]
```

**Ads that pay you** come from Google's [H5 Games Ads](https://support.google.com/adsense/answer/9959170).
You need an account with [AdSense](https://adsense.google.com) in your own name, and the game on
a server with its own address: Google looks at the site before it says yes.

1. Make the account, add your site to it, and apply for H5 Games Ads.
2. Put your publisher id into `googleClient` (it looks like `ca-pub-1234567890123456`) and restart.
   With `googleTest: true` you see Google's pretend ads, which pay nothing.
3. When Google has said yes, set `googleTest: false`. From then on **never press an ad on your own
   site**, and don't ask others to: Google closes accounts for that.

The file `ads.txt` that Google asks for is there by itself once `googleClient` is set. For
visitors from Europe you have to ask before ads may use their data: AdSense has a ready-made
message for it under **Privacy & messaging**. If your game is made for children, set
`forChildren: true`, so that only ads come that don't follow them. When Google has nothing to show,
or an ad blocker is on, your own ads or the game's take the place.

## Hints for new players

In the first matches a short hint comes up when somebody seems to need it: how to
walk, that there is loot in crates, how to pick up a gun, shoot, heal, reload, and
when to run from the red zone. It shows the player's own keys, or what the thumbs do
on a phone. Whatever they have done once is never explained again. Everybody can
switch the hints off (and on, to see them all again) in Settings.

## Performance mode

For slower computers: tick **Performance mode** in Settings (the gear on the
start screen). Anyone can use it. It renders at a lower resolution with lighter textures, turns off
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
| Normal | like an average player |
| Hard | quick and accurate |
| Pro | near-perfect aim and very fast reactions |
| Real | a mix like in any match (the default): 4 out of 10 are beginners, 4 are good, 2 are very good |

Bots in your own squad are never the worst of shots, whatever you pick.

To see how a match with bots plays out without playing it, run
`cd server && pnpm botSim --bots 50 --runs 3 --difficulty normal`. It plays whole
matches in seconds and prints how many are alive over time and what killed them.
