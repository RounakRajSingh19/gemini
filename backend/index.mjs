import http from 'node:http';
import { ENV } from './env.mjs';
import { EMBED_MODEL, embedAll, WORKING_CHAT_MODELS } from '../ai-rag/gemini.mjs';
import { answerRagQuestion, ingestSourceChunks, ingestUrlOnBackend } from '../ai-rag/rag.mjs';

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  });
  res.end(JSON.stringify(payload));
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > 25 * 1024 * 1024) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve(text ? JSON.parse(text) : {});
      } catch (e) {
        reject(e);
      }
    });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    });
    res.end();
    return;
  }

  const urlPath = (req.url || '').split('?')[0];

  try {
    if (req.method === 'GET' && urlPath === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        gemini_configured: Boolean(ENV.GEMINI_API_KEY),
        supabase_configured: Boolean(ENV.SUPABASE_URL && ENV.SUPABASE_ANON_KEY),
        embed_model: EMBED_MODEL,
        chat_models: WORKING_CHAT_MODELS,
      });
    }

    if (req.method === 'POST' && urlPath === '/api/embed') {
      const { texts } = await readJsonBody(req);
      if (!Array.isArray(texts) || !texts.length) {
        return sendJson(res, 400, { error: 'texts must be a non-empty array' });
      }
      const embeddings = await embedAll(texts);
      return sendJson(res, 200, {
        embeddings,
        model: EMBED_MODEL,
        dimensions: embeddings[0]?.length ?? 0,
      });
    }

    if (req.method === 'POST' && urlPath === '/api/ingest') {
      const body = await readJsonBody(req);
      const result = await ingestSourceChunks(body);
      return sendJson(res, 200, result);
    }

    if (req.method === 'POST' && urlPath === '/api/ingest-url') {
      const body = await readJsonBody(req);
      const result = await ingestUrlOnBackend(body);
      return sendJson(res, 200, result);
    }

    if (req.method === 'POST' && urlPath === '/api/rag/chat') {
      const body = await readJsonBody(req);
      const kb_ids = Array.isArray(body.kb_ids)
        ? body.kb_ids
        : body.kb_id
        ? [body.kb_id]
        : [];
      const result = await answerRagQuestion({
        kb_ids,
        question: body.question,
        retrieval_mode: body.retrieval_mode,
        history: body.history,
      });
      return sendJson(res, 200, result);
    }

    return sendJson(res, 404, { error: 'Not found' });
  } catch (err) {
    return sendJson(res, 500, {
      error: err instanceof Error ? err.message : 'Internal server error',
    });
  }
});

server.listen(ENV.PORT, '127.0.0.1', () => {
  console.log(
    `[backend] Listening on http://127.0.0.1:${ENV.PORT} (Gemini: ${ENV.GEMINI_API_KEY ? 'ok' : 'missing'}, Supabase: ${ENV.SUPABASE_URL ? 'ok' : 'missing'})`
  );
});
