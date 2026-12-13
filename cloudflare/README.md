# Cloudflare migration

This folder contains the staged Cloudflare Workers migration for the existing Express + SQLite application.

## Cloudflare resources

- Worker name: `sinma3-school-cinema` (not deployed)
- D1 database: `sinma3-school-cinema`
- D1 database ID: `91d2cce9-560d-424b-8cee-7cf10f41fec0`
- D1 jurisdiction: EU; primary region EEUR
- R2: not enabled. No paid plan or payment method was added.

## Implemented in this branch

- Worker API routes for health, registration, login/logout, current user, video listing/search/likes/views, admin user listing, and private chat.
- D1-backed storage for user accounts, lesson metadata, likes, and messages.
- HMAC-signed, HttpOnly, Secure, SameSite=Lax session cookie with a seven-day expiry.
- PBKDF2-SHA256 password hashes for newly created accounts.
- WebSocket chat polling fallback.
- Same-origin mutation guard requiring the frontend's `X-Requested-With: XMLHttpRequest` header.
- Static frontend build and Wrangler dry-run validation in GitHub Actions.

## Not implemented yet

- Worker deployment and production secrets.
- Video/cover upload, storage, and streaming. Worker POST/PATCH video endpoints deliberately return HTTP 503 until a storage backend is configured.
- Migration of legacy SQLite users or media. Old scrypt password hashes are not compatible with the new PBKDF2 verifier.
- Login/register rate limiting and full production security review.
- End-to-end browser tests against a deployed Worker.

The D1 database is currently empty. No student accounts or lesson content have been migrated.

## Deployment constraints

The original Node.js application uses Express, `node:sqlite`, local filesystem writes, `ffprobe`, and the `ws` package. It cannot run unchanged on Workers. The Worker API is a separate migration implementation.

Before deployment, set `SESSION_SECRET` (at least 32 characters), `ADMIN_USERNAME`, and `ADMIN_PASSWORD` (at least 12 characters) as Worker secrets. Never commit these values or send them in chat. The admin account is seeded on the first API request after secrets are configured.

Do not enable R2, Cloudflare Stream, paid billing, or a payment method without explicit approval. Do not use real student information until privacy and security checks, rate limiting, storage, and end-to-end tests are complete.
