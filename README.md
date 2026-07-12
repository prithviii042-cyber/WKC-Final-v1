# WKC-Final-v1

## AI Co-Pilot

The app includes an AI Co-Pilot (bottom-right ✦ button) for cashflow and Cash Conversion Cycle (CCC) strategy. Ask it a question, and it engages relevant specialist sub-agents (AR/Collections, AP/Payables, Working Capital/CCC, Liquidity & Covenant, FX & Rate) shown as a trace above each response. Each suggestion has **Agree** / **Disagree** buttons — Agree sends it to the **Action Panel** (third nav tab) as a tracked action you can move through Pending → In Progress → Done.

The co-pilot calls the real Claude API through a server-side Netlify Function (`/api/copilot`, proxied to `netlify/functions/copilot.js`) so the API key is never exposed to the browser.

### Setup

1. **Local dev**: copy `.env.example` to `.env` and fill in your `ANTHROPIC_API_KEY`. This file is gitignored — never commit it. Run `netlify dev` (Netlify CLI) instead of `npm run dev` so `/api/copilot` is served locally alongside the Vite app.
2. **Production (Netlify)**: in the Netlify dashboard, go to your site → *Site configuration* → *Environment variables*, and add:
   - `ANTHROPIC_API_KEY` — your Anthropic API key
   - `CLAUDE_MODEL` — optional, defaults to `claude-sonnet-5`

`netlify.toml` at the repo root defines the build command, the Netlify Functions directory, and a redirect so the frontend's `/api/copilot` calls route to the actual function. No key ever needs to be committed to this repo or pasted into the frontend code.
