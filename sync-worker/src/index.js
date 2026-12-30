const MAX_PAYLOAD_BYTES = 15 * 1024 * 1024;
const TTL_SECONDS = 86400; // 24 hours
const RATE_LIMIT_WINDOW_SECONDS = 600; // 10 minutes
const RATE_LIMIT_MAX_MISSES = 20;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...CORS_HEADERS
    }
  });
}

function generateSixDigitCode() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}

function isValidCode(code) {
  return /^\d{4,8}$/.test(code);
}

async function readTextWithLimit(request, maxBytes) {
  const clHeader = request.headers.get('content-length');
  if (clHeader !== null) {
    const cl = Number(clHeader);
    if (Number.isFinite(cl) && cl > maxBytes) {
      return { tooLarge: true, text: '' };
    }
  }
  const buf = await request.arrayBuffer();
  if (buf.byteLength > maxBytes) {
    return { tooLarge: true, text: '' };
  }
  const text = new TextDecoder().decode(buf);
  return { tooLarge: false, text };
}

export default {
  async fetch(request, env) {
    try {
      if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
      }

      const url = new URL(request.url);
      const path = url.pathname.replace(/\/+$/, '') || '/';

      if (request.method === 'GET' && path === '/health') {
        return jsonResponse({
          ok: true,
          service: 'taian-elevator-sync',
          version: '1.0.0'
        });
      }

      if (request.method === 'POST' && path === '/api/sync') {
        const { tooLarge, text } = await readTextWithLimit(request, MAX_PAYLOAD_BYTES);
        if (tooLarge) {
          return jsonResponse({ ok: false, error: '数据超过 15MB 限制' }, 413);
        }

        let body;
        try {
          body = JSON.parse(text);
        } catch {
          return jsonResponse({ ok: false, error: '请求体不是有效 JSON' }, 400);
        }

        const kind = body && body.kind;
        const payload = body && body.payload;
        if (kind !== 'presync' && kind !== 'return') {
          return jsonResponse({ ok: false, error: 'kind 仅支持 presync 或 return' }, 400);
        }
        if (!payload || typeof payload !== 'object' || !Array.isArray(payload.records)) {
          return jsonResponse({ ok: false, error: 'payload 必须包含 records 数组' }, 400);
        }

        let code = '';
        for (let i = 0; i < 10; i++) {
          const candidate = generateSixDigitCode();
          const existing = await env.SYNC_KV.get(`code:${candidate}`);
          if (!existing) {
            code = candidate;
            break;
          }
        }
        if (!code) {
          return jsonResponse({ ok: false, error: '生成取件码繁忙，请重试' }, 503);
        }

        const now = Date.now();
        const createdAt = new Date(now).toISOString();
        const expiresAt = new Date(now + TTL_SECONDS * 1000).toISOString();
        const stored = {
          ok: true,
          code,
          kind,
          count: payload.records.length,
          createdAt,
          expiresAt,
          payload
        };

        await env.SYNC_KV.put(`code:${code}`, JSON.stringify(stored), {
          expirationTtl: TTL_SECONDS
        });

        console.log(JSON.stringify({ event: 'sync_create', kind, count: stored.count, codeLen: code.length }));
        return jsonResponse({
          ok: true,
          code,
          kind,
          count: stored.count,
          expiresInSeconds: TTL_SECONDS,
          expiresAt
        });
      }

      const match = path.match(/^\/api\/sync\/([^/]+)$/);
      if (match) {
        const code = decodeURIComponent(match[1]).replace(/\s+/g, '');
        if (!isValidCode(code)) {
          return jsonResponse({ ok: false, error: '取件码格式不正确（请输入 6 位数字）' }, 400);
        }

        if (request.method === 'GET') {
          const ip = request.headers.get('cf-connecting-ip') || 'unknown';
          const rlKey = `rl:${ip}`;
          const rawMisses = await env.SYNC_KV.get(rlKey);
          const misses = rawMisses ? parseInt(rawMisses, 10) || 0 : 0;
          if (misses >= RATE_LIMIT_MAX_MISSES) {
            return jsonResponse({ ok: false, error: '尝试次数过多，请10分钟后再试' }, 429);
          }

          const raw = await env.SYNC_KV.get(`code:${code}`);
          if (!raw) {
            await env.SYNC_KV.put(rlKey, String(misses + 1), {
              expirationTtl: RATE_LIMIT_WINDOW_SECONDS
            });
            return jsonResponse({ ok: false, error: '取件码不存在或已过期（24小时自动清除）' }, 404);
          }

          console.log(JSON.stringify({ event: 'sync_read', hit: true }));
          return new Response(raw, {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              ...CORS_HEADERS
            }
          });
        }

        if (request.method === 'DELETE') {
          await env.SYNC_KV.delete(`code:${code}`);
          console.log(JSON.stringify({ event: 'sync_delete' }));
          return jsonResponse({ ok: true });
        }
      }

      return jsonResponse({ ok: false, error: 'Not Found' }, 404);
    } catch (err) {
      console.error(JSON.stringify({
        event: 'sync_error',
        message: err && err.message ? err.message : String(err)
      }));
      return jsonResponse({ ok: false, error: '服务器内部错误，请稍后重试' }, 500);
    }
  }
};
