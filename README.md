# Ringfall

A small browser battle royale with building: glide in, loot chests, harvest wood and stone,
build walls, ramps and floors, and stay inside the closing ring. Up to 24 players per match,
with bots filling empty spots. All names, models and sounds are original and made in code.

Plain HTML, CSS and JavaScript on the front, a Cloudflare Worker with two SQLite-backed
Durable Objects behind it. The 3D library (three.js) loads from the jsDelivr CDN. The two fonts in `public/fonts/` are under
the SIL Open Font License.

## Put it online (free plan)

1. Push this folder to a GitHub repository, with `wrangler.jsonc` at the top level.
2. In the Cloudflare dashboard open **Workers & Pages → Create application → GitHub**.
3. Pick the repository. Keep the project name `ringfall` (it must match `name` in
   `wrangler.jsonc`), keep the deploy command `npx wrangler deploy`, and deploy.
4. Open the `workers.dev` address it gives you. Every later push redeploys.

No database setup is needed: the Durable Objects and their tables are created on deploy.

## Run it on your computer

    npm install
    npm run dev      # http://localhost:8787

Glowing jump pads launch you back into a glide. Each time the ring picks a new circle
(after the first), a red supply crate parachutes in with better loot.

## What is on the island

- **11 named places** across grass, snow, desert and autumn land, with hills, a lake and a keep.
- **11 guns** in five rarities (Common to Legendary): pistol, revolver, SMG, rifle, burst rifle,
  marksman rifle, pump and drum scatterguns, chaingun, sniper and rocket launcher. Better
  rarity means more damage and faster reloads.
- **5 ammo types** and 4 healing items (bandage, medkit, two shield drinks).
- **Inventory** with 5 item slots plus the hatchet. Swap, drop and compare stats.
- **Map and compass**, with the next safe circle marked.

The **Graphics** menu has Auto, High, Medium and Low. Pick Low if the game stutters.

## Controls

| Action | Keyboard and mouse |
| --- | --- |
| Move / sprint / jump | WASD, Shift, Space |
| Shoot / aim / reload | Left click, right click, R |
| Choose item | 1–6 or wheel |
| Take or swap an item / drop it | X / G |
| Inventory / map | Tab or I / M |
| Build | Q wall, E ramp, F floor, T material, then click |

Phones and tablets get an on-screen stick and buttons.

**Friends:** one person presses *New room*, shares the 5-letter code, and presses *Start match*.

## Free-plan limits

Limits reset at 00:00 UTC. When one is used up, matches stop working until then; the free
plan does not bill you. Figures from Cloudflare's Durable Objects pricing page (December 2026).

| Limit per day | What uses it | Roughly |
| --- | --- | --- |
| 100,000 requests | Each player sends 10 messages a second; 20 count as 1 request | 55 player-hours |
| 13,000 GB-s duration | Each running room, however many people are in it | 28 room-hours |
| 100,000 rows written | Leaderboard updates at the end of a match | Far more than needed |

The estimates are arithmetic, not measured on a live account.

## Layout

    public/              the web page
      shared/world.js    map, collision and movement, used by browser AND server
      js/                drawing, controls, HUD, sound, networking
    src/
      worker.js          routes /api/ws and /api/leaderboard
      match.js           one Durable Object per match (lobby + 10 Hz loop)
      sim.js, bots.js    game rules and computer opponents
      directory.js       public matchmaking and the SQLite leaderboard

## Known limits

- The server decides health, ammo, loot, building and the winner. Your browser decides your
  own movement, and the server only rejects big jumps, so a determined cheater could fly or
  walk through walls.
- There are no accounts. Anyone can play under any name, including one on the leaderboard,
  and names are not filtered for language.
- Free-for-all only, no teams. Builds do not collapse when their support is destroyed. You
  cannot rejoin a match after disconnecting.
