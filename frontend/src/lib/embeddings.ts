// Embedding client. Calls the backend /api/embed proxy (which keeps GEMINI_API_KEY
// strictly on the server) or the deployed Supabase "embed" Edge Function.
import { supabase } from './supabase';

export interface EmbedResult {
  embeddings: number[][];
  model: string;
  dimensions: number;
}

export async function embedTexts(
  texts: string[],
  onBatch?: (done: number, total: number) => void
): Promise<EmbedResult> {
  if (!texts.length) return { embeddings: [], model: '', dimensions: 0 };

  const BATCH = 64;
  const embeddings: number[][] = [];
  let model = '';
  let dimensions = 0;

  for (let i = 0; i < texts.length; i += BATCH) {
    const batch = texts.slice(i, i + BATCH);

    // 1. Call local backend /api/embed (proxied to server-side ai-proxy)
    try {
      const resp = await fetch('/api/embed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ texts: batch }),
      });
      if (resp.ok) {
        const data = await resp.json();
        model = data.model ?? model;
        dimensions = data.dimensions ?? dimensions;
        for (const emb of data.embeddings ?? []) {
          if (!Array.isArray(emb)) throw new Error('Malformed embedding response');
          embeddings.push(emb);
        }
        onBatch?.(Math.min(i + BATCH, texts.length), texts.length);
        continue;
      }
    } catch {
      // Fall through to Supabase Edge Function
    }

    // 2. Fallback to deployed Supabase Edge Function
    const { data, error } = await supabase.functions.invoke('embed', {
      body: { texts: batch },
    });
    if (!error && data?.embeddings) {
      model = data.model ?? model;
      dimensions = data.dimensions ?? dimensions;
      for (const emb of data.embeddings) {
        if (!Array.isArray(emb)) throw new Error('Malformed embedding response');
        embeddings.push(emb);
      }
      onBatch?.(Math.min(i + BATCH, texts.length), texts.length);
      continue;
    }

    throw new Error(error?.message ?? 'Embedding backend unavailable');
  }

  if (dimensions && embeddings.some((e) => e.length !== dimensions)) {
    throw new Error('Embedding dimension mismatch within batch');
  }

  return { embeddings, model, dimensions };
}

export async function embedQuery(text: string): Promise<number[]> {
  const { embeddings } = await embedTexts([text]);
  return embeddings[0];
}
