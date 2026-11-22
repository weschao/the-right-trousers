# The Right Trousers

Ultimate frisbee stat tracker. Static web app in `web/` (no framework, minified one-line style), wrapped by Capacitor for iOS/Android.

EPT means enhanced pitch tracker.

## Running and verifying

- Wes runs the app with `npm start` (serves `web/` on port 4173) in his own terminal. **Never `pkill` serve.mjs or stop that server.** If you need your own server, use another port (`PORT=4174 node scripts/serve.mjs`); note a different port is a different origin with an empty IndexedDB.
- The service worker is network-first with a cache fallback: if the server is down, the browser silently serves stale cached files. Stale code was mistaken for bugs several times (2026-10-03).
- The sidebar shows `Build dev` when served from `web/`, or a hash and timestamp in built copies, so the running version can be checked at a glance.
- After changes: `npm test`, then `npm run native:sync` (builds `dist/` and copies into `ios/` and `android/`). The native apps still need a rebuild in Xcode / Android Studio.
- `web/initial-data.json` (startup seed, loaded only when the library is empty) is gitignored and not copied into `dist/`, so native apps never seed. It must use `"format": "righttrousers"`; the startup check rejects anything else silently.
- `cloud-config.js` has cloud enabled, so a fresh origin shows the Google sign-in. To drive the UI on your own port, serve `web/` with that file's `enabled:true` rewritten to `false` in the response (never edit the file); the origin then seeds from `initial-data.json`.
- Drive the UI in the in-app browser: the pitch accepts synthetic `MouseEvent('click',{clientX,clientY})` on `#pitch`; saved data is readable from IndexedDB `right-trousers-local` / store `data` / key `library`.

## Performance

- `cachedMatchupBreakdown` (all players of a game in one `matchupBreakdowns` pass) and `pointAdvancedRows` (per-point EDGE/opportunities from `pointEdgeRows`, summed for the EAPpm baselines) are cached until the next `render()` or `persist()`. Any code that edits data and then computes stats without one of those in between reads stale values. Cached breakdown rows are shared: copy before changing them.
- Time the UI in headless Chrome over CDP, not the in-app browser pane: when the pane is hidden its timings ran 3-5× slower and swung run to run (2026-11-12). Compare old against new on the same seeded data and check the HTML is identical. Style and layout of the all-teams table (~8k cells) cost ~55 ms, so `statsTable` paints the first `FIRST_PAINT_ROWS` (40) rows and leaves the rest in a `hidden` tbody that `bind` shows after the first paint. Columns did not shift on reveal for any team. Code reading the stats table must not assume one tbody or that every row is shown right after render.
- EAPpm baselines used to rerun `advancedStatsFor` on each game minus the guarded points, per player × opponent × game: 1.4 s for all teams on the 2026-11-11 library (35 games). They now sum per-point rows, which works because throwing/receiving/secondary EDGE and opportunities are point-local; `pointEdgeRows`, `advancedStatsFor` and `statsFor` share `creditPointEdges` and `pointHasOpportunity`, so keep any new point-spanning state out of those. Spreading a template into each `statsFor` row was slower than the literal (tried twice).

## Local 360 footage (EPT)

- "Local footage" (game Setup tab, beside "Use Enhanced Tracker") sets `g.localFootage = {name, size}` with `g.enhancedTracker`; `enhancedEnabled` accepts it in place of a Veo link. The File is held only in memory (`rememberLocalFootage` in enhanced-tracker.js); after a reload the viewer asks for the file again and warns, by opening the cones, if the name differs.
- The clicker treats the file as a lens of `kind: 'equirectangular'`, addressed in the same 2048 x 2048 units as Veo's stacked frame (u = 1024 straight ahead, v = 0 straight up), so jersey sampling and the cone ray-homography work unchanged. Views of it carry `sphere: true` (yaw wraps, the cylinder can show 360°). Footage export is Veo-only.
- An EPT game with no points starts its first point from Next point. The clicker's `onBegin` has not been called since the in-video Begin button was removed (7724f91).

## Data model notes

- `game.field` (yards) is chosen on the game's Setup tab: `FIELD_PRESETS` in core.js (7v7 grass = `FIELD`; 5v5 beach = WFDF 75 × 25 m, 15 m end zones, brick 15 m, converted to yards) or custom length/width/end zones/brick (brick = distance in front of each goal line, between the goal line and midfield). The pitch, brick marks and `pullMetrics` read it; the EPT copies length/width/end zones over a saved session's `field_yards` on connect. Changing it never moves recorded locations.
- Heatmaps (`heatmapLayout`/`heatmapRow` in core.js) size the grid from the team's most common field (~5-yard boxes, end zones two boxes deep) and scale other games' fields into it zone by zone. Field lines are absolutely positioned overlays, not cell borders, so a brick mark can fall mid-row. Grass binning is identical to the old fixed 8 × 18 grid (tested at every half yard).
- Events are ordered in `game.events`; `pointsOf` groups them and applies substitutions to *copies* of the lines, so `point_start.line` stays the starting line. Before 2026-10-03 it mutated the stored array, so older saved games have post-substitution starting lines. Point `events` arrays share event references with `game.events`.
- Play-by-play edit dialogs list players via `onFieldPlayers` (app.js): the line just before that event (`lineAtEvent`, core.js, subs applied in order), plus the event's stored ids so saving never drops them. With no starting line recorded (every opponent line in the 2026-11-11 library, 30 of our points) it lists the whole roster.
- Our-side defender fields are `opponentMarkerId` / `opponentReceiverDefenderId`; opponent-side are `markerId` / `receiverDefenderId`.
- `game.defenderMatchupHistory` retains symmetric [player, player] pairs, oldest to newest; recording a pair moves it to the end without discarding other matchups. Legacy games recover history from point matchups, recorded markers/defenders, and `defenderPairings`. Point assignments live in `point_start.matchups` and survive turnovers; new points assign each offensive player their most recent available defender, one-to-one. Selecting lines does not create matchups.
- `force` events carry the defending side; each pass stores the force in effect and a derived `break` flag (`isBreak` in core.js).
- Locations are copied, not linked: a pass's `from` (and a stall's `to`, a turnover's `location`) is a copy of the previous catch or pickup spot. `moveEventLocation` (play-by-play dot drag) moves the later events in the point that sit exactly on the old spot, stopping at the next possession start or the first pass that leaves it, and recomputes `break`.
- A team may play itself (`opponentTeamId === teamId`, e.g. a Light vs Dark scrimmage). `gamesForTeam` then returns the game twice, as recorded and mirrored, so players on both sides get stats; game lists pass through `onePerGame` (app.js) to show it once. Both sides share player ids, so the line picker refuses a player on both lines. It opens on groups named Light (our side) and Dark (opponent) when both exist.
- The pull is the first `possession_start` of a point; `pullerId` lives on it and distances are derived by `pullMetrics`.
- Some Statto exports write a missing player as `{}`. The converter stores `null`, and `clearBlankPlayerIds` turns any `{}` in an event's `*Id` field into `null` on startup and on JSON import (58 ids across 9 games in the 2026-11-11 library). Before that, `statsFor` built 41 empty "Unknown player" rows for them, because `{}` is truthy and each one is its own Map key.
- Heatmaps (`teamHeatmaps`): the goal-rate and touch maps replace the attacking end zone with an "End zone" label; the turnover and assist maps must show those cells, since many turnovers target the end zone (8 of 14 in one game). Turnovers count our failed passes at `to` plus our `turnover` events at `location`.

## Stats terminology

- EAPpm means Edge Allowed/point +/-.
- EDGE constants live in core.js: `EDGE_YARD_VALUE` (.0071/yd) and `EDGE_GOAL_VALUE` (.185) for every game, and `OSE` (.532) as the turnover cost for every game not involving `PER_GAME_OSE_TEAM` (Mischief 2026, matched by name). Games involving that team use `gameScoringEfficiency(game)`: all goals / (all goals + all turnovers), both teams, so a game and its mirror agree. `gameOse(game,teams)` picks between them; app.js caches it per game id in `gameOseCache` until the next `render()`/`persist()`. The fit is in the comment above the constants; the EDGE derivation itself is in the "EDGE-O" section of https://docs.google.com/document/d/1UUT4eR6MfVA0pCYSEvnW5VkRh7QPNJK5/edit (backup if inaccessible: https://docs.google.com/document/d/1GiX-TNeLSMv1uQrnk3cwfvSlex8zhI4A/edit).
- The per-game oSE override (`game.settings.ose`) was removed on 2026-11-22. `clearGameOseSetting` strips it on local startup and on JSON import, and migration 202611220001 strips it from the cloud (not applied automatically: migrations are applied by hand).
- Only 6 of the 24 Mischief 2026 games in the 2026-11-19 library record the opponent's throws (Tower 9/26, Lotus 9/26 and 9/27, Polar Bears 9/13 and 9/27, Donuts 9/13). In the rest, opponent goals have no pass, but opponent turnovers are recorded. Any "both teams" gain or assist total must use only those games.

## Screen terminology

- PD = player details screen; PS = player statistics.
- Player Video Library (PVL) is the modal opened by clicking a statistic such as goals, turnovers, or blocks in PD or PS.

## Cloud (Supabase)

- Every `commit()`/`persist()` sends each changed record's full payload: one stat click re-uploads the whole game (~100 KB JSON). `CloudStore.save` collapses saves queued behind an in-flight request into one request carrying the newest copy. Since migration 202611200002, `trt_audit` stores only kind/id/revision/deleted per change (the payload copy doubled WAL: measured in PGlite at ~55 KB per save before, ~28 KB after). Nothing in the app reads `trt_audit`; old versions of a record are not kept anywhere.
- The dashboard's ~1 GB "WAL" is Postgres's retained WAL up to `max_wal_size` (1 GB default), not database growth. Lowering it means more frequent checkpoints, i.e. more disk IO.
- Each open, visible client polls `context` every 15 s. When the library revision changed it sends its per-record `stamps` to the `changes` action and gets back only the records whose stamp differs, plus `removed` keys. Full `library` downloads happen only on first load, after an access change, for an IndexedDB copy without stamps, and on the Refresh button (`load(null,{full:true})`). A save that no one else interleaved advances the client's revision, so the stat-taker's own polls download nothing.
- A stamp is the record's revision, except a game shown from the opponent's side, whose stamp also carries the recording team's revision (`opponentPerspective` copies that team's name and roster). A save returns no stamp for a game the server converted back from the opponent's side: the round trip is not exact, so the client must refetch it.
- The `trt-api` worker keeps every row it has read in memory (deep-frozen; anything that mutates server data throws). Each `library`/`changes`/`player` request lists `kind,id,revision,deleted` without payloads and fetches only rows whose revision moved; a save puts its rows in the cache. Nothing calls `trt_snapshot` any more. Simulated 30-minute live game on the 2026-11-19 library (one save per 10 s, four tabs polling): payload read from Postgres 4072 MB before, 56 MB with one warm worker, 136 MB if workers restart every 150 s; client downloads 1580 MB before, 83 MB after. Nearly all of what remains is the save path reading the changed game and every team.
- Deploy `trt-api` before the web client: a new client against an old function gets `Unknown action` on `changes`.
