import { z } from 'zod';

const insightSchema = z.object({
  // Models occasionally return a few extra bullets; accept then trim.
  bullets: z.array(z.string().min(1)).min(1).max(16),
});

async function chatCompletion(system: string, user: string): Promise<string | null> {
  const provider = (process.env.AI_PROVIDER ?? 'openai').toLowerCase();

  if (provider === 'openai') {
    const key = process.env.OPENAI_API_KEY;
    if (!key) return null;
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: 0.2,
        max_tokens: 800,
        response_format: { type: 'json_object' },
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.warn('OpenAI chat completion failed', res.status, errText.slice(0, 400));
      return null;
    }
    const json = await res.json();
    return json?.choices?.[0]?.message?.content?.trim() ?? null;
  }

  if (provider === 'openrouter') {
    const key = process.env.OPENROUTER_API_KEY;
    if (!key) return null;
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000',
        'X-Title': 'Azzurro Review Insights',
      },
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL || 'deepseek/deepseek-chat',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: 0.2,
        max_tokens: 500,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.choices?.[0]?.message?.content?.trim() ?? null;
  }

  if (provider === 'groq') {
    const key = process.env.GROQ_API_KEY;
    if (!key) return null;
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || 'llama-3.1-8b-instant',
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user },
        ],
        temperature: 0.2,
        max_tokens: 500,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const json = await res.json();
    return json?.choices?.[0]?.message?.content?.trim() ?? null;
  }

  return null;
}

export async function generateAiInsightSummary(payload: {
  scope: { propertyLabel: string; dateFrom: string | null; dateTo: string | null; sampleSize: number };
  aggregates: unknown;
  evidenceIds: string[];
}): Promise<string | null> {
  const system = `You analyse Booking.com hotel reviews for Azzurro Hotels.
Return ONLY valid JSON: {"bullets":["..."]} with 3 to 6 concise bullets.
Rules: ground every claim in the provided aggregates; cite evidence review IDs when mentioning examples; never invent ratings or reviews; avoid causal claims; say when sample size is small; label uncertainty.`;

  const user = JSON.stringify(payload);
  try {
    const raw = await chatCompletion(system, user);
    if (!raw) return null;

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      console.warn('AI insight response missing JSON object', raw.slice(0, 400));
      return null;
    }
    const parsed = insightSchema.safeParse(JSON.parse(jsonMatch[0]));
    if (!parsed.success) {
      console.warn('AI insight JSON failed schema validation', parsed.error.issues);
      return null;
    }
    return parsed.data.bullets
      .slice(0, 8)
      .map((b) => `• ${b}`)
      .join('\n');
  } catch (err) {
    console.warn('AI insight generation error', err);
    return null;
  }
}

export function isAiConfigured(): boolean {
  const provider = (process.env.AI_PROVIDER ?? 'openai').toLowerCase();
  if (provider === 'openai') return Boolean(process.env.OPENAI_API_KEY?.trim());
  if (provider === 'openrouter') return Boolean(process.env.OPENROUTER_API_KEY?.trim());
  if (provider === 'groq') return Boolean(process.env.GROQ_API_KEY?.trim());
  return false;
}
