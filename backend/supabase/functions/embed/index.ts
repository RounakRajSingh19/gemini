// embed: batch text embedding via Gemini. API key stays server-side.
import { corsHeaders } from '../_shared/cors.ts';

interface EmbedRequest {
  texts: string[];
}

interface GeminiEmbedResponse {
  embedding?: { values: number[] };
}

const GEMINI_EMBED_MODEL = 'text-embedding-004';
const MAX_BATCH = 100;

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  try {
    const apiKey = Deno.env.get('GEMINI_API_KEY');
    if (!apiKey) {
      return new Response(
        JSON.stringify({ error: 'GEMINI_API_KEY not configured' }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { texts } = await req.json() as EmbedRequest;
    if (!Array.isArray(texts) || !texts.length || texts.length > MAX_BATCH) {
      return new Response(
        JSON.stringify({ error: `texts must be a non-empty array of at most ${MAX_BATCH} items` }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }
    if (texts.some((t) => typeof t !== 'string' || !t.trim())) {
      return new Response(
        JSON.stringify({ error: 'every text must be a non-empty string' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // BatchEmbedContents supports up to 100 requests per call
    const body = {
      requests: texts.map((t) => ({
        model: `models/${GEMINI_EMBED_MODEL}`,
        content: { parts: [{ text: t.slice(0, 8000) }] },
        taskType: 'RETRIEVAL_DOCUMENT',
      })),
    };

    const resp = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_EMBED_MODEL}:batchEmbedContents?key=${apiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    );

    if (!resp.ok) {
      const detail = await resp.text();
      return new Response(
        JSON.stringify({ error: `Gemini embed failed (${resp.status})`, detail: detail.slice(0, 500) }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const data = await resp.json();
    const embeddings: number[][] = (data.embeddings ?? []).map((e: GeminiEmbedResponse) => e.embedding?.values ?? []);
    const dimensions = embeddings[0]?.length ?? 0;

    if (!embeddings.length || !dimensions) {
      return new Response(
        JSON.stringify({ error: 'Empty embedding response from provider' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ embeddings, model: GEMINI_EMBED_MODEL, dimensions }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : 'Internal error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
