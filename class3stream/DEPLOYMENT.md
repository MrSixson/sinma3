# Deployment and persistent data

## Runtime

- Use Node.js 24 or newer.
- Install dependencies with `npm install` (or `npm ci` when a package-lock.json is present).
- Build the frontend with `npm run build`.
- Start the combined API and web server with `npm start`.
- Set `NODE_ENV=production`, `SESSION_SECRET`, `ADMIN_USERNAME`, and `ADMIN_PASSWORD`.

## Persistent database and video storage

The server stores SQLite and uploaded media under `DATA_DIR`. The directory must be on a persistent disk/volume supplied by the hosting provider, not an ephemeral deployment filesystem.

For the first deployment, create the persistent directory and point `DATA_DIR` to it. If you need to preserve an existing database, stop the old server and copy the complete existing `data` directory (database plus uploads) into the persistent volume before starting the new deployment. Do not copy a live SQLite database while the server is writing to it.

SQLite uses WAL mode. Run one application instance against a local persistent disk; do not put this SQLite database on a shared network filesystem or mount the same database read-write from multiple app instances. Back up the entire data directory regularly, including uploaded videos and cover images.

Video uploads are limited to 250 MB per file. Cover images are limited to 10 MB. The server requires writable storage for `DATA_DIR`.

## Secrets

Never commit `.env`, production passwords, session secrets, or live database files. Use the hosting provider's secret/environment-variable settings. Keep `SESSION_SECRET` stable between restarts; changing it invalidates existing sessions. Set a strong unique admin password before the first production start.

## Domain and availability

Use a hosting provider that permits this educational video service, configure the domain's DNS records correctly, enable HTTPS with a valid certificate, and keep the domain registration and hosting account in good standing. No hosting or DNS configuration can guarantee that a domain will never be blocked by a third party or network operator.

## Important repository cleanup

The repository currently contains a SQLite database and its WAL sidecar under `data/`. Adding `.gitignore` does not remove files already tracked by Git. Back up any data that must be retained, then remove runtime database files from Git and rotate credentials if real user records were ever stored in that public repository. Removing a file from the latest commit does not erase it from older Git history.
