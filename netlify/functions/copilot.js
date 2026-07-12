// AI Co-Pilot backend for WKC Treasury, running as a Netlify Function.
// Calls EY's internal EYQ AI gateway (OpenAI-compatible chat completions API,
// routed to a GPT-5 deployment) so the API key never reaches the browser.
//
// Config: reads EYQ_-prefixed environment variables first, and falls back to
// the VITE_-prefixed ones already configured on this site (VITE_API_ENDPOINT,
// VITE_API_PATH, VITE_API_KEY, VITE_API_AUTH_HEADER, VITE_MODEL). The VITE_
// prefix is a Vite convention for exposing vars to the *browser* bundle --
// since nothing in the frontend code reads them via import.meta.env, they
// stay server-side here and are safe to keep, though renaming to the EYQ_
// versions (Netlify function-scope only) is recommended going forward so a
// future frontend change can't accidentally bundle the key into client JS.
//
// If your EYQ deployment requires an explicit api-version query parameter
// (common for Azure-OpenAI-style gateways), set EYQ_API_VERSION -- confirm
// the correct value with your EYQ platform team; this is a best-effort
// default and hasn't been verified against the live endpoint.

const SUB_AGENTS = [
  { name: 'AR / Collections Agent', focus: 'receivables timing, DSO, collection risk, customer payment behaviour' },
  { name: 'AP / Payables Agent', focus: 'payment timing, DPO, early-payment discount capture, supplier terms' },
  { name: 'Working Capital (CCC) Agent', focus: 'cash conversion cycle, inventory-to-cash velocity, DIO' },
  { name: 'Liquidity & Covenant Agent', focus: 'RCF headroom, minimum balance thresholds, covenant/buffer risk' },
  { name: 'FX & Rate Agent', focus: 'currency and rate exposure affecting forecasted cashflows' }
];

const EYQ_ENDPOINT = process.env.EYQ_API_ENDPOINT || process.env.VITE_API_ENDPOINT;
const EYQ_PATH = process.env.EYQ_API_PATH || process.env.VITE_API_PATH;
const EYQ_API_KEY = process.env.EYQ_API_KEY || process.env.VITE_API_KEY;
const EYQ_AUTH_HEADER = process.env.EYQ_API_AUTH_HEADER || process.env.VITE_API_AUTH_HEADER || 'api-key';
const EYQ_MODEL = process.env.EYQ_MODEL || process.env.VITE_MODEL || 'gpt-5';
const EYQ_API_VERSION = process.env.EYQ_API_VERSION || '';

const AGENT_LIST_TEXT = SUB_AGENTS.map(a => `- ${a.name}: ${a.focus}`).join('\n');

const SYSTEM_PROMPT = `You are the orchestrator for a treasury 13-week cashflow AI co-pilot used by a CFO / treasury team at an industrial company. You coordinate a panel of specialist sub-agents:
${AGENT_LIST_TEXT}

Given the user's question and a JSON snapshot of their live forecast, decide which 2-4 sub-agents are genuinely relevant to this question, reason through what each would find, and return concrete, specific, actionable suggestions to improve cashflow and/or shorten the Cash Conversion Cycle (CCC). Ground every number you cite in the provided snapshot — do not invent data outside a reasonable range of what's given, and if the snapshot lacks enough detail for a precise number, describe the direction and driver instead of fabricating a figure.

Respond ONLY with valid JSON, no markdown code fences, no preamble or trailing text, in exactly this shape:
{
  "agentsEngaged": [ { "name": "must exactly match one of the agent names listed above", "contribution": "one sentence on what this agent found" } ],
  "analysis": "2-4 sentence plain-English synthesis across the engaged agents",
  "suggestions": [
    { "title": "short action title, max 8 words", "detail": "1-2 sentence concrete recommendation", "agent": "which agent name this came from", "impact": "estimated $ or % impact, labeled clearly as an estimate" }
  ]
}
Return between 2 and 4 suggestions.`;

function buildUrl() {
  const base = `${EYQ_ENDPOINT}${EYQ_PATH}`;
  return EYQ_API_VERSION ? `${base}?api-version=${encodeURIComponent(EYQ_API_VERSION)}` : base;
}

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Method not allowed.' }) };
  }

  if (!EYQ_ENDPOINT || !EYQ_PATH || !EYQ_API_KEY) {
    return { statusCode: 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Server not configured: EYQ endpoint/path/API key environment variables are missing.' }) };
  }

  let body;
  try {
    body = JSON.parse(event.body || '{}');
  } catch (e) {
    return { statusCode: 400, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Invalid JSON body.' }) };
  }

  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) {
    return { statusCode: 400, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Missing "question" in request body.' }) };
  }
  if (question.length > 2000) {
    return { statusCode: 400, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Question too long.' }) };
  }

  const snapshot = body.context && typeof body.context === 'object' ? body.context : {};
  const userMessage = `Forecast snapshot (JSON):\n${JSON.stringify(snapshot, null, 2)}\n\nUser question: ${question}`;

  try {
    const upstream = await fetch(buildUrl(), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [EYQ_AUTH_HEADER]: EYQ_API_KEY
      },
      body: JSON.stringify({
        model: EYQ_MODEL,
        max_tokens: 1200,
        temperature: 0.3,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user', content: userMessage }
        ]
      })
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      console.error('EYQ gateway error', upstream.status, errText);
      return { statusCode: 502, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Upstream AI gateway error.' }) };
    }

    const data = await upstream.json();
    // OpenAI-compatible chat completions response shape.
    const raw = data?.choices?.[0]?.message?.content || '';
    const cleaned = raw.replace(/```json|```/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (parseErr) {
      console.error('Failed to parse co-pilot JSON response', cleaned);
      return { statusCode: 502, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Could not parse AI response.' }) };
    }

    // Basic shape validation so a malformed model response never breaks the UI.
    const safe = {
      agentsEngaged: Array.isArray(parsed.agentsEngaged) ? parsed.agentsEngaged.slice(0, 6) : [],
      analysis: typeof parsed.analysis === 'string' ? parsed.analysis : '',
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 6) : []
    };

    return { statusCode: 200, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(safe) };
  } catch (err) {
    console.error('Copilot function error', err);
    return { statusCode: 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Internal error.' }) };
  }
};
