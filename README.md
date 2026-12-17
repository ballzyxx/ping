# ping

Measures your ping to the game server for TERA Toolbox. Ping-Remover reads it (`mod.require.ping.ping` and `.jitter`).

- `/8 ping` shows the lowest, average and highest of the last measurements and the jitter; `/8 ping x` also lists each one.
- `config.json`: `usingVPN: true` measures with a ping request through the game server every 6 s; `false` reads the connection's round-trip time with `ConnectionStats.exe` every `pingRenewTimer` ms. `maxPingCacheSize` = how many measurements are kept (the lowest is used), `maxAcceptedJitter` = largest jitter taken (ms), `fakePing: true` answers the game's own ping requests at once.

## Bloodmoon TERA copy

This is ballzyxx's copy of **ping** for the Bloodmoon TERA server.
Original mod by TERA Private Mods (https://gitlab.com/tera-private-mods/ping).
Changed here: bug fixes made on 2026-12-15 (see the commit history): the measuring no longer stops when another mod blocks a ping answer, the `ping` command is removed when the mod unloads, no "NaN" before the first measurement, no rude chat line.
The original has no license file.
Toolbox updates this mod from this repo.
