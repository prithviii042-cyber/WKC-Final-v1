# WKC-Final-v1

## AI Co-Pilot

The app includes an AI Co-Pilot (bottom-right ✦ button) for cashflow and Cash Conversion Cycle (CCC) strategy. Ask it a question, and it engages relevant specialist sub-agents (AR/Collections, AP/Payables, Working Capital/CCC, Liquidity & Covenant, FX & Rate) shown as a trace above each response. Each suggestion has **Agree** / **Disagree** buttons — Agree sends it to the **Action Panel** (third nav tab) as a tracked action you can move through Pending → In Progress → Done.

The co-pilot calls the real Claude API through a server-side Azure Function (`/api/copilot`) so the API key is never exposed to the browser.

### Setup

1. **Local dev**: copy `api/local.settings.json.example` to `api/local.settings.json` and fill in your `ANTHROPIC_API_KEY`. This file is gitignored — never commit it. Run the Static Web Apps CLI (`swa start`) or Azure Functions Core Tools alongside `npm run dev` to serve `/api/copilot` locally.
2. **Production (Azure Static Web Apps)**: in the Azure Portal, go to your Static Web App → *Configuration* → *Application settings*, and add:
   - `ANTHROPIC_API_KEY` — your Anthropic API key
   - `CLAUDE_MODEL` — optional, defaults to `claude-sonnet-5`

No key ever needs to be committed to this repo or pasted into the frontend code.
