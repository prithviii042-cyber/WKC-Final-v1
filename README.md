# WKC-Final-v1

## AI Co-Pilot

The app includes an AI Co-Pilot (bottom-right ✦ button) for cashflow and Cash Conversion Cycle (CCC) strategy. Ask it a question, and it engages relevant specialist sub-agents (AR/Collections, AP/Payables, Working Capital/CCC, Liquidity & Covenant, FX & Rate) shown as a trace above each response. Each suggestion has **Agree** / **Disagree** buttons — Agree sends it to the **Action Panel** (third nav tab) as a tracked action you can move through Pending → In Progress → Done.

The co-pilot calls **EY's internal EYQ AI gateway** (OpenAI-compatible chat completions API, routed to a GPT-5 deployment) through a server-side Netlify Function (`/api/copilot`, proxied to `netlify/functions/copilot.js`) so the API key is never exposed to the browser.

### Setup

1. **Local dev**: copy `.env.example` to `.env` and fill in your EYQ credentials. This file is gitignored — never commit it. Run `netlify dev` (Netlify CLI) instead of `npm run dev` so `/api/copilot` is served locally alongside the Vite app.
2. **Production (Netlify)**: in the Netlify dashboard, go to your site → *Site configuration* → *Environment variables*. The site already has `VITE_API_ENDPOINT` / `VITE_API_PATH` / `VITE_API_KEY` / `VITE_API_AUTH_HEADER` / `VITE_MODEL` configured, and the function will use those automatically. Recommended (not required): add function-scoped `EYQ_API_ENDPOINT`, `EYQ_API_PATH`, `EYQ_API_KEY`, `EYQ_API_AUTH_HEADER`, `EYQ_MODEL` instead — the `VITE_` prefix is meant for values that get bundled into client-side JS, which isn't the case here, but keeping secrets off `VITE_`-prefixed names avoids that risk if the frontend ever changes.
3. If your EYQ deployment needs an explicit `api-version` query parameter, set `EYQ_API_VERSION` — the current code has no default and omits it unless set. **This integration hasn't been tested against the live EYQ endpoint** (it's an internal, network-restricted service), so verify the request/response shape and any required headers with your EYQ platform team if the first live call doesn't work as expected.

`netlify.toml` at the repo root defines the build command, the Netlify Functions directory, and a redirect so the frontend's `/api/copilot` calls route to the actual function. No key ever needs to be committed to this repo or pasted into the frontend code.
