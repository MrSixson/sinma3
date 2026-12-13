# Deployment notice

This project is being migrated to Cloudflare Workers + Pages.

Do not use the legacy Node/SQLite deployment instructions for this branch. The previous SQLite database and test video files were removed from the Git history and are not migrated to Cloudflare D1.

Current deployment instructions are maintained in [../cloudflare/DEPLOY.md](../cloudflare/DEPLOY.md).

## Current architecture
- Frontend: Cloudflare Pages, built from `class3stream` using `npm run build` and output directory `dist`.
- API: Cloudflare Worker `sinma3-school-cinema`.
- Database: Cloudflare D1 `sinma3-school-cinema`.
- Video files: externally hosted HTTPS URLs. Direct file upload is not enabled in this free-first deployment.
- No R2 or Cloudflare Stream dependency.

Do not publish real student information until the Pages frontend has been deployed and the authentication, messaging, and video workflows have passed acceptance testing.
