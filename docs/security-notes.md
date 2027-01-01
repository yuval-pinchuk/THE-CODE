# Security notes

## Ephemeral flag is client-supplied

Account bootstrap accepts `ephemeral` from the client (`Boolean(body.ephemeral)`).
The server stores that bit only when the account is created. It does not derive
`ephemeral` from `browser_kind`. A client can mark itself ephemeral and later
lose its handle after the 72-hour idle release. This note documents the current
behavior; it is not a server-side fix.

## Socket limits and local smoke

Production socket connection and event limits key off `Fly-Client-IP` (same
helper as the HTTP limiters). Loopback peers (`127.0.0.1` / `::1`) skip those
socket limits so local smoke, `qa-release`, and `match-smoke` can open many
sockets from one process. HTTP invite/handle/gift limits still apply on loopback.
