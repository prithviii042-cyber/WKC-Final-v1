// AI Co-Pilot backend for WKC Treasury, running as a Netlify Function.
// This keeps the Anthropic API key server-side — it never reaches the browser.
// Configure the ANTHROPIC_API_KEY environment variable in Netlify:
// Site configuration -> Environment variables. For local dev with the
// Netlify CLI, put it in a .env file at the repo root (gitignored).

const SUB_AGENTS = [
  { name: 'AR / Collections Agent', focus: 'receivables timing, DSO, collection risk, customer payment behaviour' },
  { name: 'AP / Payables Agent', focus: 'payment timing, DPO, early-payment discount capture, supplier terms' },
  { name: 'Working Capital (CCC) Agent', focus: 'cash conversion cycle, inventory-to-cash velocity, DIO' },
  { name: 'Liquidity & Covenant Agent', focus: 'RCF headroom, minimum balance thresholds, covenant/buffer risk' },
  { name: 'FX & Rate Agent', focus: 'currency and rate exposure affecting forecasted cashflows' }
];

const MODEL = process.env.CLAUDE_MODEL || 'claude-sonnet-5';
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

exports.handler = async (event) => {
  if (event.httpMethod !== 'POST') {
    return { statusCode: 405, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Method not allowed.' }) };
  }

  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    return { statusCode: 500, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Server not configured: ANTHROPIC_API_KEY environment variable is missing.' }) };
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
    const upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1200,
        system: SYSTEM_PROMPT,
        messages: [{ role: 'user', content: userMessage }]
      })
    });

    if (!upstream.ok) {
      const errText = await upstream.text();
      console.error('Anthropic API error', upstream.status, errText);
      return { statusCode: 502, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: 'Upstream AI service error.' }) };
    }

    const data = await upstream.json();
    const textBlock = Array.isArray(data.content) ? data.content.find(b => b.type === 'text') : null;
    const raw = textBlock ? textBlock.text : '';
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
