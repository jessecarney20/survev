# Holiday map

A snowy night map built on the Snow map, with:

- Decorated pine trees with string lights and a soft, pulsing glow
- Gift box crates (red, green, blue) that drop normal crate loot plus a holiday bonus roll
- Candy-stripe barrels, snowmen that drop snowballs, and glowing candy-cane lamps
- Denser falling snow, footprints in the snow, snow puffs where bullets land,
  sparkles when gifts break, and a frosty edge around the screen
- The "Frostknit Sweater" outfit, which can drop from gifts, snowmen and airdrops
- A holiday Play button and a snowy night menu background

## Turning it on

Add the mode to `survev-config.hjson` (team modes: 1 solo, 2 duo, 4 squad):

```hjson
{
  modes: [
    { mapName: "holiday", teamMode: 1, enabled: true }
    { mapName: "holiday", teamMode: 2, enabled: true }
    { mapName: "holiday", teamMode: 4, enabled: true }
  ]
  // optional: use the holiday menu background
  clientTheme: "holiday"
}
```

Restart the API and game servers (and rebuild the client in production) after changing it.
