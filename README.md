# Bounder of the Keep

A bouncy-ball platformer set in a stone castle. Roll a red ball through three levels, collect every golden ring to raise the portcullis, and post your score to the hall.

- Frontend: Vite + React, drawn on a canvas. The HUD uses the HTML-in-Canvas API where the browser supports it and falls back to an overlay elsewhere.
- Backend: Convex, with Convex Auth (username + passkey), the aggregate component for the leaderboard, and the static hosting component for the site itself.

## Develop

```bash
npm install
npx convex dev      # terminal 1
npm run dev         # terminal 2
```

For local passkeys, set `PASSKEY_RP_ID=localhost` and `PASSKEY_ORIGIN=http://localhost:5173` on your dev deployment.

## Deploy

```bash
npm run deploy
```

This builds the frontend, pushes the Convex backend and uploads `dist/` to `https://<deployment>.convex.site`.

Keep `.env*` files out of git: they are ignored by `.gitignore`.
