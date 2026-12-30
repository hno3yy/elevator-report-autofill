(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  } else {
    root.TaianSyncClient = api;
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DEFAULT_SYNC_URL = 'https://sync.yyzhao.cn';
  const STORAGE_KEY_SYNC_URL = 'taianSyncServerUrl';

  function sanitizeBaseUrl(raw) {
    const s = String(raw || '').trim().replace(/\/+$/, '');
    if (!s) return DEFAULT_SYNC_URL;
    if (!/^https?:\/\//i.test(s)) return DEFAULT_SYNC_URL;
    return s;
  }

  function storageGetLocal(keys) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.get(keys, (res) => resolve(res || {}));
          return;
        }
      } catch {}
      resolve({});
    });
  }

  function storageSetLocal(obj) {
    return new Promise((resolve) => {
      try {
        if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
          chrome.storage.local.set(obj, () => resolve());
          return;
        }
      } catch {}
      resolve();
    });
  }

  async function getSyncUrl() {
    const stored = await storageGetLocal([STORAGE_KEY_SYNC_URL]);
    return sanitizeBaseUrl(stored[STORAGE_KEY_SYNC_URL] || DEFAULT_SYNC_URL);
  }

  async function setSyncUrl(url) {
    const clean = sanitizeBaseUrl(url);
    await storageSetLocal({ [STORAGE_KEY_SYNC_URL]: clean });
    return clean;
  }

  function normalizeCode(raw) {
    return String(raw || '').replace(/\D+/g, '');
  }

  function formatCodeDisplay(code) {
    const clean = normalizeCode(code);
    if (clean.length === 6) return `${clean.slice(0, 3)} ${clean.slice(3)}`;
    return clean;
  }

  function uint8ToBase64(bytes) {
    const CHUNK = 8192;
    let binary = '';
    for (let i = 0; i < bytes.length; i += CHUNK) {
      const slice = bytes.subarray(i, Math.min(i + CHUNK, bytes.length));
      binary += String.fromCharCode.apply(null, slice);
    }
    return btoa(binary);
  }

  function base64ToUint8(b64) {
    const clean = String(b64 || '').replace(/\s+/g, '');
    const binary = atob(clean);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }

  async function gzipBytes(bytes) {
    const cs = new CompressionStream('gzip');
    const writer = cs.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const res = new Response(cs.readable);
    return new Uint8Array(await res.arrayBuffer());
  }

  async function gunzipBytes(bytes) {
    const ds = new DecompressionStream('gzip');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const res = new Response(ds.readable);
    return new Uint8Array(await res.arrayBuffer());
  }

  async function encodeCompactText(obj, headerLabel) {
    const jsonStr = JSON.stringify(obj);
    const rawBytes = new TextEncoder().encode(jsonStr);
    const label = String(headerLabel || '电梯定检数据').trim();
    if (typeof CompressionStream === 'function' && typeof Response === 'function') {
      try {
        const gz = await gzipBytes(rawBytes);
        const b64 = uint8ToBase64(gz);
        const text = `【${label}】复制整段粘贴导入\nTAIAN_GZ1:${b64}`;
        return {
          text,
          compressed: true,
          rawBytes: rawBytes.byteLength,
          encodedBytes: new TextEncoder().encode(text).byteLength
        };
      } catch {}
    }
    const text = jsonStr;
    return {
      text,
      compressed: false,
      rawBytes: rawBytes.byteLength,
      encodedBytes: rawBytes.byteLength
    };
  }

  function extractJsonSubstring(str) {
    const objStart = str.indexOf('{');
    const objEnd = str.lastIndexOf('}');
    const arrStart = str.indexOf('[');
    const arrEnd = str.lastIndexOf(']');
    if (objStart >= 0 && objEnd > objStart && (arrStart < 0 || objStart < arrStart)) {
      return str.slice(objStart, objEnd + 1);
    }
    if (arrStart >= 0 && arrEnd > arrStart) {
      return str.slice(arrStart, arrEnd + 1);
    }
    return str;
  }

  async function decodeTransferText(rawText) {
    const trimmed = String(rawText || '').trim();
    if (!trimmed) {
      throw new Error('粘贴内容为空');
    }
    const gzMatch = trimmed.match(/TAIAN_GZ1:([A-Za-z0-9+/=\r\n\s]+)/);
    if (gzMatch) {
      if (typeof DecompressionStream !== 'function' || typeof Response !== 'function') {
        throw new Error('当前浏览器不支持 gzip 解压，请改用 JSON 文件导入');
      }
      try {
        const compressed = base64ToUint8(gzMatch[1]);
        const plainBytes = await gunzipBytes(compressed);
        const jsonStr = new TextDecoder().decode(plainBytes);
        return JSON.parse(jsonStr);
      } catch (err) {
        throw new Error(`压缩文本解压失败（可能复制不完整）：${err && err.message ? err.message : err}`);
      }
    }

    try {
      return JSON.parse(trimmed);
    } catch {
      const candidate = extractJsonSubstring(trimmed);
      try {
        return JSON.parse(candidate);
      } catch {
        throw new Error('未能识别文本格式，请确认完整复制了 TAIAN_GZ1 文本或 JSON 内容');
      }
    }
  }

  async function copyText(text) {
    const content = String(text ?? '');
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(content);
        return true;
      }
    } catch {}

    const ta = document.createElement('textarea');
    ta.value = content;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    ta.remove();
    if (!ok) {
      throw new Error('自动复制失败，请手动全选复制');
    }
    return true;
  }

  async function fetchWithTimeout(url, options, timeoutMs = 15000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    } catch (err) {
      if (err && err.name === 'AbortError') {
        throw new Error('云端请求超时（15秒），请改用「复制文本」或「下载JSON」');
      }
      throw new Error('无法连接云端中转服务（如在内网环境，请改用「复制文本」或「下载JSON」）');
    } finally {
      clearTimeout(timer);
    }
  }

  async function pushToCloud(kind, payload, customUrl) {
    const baseUrl = sanitizeBaseUrl(customUrl || await getSyncUrl());
    const res = await fetchWithTimeout(`${baseUrl}/api/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, payload })
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || !data || !data.ok) {
      throw new Error((data && data.error) || `云端上传失败（HTTP ${res.status}）`);
    }
    return Object.assign({ baseUrl }, data);
  }

  async function pullFromCloud(code, customUrl) {
    const cleanCode = normalizeCode(code);
    if (!/^\d{4,8}$/.test(cleanCode)) {
      throw new Error('请输入 6 位数字取件码');
    }
    const baseUrl = sanitizeBaseUrl(customUrl || await getSyncUrl());
    const res = await fetchWithTimeout(`${baseUrl}/api/sync/${cleanCode}`, {
      method: 'GET'
    });
    let data = null;
    try { data = await res.json(); } catch {}
    if (!res.ok || !data || !data.ok) {
      throw new Error((data && data.error) || `云端拉取失败（HTTP ${res.status}）`);
    }
    return Object.assign({ baseUrl }, data);
  }

  return {
    DEFAULT_SYNC_URL,
    STORAGE_KEY_SYNC_URL,
    sanitizeBaseUrl,
    getSyncUrl,
    setSyncUrl,
    normalizeCode,
    formatCodeDisplay,
    encodeCompactText,
    decodeTransferText,
    copyText,
    pushToCloud,
    pullFromCloud
  };
});
