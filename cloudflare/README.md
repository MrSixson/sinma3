# Cloudflare migration

This folder is the staged Cloudflare Workers migration for the existing Express + SQLite application.

## Resources

- Worker: `sinma3-school-cinema` (configuration only; not deployed yet)
- D1 database: `sinma3-school-cinema`
- D1 database ID: `91d2cce9-560d-424b-8cee-7cf10f41fec0`
- D1 jurisdiction: EU
- Primary region: EEUR
- R2: not enabled; no subscription or payment method was added.

## Current status

- D1 database was created and the tables/indexes were initialized.
- The D1 schema mirrors the current SQLite tables for users, videos, likes, and private chat.
- The Worker entrypoint currently exposes a database health check only.
- Existing Express routes, cookie sessions, WebSocket chat, and filesystem uploads are not yet migrated.
- The frontend is configured as Workers Static Assets and must be built before deployment.

## Migration constraints

The current Node.js server uses Express, `node:sqlite`, local filesystem writes, `ffprobe`, and the `ws` package. These cannot be deployed unchanged as a normal Workers application. Migrate each API route to the Workers request model and D1 prepared statements. Replace WebSocket chat with a supported realtime design or a carefully designed polling fallback. Do not copy production data until the public-repository database exposure has been reviewed and the user confirms which data must be retained.

Video uploads remain intentionally disabled in this Cloudflare stage because R2 requires account billing activation. Do not enable a paid service or configure a card without explicit user approval.
