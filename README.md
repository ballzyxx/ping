# ping

Measures your ping to the game server for TERA Toolbox. Ping-Remover reads it (`mod.require.ping.ping` and `.jitter`).

- `/8 ping` shows the lowest, average and highest of the last measurements and the jitter; `/8 ping x` also lists each one.
- `config.json`: `usingVPN: true` measures with a ping request through the game server every 6 s; `false` reads the connection's round-trip time with `ConnectionStats.exe` every `pingRenewTimer` ms. `maxPingCacheSize` = how many measurements are kept (the lowest is used), `maxAcceptedJitter` = largest jitter taken (ms), `fakePing: true` answers the game's own ping requests at once.

## Bloodmoon TERA copy

This is ballzyxx's copy of **ping** for the Bloodmoon TERA server.
Original mod by TERA Private Mods (https://gitlab.com/tera-private-mods/ping).
Changed here: bug fixes made on 2026-12-15 (see the commit history): the measuring no longer stops when another mod blocks a ping answer, the `ping` command is removed when the mod unloads, no "NaN" before the first measurement, no rude chat line.
Changed here on 2026-12-17: `maxPingCacheSize` keeps exactly that many measurements (a value under 1 no longer makes the ping Infinity), broken measurements are ignored, loading ping while in the game measures at once, its delayed answer to the game is not sent after it unloads; with `usingVPN: false` the output of ConnectionStats.exe is read line by line, and if the program cannot start or stops, ping measures through the game server instead of freezing or crashing.
Fixed later on 2026-12-17: the first version of these changes blocked the map-loading message (S_LOAD_TOPO) at login and the one for going back to character select, so the game stayed on the loading screen.
The original has no license file.
Toolbox updates this mod from this repo.
