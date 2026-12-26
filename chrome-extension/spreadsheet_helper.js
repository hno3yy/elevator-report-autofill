(function () {
  'use strict';
  if (document.getElementById('taian-sheet-helper-bar')) return;

  const params = new URLSearchParams(window.location.search);
  const frameOid = params.get('frameOid') || '';
  const docId = params.get('docId') || '';
  if (frameOid !== 'chaosheng_bwqx' && frameOid !== 'report_frame_table') return;

  const isAppendix1 = frameOid === 'chaosheng_bwqx';
  const startRow = isAppendix1 ? 2 : 1; // 附表一2行表头，附表二1行表头
  const title = isAppendix1 ? '附表一' : '附表二';

  const bar = document.createElement('div');
  bar.id = 'taian-sheet-helper-bar';
  bar.style.cssText = [
    'position:fixed',
    'top:8px',
    'right:12px',
    'z-index:2147483647',
    'display:flex',
    'align-items:center',
    'gap:8px',
    'padding:6px 10px',
    'background:#0f172a',
    'color:#fff',
    'border-radius:8px',
    'box-shadow:0 6px 18px rgba(0,0,0,0.28)',
    'font:12px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif'
  ].join(';');

  const label = document.createElement('span');
  label.textContent = `电梯助手 · ${title}`;
  label.style.fontWeight = '600';

  const btnFill = document.createElement('button');
  btnFill.textContent = '一键填入数据';
  btnFill.style.cssText = 'border:0;border-radius:5px;padding:4px 9px;background:#1677ff;color:#fff;cursor:pointer;font-size:12px;';

  const btnCopy = document.createElement('button');
  btnCopy.textContent = '复制 TSV';
  btnCopy.style.cssText = 'border:1px solid #475569;border-radius:5px;padding:4px 9px;background:#1e293b;color:#fff;cursor:pointer;font-size:12px;';

  const status = document.createElement('span');
  status.style.cssText = 'color:#93c5fd;max-width:200px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';

  bar.append(label, btnFill, btnCopy, status);
  document.body.appendChild(bar);

  function toTsv(rows) {
    return (rows || []).map((r) => r.map((c) => String(c ?? '')).join('\t')).join('\n');
  }

  function loadCachedRows() {
    return new Promise((resolve) => {
      chrome.storage.local.get(['lastAppendixTables'], (res) => {
        const entry = res && res.lastAppendixTables && res.lastAppendixTables[frameOid];
        if (!entry || !Array.isArray(entry.rows)) {
          resolve({ rows: null, error: '暂无缓存数据，请先在主表生成' });
          return;
        }
        if (docId && entry.docId && String(entry.docId) !== String(docId)) {
          resolve({ rows: null, error: '缓存属于另一份报告，请在当前主表重新生成附表' });
          return;
        }
        resolve({ rows: entry.rows, error: '' });
      });
    });
  }

  async function copyTsv(rows) {
    const tsv = toTsv(rows);
    try {
      await navigator.clipboard.writeText(tsv);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = tsv;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  btnCopy.addEventListener('click', async () => {
    const { rows, error } = await loadCachedRows();
    if (!rows || rows.length === 0) {
      status.textContent = error || '暂无缓存数据，请先在主表生成';
      return;
    }
    const ok = await copyTsv(rows);
    status.textContent = ok ? `已复制 ${rows.length} 行，点选首格按 Ctrl+V` : '复制失败';
  });

  btnFill.addEventListener('click', async () => {
    const { rows, error } = await loadCachedRows();
    if (!rows || rows.length === 0) {
      status.textContent = error || '暂无缓存数据，请先在主表生成';
      return;
    }
    const reqId = `req_${Date.now()}_${Math.random()}`;
    const timer = setTimeout(async () => {
      window.removeEventListener('message', onReply);
      await copyTsv(rows);
      status.textContent = '已复制 TSV，请点选数据首格 Ctrl+V';
    }, 1000);

    function onReply(event) {
      if (event.source !== window) return;
      const d = event.data;
      if (!d || d.source !== 'taian-spreadsheet-bridge' || d.reqId !== reqId) return;
      clearTimeout(timer);
      window.removeEventListener('message', onReply);
      if (d.ok) {
        status.textContent = `已通过 ${d.method} 填入 ${rows.length} 行，请点保存`;
      } else {
        copyTsv(rows).then(() => {
          status.textContent = '未识别编辑器，已复制 TSV，请 Ctrl+V';
        });
      }
    }

    window.addEventListener('message', onReply);
    window.postMessage(
      { source: 'taian-spreadsheet-helper', action: 'fill', reqId, startRow, rows },
      '*'
    );
  });
})();
