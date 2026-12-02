import { ENV } from '../backend/env.mjs';

export const EMBED_MODEL = 'gemini-embedding-001';
export const WORKING_CHAT_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.5-pro'];

export async function embedBatch(texts, taskType = 'RETRIEVAL_DOCUMENT') {
  if (!ENV.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY not configured on backend');
  if (!texts.length) return [];

  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${EMBED_MODEL}:batchEmbedContents?key=${encodeURIComponent(ENV.GEMINI_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(30000),
      body: JSON.stringify({
        requests: texts.map((t) => ({
          model: `models/${EMBED_MODEL}`,
          content: { parts: [{ text: String(t).slice(0, 8000) }] },
          taskType,
          outputDimensionality: 768,
        })),
      }),
    }
  );

  if (!resp.ok) {
    const detail = await resp.text();
    throw new Error(`Gemini embed failed (${resp.status}): ${detail.slice(0, 250)}`);
  }

  const data = await resp.json();
  return (data.embeddings ?? []).map((e) => e.values ?? e.embedding?.values ?? []);
}

export async function embedAll(texts, taskType = 'RETRIEVAL_DOCUMENT') {
  const out = [];
  const BATCH = 64;
  for (let i = 0; i < texts.length; i += BATCH) {
    const vecs = await embedBatch(texts.slice(i, i + BATCH), taskType);
    out.push(...vecs);
  }
  return out;
}

export async function generateAnswer(prompt) {
  if (!ENV.GEMINI_API_KEY) throw new Error('GEMINI_API_KEY not configured on backend');

  let lastErr = '';
  for (const modelId of WORKING_CHAT_MODELS) {
    try {
      const resp = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(ENV.GEMINI_API_KEY)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: AbortSignal.timeout(25000),
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 8192 },
          }),
        }
      );
      if (resp.ok) {
        const data = await resp.json();
        const answer =
          data?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ??
          'No response generated.';
        return { answer, model_used: modelId };
      }
      lastErr = await resp.text();
      if (resp.status !== 503 && resp.status !== 429) {
        throw new Error(`Gemini error (${resp.status}): ${lastErr.slice(0, 200)}`);
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }
  throw new Error(`Gemini models temporarily unavailable: ${lastErr.slice(0, 200)}`);
}
