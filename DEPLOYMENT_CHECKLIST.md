# Render deployment checklist

- [ ] Use one Render Web Service, not a separate static frontend service.
- [ ] Select the free plan and Node.js 22.x runtime.
- [ ] Build with `npm ci && npm run build`.
- [ ] Start with `npm start`.
- [ ] Configure `NODE_ENV`, `JWT_SECRET` (at least 32 characters), and the exact `FRONTEND_URL`.
- [ ] Keep `SEED_DEMO_DATA` unset/false unless demo records are intentionally wanted.
- [ ] If demo seeding is enabled, configure the citizen, NGO, and authority demo-password variables; the administrator password is optional.
- [ ] Set the service health check to `/api/health`.
- [ ] Confirm the SPA, APIs, map tiles, uploads, safe routes, and PDF downloads work from the single service origin.
- [ ] Confirm that only `FRONTEND_URL` is allowed for CORS.
- [ ] Do not commit `.env`, passwords, or API keys.
- [ ] Warn users that the free service filesystem is ephemeral: SQLite data and uploaded files can be lost on restart or redeploy.

No Render service or account was created as part of this preparation.
