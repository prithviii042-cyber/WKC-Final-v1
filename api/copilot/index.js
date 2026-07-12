// AI Co-Pilot backend for WKC Treasury.
// Runs server-side on Azure Functions so the Anthropic API key never reaches the browser.
// Configure the ANTHROPIC_API_KEY app setting on your Azure Static Web App (or in
// api/local.settings.json for local dev — that file is gitignored, never commit it).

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

module.exports = async function (context, req) {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) {
    context.res = { status: 500, headers: { 'Content-Type': 'application/json' }, body: { error: 'Server not configured: ANTHROPIC_API_KEY app setting is missing.' } };
    return;
  }

  const body = req.body || {};
  const question = typeof body.question === 'string' ? body.question.trim() : '';
  if (!question) {
    context.res = { status: 400, headers: { 'Content-Type': 'application/json' }, body: { error: 'Missing "question" in request body.' } };
    return;
  }
  if (question.length > 2000) {
    context.res = { status: 400, headers: { 'Content-Type': 'application/json' }, body: { error: 'Question too long.' } };
    return;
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
      context.log.error('Anthropic API error', upstream.status, errText);
      context.res = { status: 502, headers: { 'Content-Type': 'application/json' }, body: { error: 'Upstream AI service error.' } };
      return;
    }

    const data = await upstream.json();
    const textBlock = Array.isArray(data.content) ? data.content.find(b => b.type === 'text') : null;
    const raw = textBlock ? textBlock.text : '';
    const cleaned = raw.replace(/```json|```/g, '').trim();

    let parsed;
    try {
      parsed = JSON.parse(cleaned);
    } catch (parseErr) {
      context.log.error('Failed to parse co-pilot JSON response', cleaned);
      context.res = { status: 502, headers: { 'Content-Type': 'application/json' }, body: { error: 'Could not parse AI response.' } };
      return;
    }

    // Basic shape validation so a malformed model response never breaks the UI.
    const safe = {
      agentsEngaged: Array.isArray(parsed.agentsEngaged) ? parsed.agentsEngaged.slice(0, 6) : [],
      analysis: typeof parsed.analysis === 'string' ? parsed.analysis : '',
      suggestions: Array.isArray(parsed.suggestions) ? parsed.suggestions.slice(0, 6) : []
    };

    context.res = { status: 200, headers: { 'Content-Type': 'application/json' }, body: safe };
  } catch (err) {
    context.log.error('Copilot function error', err);
    context.res = { status: 500, headers: { 'Content-Type': 'application/json' }, body: { error: 'Internal error.' } };
  }
};
