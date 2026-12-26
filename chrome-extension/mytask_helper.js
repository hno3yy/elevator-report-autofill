(function () {
  'use strict';
  if (window !== window.top) return;

  const BAR_ID = 'taian-mytask-presync-bar';
  let collapsed = false;
  let lastState = { isMyTask: false, selectedCount: 0, totalCount: 0, source: 'none' };
  let barEl = null;

  function queryTasks(timeoutMs = 700) {
    return new Promise((resolve) => {
      const reqId = `mt_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        resolve(null);
      }, timeoutMs);
      function onMsg(event) {
        if (event.source !== window) return;
        const d = event.data;
        if (!d || d.source !== 'taian-mytask-bridge' || d.reqId !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(d.ok ? d.detail : null);
      }
      window.addEventListener('message', onMsg);
      window.postMessage({ source: 'taian-mytask-helper', action: 'inspectTasks', reqId }, '*');
    });
  }

  function downloadJson(obj, filename) {
    const text = JSON.stringify(obj, null, 2);
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function buildPresyncPackage(rows) {
    const flowMeta = {};
    const unitMeta = {};
    const normalized = rows
      .filter((r) => r && (r.declareSeCode || r.declareSeListId))
      .map((r) => {
        const flowNo = r.flowNo || (r.declareSeCode && r.declareSeCode.length >= 12 ? r.declareSeCode.slice(0, -3) : '');
        const taskSeq = r.taskSeq || (r.declareSeCode && r.declareSeCode.length >= 12 ? r.declareSeCode.slice(-3) : '');
        if (flowNo && !flowMeta[flowNo]) {
          flowMeta[flowNo] = {
            flowNo,
            companyName: r.companyName || '',
            contactName: r.contactName || '',
            contactPhone: r.contactPhone || ''
          };
        }
        if (r.companyName && !unitMeta[r.companyName]) {
          unitMeta[r.companyName] = {
            contactName: r.contactName || '',
            contactPhone: r.contactPhone || ''
          };
        }
        return {
          declareSeListId: r.declareSeListId || '',
          declareSeCode: r.declareSeCode || '',
          flowNo,
          taskSeq,
          projectName: r.companyName || '',
          unitNo: r.unitNo || '',
          installAddress: r.installAddress || '',
          unitLabel: r.unitNo
            ? (taskSeq ? `${r.unitNo} (#${taskSeq})` : r.unitNo)
            : (taskSeq ? `#${taskSeq}` : (r.productNo || r.certNo || '')),
          deviceId: r.declareSeCode || r.certNo || r.productNo || '',
          regCode: r.regCode || '',
          certNo: r.certNo || '',
          productNo: r.productNo || '',
          deviceType: r.deviceType || '',
          model: r.model || '',
          paramView: r.paramView || '',
          testBookNum: r.testBookNum || '',
          taskNodeName: r.taskNodeName || '',
          checked: false
        };
      });

    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const filename = `待检任务包_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}.json`;

    return {
      filename,
      payload: {
        schemaVersion: 3,
        type: 'presync_tasks',
        exportedAt: now.toISOString(),
        count: normalized.length,
        flowMeta,
        unitMeta,
        records: normalized
      }
    };
  }

  function ensureBar() {
    if (barEl && document.body.contains(barEl)) return barEl;
    barEl = document.createElement('div');
    barEl.id = BAR_ID;
    barEl.style.cssText = [
      'position:fixed',
      'right:16px',
      'bottom:18px',
      'z-index:2147482000',
      'background:#0f172a',
      'color:#fff',
      'border-radius:12px',
      'box-shadow:0 8px 26px rgba(15,23,42,0.34)',
      'font:12px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
      'padding:9px 11px',
      'display:none',
      'flex-direction:column',
      'gap:7px',
      'min-width:250px'
    ].join(';');

    barEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <span style="font-weight:700;font-size:12px;color:#5eead4;">电梯助手 · 待办预同步</span>
        <button type="button" id="ta-mt-toggle" style="border:1px solid #475569;background:#1e293b;color:#e2e8f0;border-radius:5px;padding:1px 6px;font-size:11px;cursor:pointer;">收起</button>
      </div>
      <div id="ta-mt-body" style="display:flex;flex-direction:column;gap:6px;">
        <div id="ta-mt-count" style="color:#cbd5e1;font-size:11px;">检测任务列表中...</div>
        <div style="display:flex;gap:6px;">
          <button type="button" id="ta-mt-export-sel" style="flex:1.2;border:0;border-radius:7px;padding:6px 8px;background:#0d9488;color:#fff;font-weight:700;font-size:12px;cursor:pointer;">导出勾选任务</button>
          <button type="button" id="ta-mt-export-all" style="flex:1;border:1px solid #475569;border-radius:7px;padding:6px 8px;background:#1e293b;color:#fff;font-weight:600;font-size:11px;cursor:pointer;">导出本页全部</button>
        </div>
        <div id="ta-mt-msg" style="color:#93c5fd;font-size:11px;display:none;"></div>
      </div>
    `;
    document.body.appendChild(barEl);

    const showMsg = (txt, isErr = false) => {
      const m = barEl.querySelector('#ta-mt-msg');
      m.style.display = 'block';
      m.style.color = isErr ? '#fca5a5' : '#86efac';
      m.textContent = txt;
    };

    barEl.querySelector('#ta-mt-toggle').addEventListener('click', () => {
      collapsed = !collapsed;
      barEl.querySelector('#ta-mt-body').style.display = collapsed ? 'none' : 'flex';
      barEl.querySelector('#ta-mt-toggle').textContent = collapsed ? '展开' : '收起';
      barEl.style.minWidth = collapsed ? 'auto' : '250px';
    });

    barEl.querySelector('#ta-mt-export-sel').addEventListener('click', async () => {
      const res = await queryTasks();
      if (!res || !res.selectedRows || !res.selectedRows.length) {
        showMsg('请先在表格左侧勾选任务，或点“导出本页全部”', true);
        return;
      }
      const pkg = buildPresyncPackage(res.selectedRows);
      downloadJson(pkg.payload, pkg.filename);
      const flows = Object.keys(pkg.payload.flowMeta).length;
      showMsg(`已导出 ${pkg.payload.count} 台（${flows} 张流转单），发到手机导入即可`);
    });

    barEl.querySelector('#ta-mt-export-all').addEventListener('click', async () => {
      const res = await queryTasks();
      if (!res || !res.allRows || !res.allRows.length) {
        showMsg('当前页未读取到任务行', true);
        return;
      }
      const pkg = buildPresyncPackage(res.allRows);
      downloadJson(pkg.payload, pkg.filename);
      const flows = Object.keys(pkg.payload.flowMeta).length;
      showMsg(`已导出本页 ${pkg.payload.count} 台（${flows} 张流转单）`);
    });

    return barEl;
  }

  async function tick() {
    const isMyTaskUrl = (location.hash || '').includes('/declare/myTask');
    if (!isMyTaskUrl) {
      if (barEl) barEl.style.display = 'none';
      return;
    }
    const res = await queryTasks();
    if (!res || !res.isMyTask) {
      if (barEl) barEl.style.display = 'none';
      return;
    }
    lastState = res;
    const el = ensureBar();
    el.style.display = 'flex';
    const srcText = res.source === 'vue' ? '' : '（简化读取）';
    el.querySelector('#ta-mt-count').textContent = `已勾选 ${res.selectedCount} 台 / 本页共 ${res.totalCount} 台${srcText}`;
  }

  let refreshTimer = null;
  function scheduleTick(event) {
    if (!(location.hash || '').includes('/declare/myTask')) return;
    if (barEl && event && event.target && barEl.contains(event.target)) return;
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(tick, 120);
  }

  document.addEventListener('click', scheduleTick, true);
  document.addEventListener('change', scheduleTick, true);
  window.addEventListener('hashchange', () => setTimeout(tick, 400));
  setInterval(tick, 1800);
  setTimeout(tick, 800);
})();
