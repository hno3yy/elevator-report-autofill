(function () {
  'use strict';
  if (window !== window.top) return;

  const Rules = window.TaianElevatorRules;
  const BAR_ID = 'taian-mytask-presync-bar';
  const STORAGE_KEYS = {
    COMPANY_PROFILES: 'companyProfiles',
    FLOW_PROFILES: 'flowProfiles',
    IMPORTED_RECORDS: 'importedRecords'
  };

  let collapsed = false;
  let lastState = { isMyTask: false, selectedCount: 0, totalCount: 0, allRows: [], selectedRows: [], source: 'none' };
  let importedRecords = [];
  let flowProfiles = {};
  let companyProfiles = {};
  let barEl = null;
  let isBatchRunning = false;
  let batchCancelRequested = false;
  let userSelectedTargetKey = '';

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get(keys, (res) => resolve(res || {}));
      } else {
        resolve({});
      }
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set(obj, () => resolve());
      } else {
        resolve();
      }
    });
  }

  function callBridge(action, payload = {}, timeoutMs = 1500) {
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
        resolve(d.ok ? d.detail : { ok: false, message: (d.detail && d.detail.message) || String(d.detail || '桥接失败') });
      }
      window.addEventListener('message', onMsg);
      window.postMessage(Object.assign({ source: 'taian-mytask-helper', action, reqId }, payload), '*');
    });
  }

  function queryTasks(timeoutMs = 700) {
    return callBridge('inspectTasks', {}, timeoutMs);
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

  function findMatchedPairs(taskRows) {
    if (!Rules || !importedRecords.length || !Array.isArray(taskRows)) return [];
    const pairs = [];
    taskRows.forEach((row) => {
      const m = Rules.matchRecordDetailed(importedRecords, {
        declareSeListId: row.declareSeListId,
        declareSeCode: row.declareSeCode,
        flowNo: row.flowNo,
        companyName: row.companyName,
        regCode: row.regCode,
        certNo: row.certNo,
        productNo: row.productNo,
        unitNo: row.unitNo
      });
      if (m && m.status === 'matched' && ['task_id', 'accept_code', 'exact'].includes(m.matchType)) {
        pairs.push({ taskRow: row, record: m.record });
      }
    });
    return pairs;
  }

  function buildTargetOptions() {
    const opts = [];
    if (lastState.selectedRows && lastState.selectedRows.length > 0) {
      const pairs = findMatchedPairs(lastState.selectedRows);
      opts.push({
        key: 'selected',
        label: `已勾选任务（${pairs.length}/${lastState.selectedRows.length} 台可匹配）`,
        count: pairs.length,
        pairs
      });
    }
    const byFlow = new Map();
    (lastState.allRows || []).forEach((row) => {
      const fn = row.flowNo || '';
      if (!fn) return;
      if (!byFlow.has(fn)) byFlow.set(fn, []);
      byFlow.get(fn).push(row);
    });
    byFlow.forEach((rows, fn) => {
      const pairs = findMatchedPairs(rows);
      if (pairs.length > 0) {
        const comp = rows[0].companyName || '';
        const shortComp = comp.length > 8 ? comp.slice(0, 8) + '…' : comp;
        opts.push({
          key: `flow:${fn}`,
          label: `流转单 ${fn} · ${shortComp}（${pairs.length}/${rows.length} 台）`,
          count: pairs.length,
          pairs,
          flowNo: fn,
          companyName: comp
        });
      }
    });
    return opts;
  }

  function prefillBatchOverrideInputs(opt) {
    if (!barEl) return;
    const creditEl = barEl.querySelector('#ta-mt-credit');
    const muEl = barEl.querySelector('#ta-mt-maint-unit');
    const mpEl = barEl.querySelector('#ta-mt-maint-phone');
    if (!creditEl || !muEl || !mpEl) return;
    const flowNo = opt && opt.flowNo ? opt.flowNo : '';
    const compName = opt && opt.companyName ? opt.companyName : '';
    const fp = flowNo && flowProfiles[flowNo] ? flowProfiles[flowNo] : null;
    let cp = compName && companyProfiles[compName] ? companyProfiles[compName] : null;
    if (!cp && compName && Rules) {
      const hitKey = Object.keys(companyProfiles).find((k) => Rules.companiesMatch(k, compName));
      if (hitKey) cp = companyProfiles[hitKey];
    }
    if (document.activeElement !== creditEl && !creditEl.value) {
      creditEl.value = (fp && fp.creditCode) || (cp && cp.creditCode) || '';
    }
    if (document.activeElement !== muEl && !muEl.value) {
      muEl.value = (fp && fp.maintUnit) || (cp && cp.maintUnit) || '';
    }
    if (document.activeElement !== mpEl && !mpEl.value) {
      mpEl.value = (fp && fp.maintPhone) || (cp && cp.maintPhone) || '';
    }
  }

  function refreshBatchUi() {
    if (!barEl) return;
    const badge = barEl.querySelector('#ta-mt-pack-badge');
    const sel = barEl.querySelector('#ta-mt-target');
    const runBtn = barEl.querySelector('#ta-mt-batch-run');
    if (!badge || !sel || !runBtn) return;

    badge.textContent = importedRecords.length ? `已导 ${importedRecords.length} 台` : '未导回传包';
    badge.style.color = importedRecords.length ? '#6ee7b7' : '#94a3b8';

    const prevVal = userSelectedTargetKey || sel.value;
    const opts = buildTargetOptions();
    if (!opts.length) {
      sel.innerHTML = `<option value="">${importedRecords.length ? '本页暂无强匹配任务' : '请先导入回传包 JSON'}</option>`;
      runBtn.disabled = true;
      runBtn.textContent = '一键批量填充';
      return;
    }

    sel.innerHTML = opts
      .map((o) => `<option value="${o.key}">${o.label}</option>`)
      .join('');
    if (lastState.selectedRows && lastState.selectedRows.length > 0 && (!userSelectedTargetKey || userSelectedTargetKey === 'selected')) {
      sel.value = 'selected';
    } else if (userSelectedTargetKey && opts.some((o) => o.key === userSelectedTargetKey)) {
      sel.value = userSelectedTargetKey;
    } else if (prevVal && opts.some((o) => o.key === prevVal)) {
      sel.value = prevVal;
    } else {
      const selOpt = opts.find((o) => o.key === 'selected');
      const firstFlow = opts.find((o) => o.key.startsWith('flow:'));
      sel.value = selOpt ? selOpt.key : (firstFlow ? firstFlow.key : opts[0].key);
    }
    const chosen = opts.find((o) => o.key === sel.value) || opts[0];
    runBtn.disabled = isBatchRunning || !chosen || chosen.count === 0;
    if (!isBatchRunning) {
      runBtn.textContent = `一键批量填充（${chosen.count} 台）`;
    }
    prefillBatchOverrideInputs(chosen);
  }

  function appendLog(txt, color = '#cbd5e1') {
    if (!barEl) return;
    const box = barEl.querySelector('#ta-mt-batch-log');
    if (!box) return;
    box.style.display = 'block';
    const line = document.createElement('div');
    line.style.cssText = `color:${color};font-size:10px;line-height:1.35;margin-top:2px;word-break:break-all;`;
    line.textContent = txt;
    box.appendChild(line);
    box.scrollTop = box.scrollHeight;
  }

  function runSingleTaskInWorker(editUrl, expectedDocId, payload, timeoutReadyMs = 20000, timeoutDoneMs = 45000) {
    return new Promise((resolve) => {
      const iframe = document.createElement('iframe');
      iframe.style.cssText = 'position:fixed;left:-9999px;top:0;width:1200px;height:900px;opacity:0.01;pointer-events:none;border:0;';
      let finished = false;
      const reqId = `batch_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      let readyTimer = null;
      let doneTimer = null;

      function cleanup() {
        window.removeEventListener('message', onMsg);
        if (readyTimer) clearTimeout(readyTimer);
        if (doneTimer) clearTimeout(doneTimer);
        try { iframe.remove(); } catch {}
      }

      function finish(res) {
        if (finished) return;
        finished = true;
        cleanup();
        resolve(res);
      }

      function onMsg(event) {
        if (event.source !== iframe.contentWindow) return;
        const d = event.data;
        if (!d || d.source !== 'taian-autofill-batch') return;
        if (d.event === 'ready') {
          if (readyTimer) clearTimeout(readyTimer);
          if (expectedDocId && d.docId && String(d.docId) !== String(expectedDocId)) {
            finish({ ok: false, error: `打开文档ID不一致（预期 ${expectedDocId} vs 实际 ${d.docId}），已拦阻写入` });
            return;
          }
          doneTimer = setTimeout(() => {
            finish({ ok: false, error: '执行超时(45s)' });
          }, timeoutDoneMs);
          try {
            iframe.contentWindow.postMessage(
              Object.assign({ source: 'taian-mytask-batch', action: 'executeBatchFill', reqId }, payload),
              '*'
            );
          } catch (err) {
            finish({ ok: false, error: err && err.message ? err.message : String(err) });
          }
        } else if (d.event === 'done' && d.reqId === reqId) {
          finish({ ok: Boolean(d.ok), summary: d.summary || '', error: d.error || '' });
        }
      }

      window.addEventListener('message', onMsg);
      readyTimer = setTimeout(() => {
        finish({ ok: false, error: '加载编辑页超时(20s)' });
      }, timeoutReadyMs);
      iframe.src = editUrl;
      document.body.appendChild(iframe);
    });
  }

  function delay(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  async function startBatchFill() {
    if (isBatchRunning) return;
    const sel = barEl.querySelector('#ta-mt-target');
    const opts = buildTargetOptions();
    const chosen = opts.find((o) => o.key === sel.value);
    if (!chosen || !chosen.pairs.length) {
      appendLog('没有可批量填充的任务', '#fca5a5');
      return;
    }

    const uploadAppendix = Boolean(barEl.querySelector('#ta-mt-opt-app').checked);
    const uploadPhotos = Boolean(barEl.querySelector('#ta-mt-opt-photo').checked);
    const autoSave = Boolean(barEl.querySelector('#ta-mt-opt-save').checked);
    let overrides = {
      creditCode: barEl.querySelector('#ta-mt-credit').value.trim(),
      maintUnit: barEl.querySelector('#ta-mt-maint-unit').value.trim(),
      maintPhone: barEl.querySelector('#ta-mt-maint-phone').value.trim()
    };

    const uniqueCompanies = new Set(
      chosen.pairs.map((p) => String((p.taskRow && p.taskRow.companyName) || '').trim()).filter(Boolean)
    );
    const hasMixedCompanies = uniqueCompanies.size > 1;
    const hasOverrides = Boolean(overrides.creditCode || overrides.maintUnit || overrides.maintPhone);
    let mixedWarn = '';
    if (hasMixedCompanies && hasOverrides) {
      overrides = {};
      mixedWarn = '\n\n⚠ 检测到多个不同使用单位，已自动忽略统一填写的信用代码/维保覆盖（防串单位）。';
    }

    const actions = ['填主表'];
    if (uploadAppendix) actions.push('上传附表');
    if (uploadPhotos) actions.push('上传照片');
    if (autoSave) actions.push('自动保存');
    const codeList = chosen.pairs.map((p) => (p.taskRow && (p.taskRow.declareSeCode || p.taskRow.unitNo)) || '-');
    const previewCodes = codeList.slice(0, 10).join('\n') + (codeList.length > 10 ? `\n...等共 ${codeList.length} 台` : '');

    if ((uploadAppendix || uploadPhotos || autoSave) && !confirm(`即将对以下 ${chosen.pairs.length} 台任务执行：${actions.join(' + ')}\n\n${previewCodes}${mixedWarn}\n\n确认继续？`)) {
      return;
    }

    isBatchRunning = true;
    batchCancelRequested = false;
    const runBtn = barEl.querySelector('#ta-mt-batch-run');
    const stopBtn = barEl.querySelector('#ta-mt-batch-stop');
    const prog = barEl.querySelector('#ta-mt-batch-prog');
    const logBox = barEl.querySelector('#ta-mt-batch-log');
    runBtn.disabled = true;
    stopBtn.style.display = 'inline-block';
    prog.style.display = 'block';
    logBox.innerHTML = '';
    logBox.style.display = 'block';
    if (hasMixedCompanies && hasOverrides) {
      appendLog('提示：勾选了多个不同使用单位，已禁用统一信用代码/维保覆盖防串单位', '#fcd34d');
    }

    let okCount = 0;
    let failCount = 0;
    const total = chosen.pairs.length;

    for (let i = 0; i < total; i++) {
      if (batchCancelRequested) {
        appendLog(`已手动停止（剩余 ${total - i} 台未执行）`, '#fcd34d');
        break;
      }
      const { taskRow, record } = chosen.pairs[i];
      const tag = taskRow.unitNo || `#${taskRow.taskSeq || i + 1}`;
      prog.textContent = `执行中 ${i + 1} / ${total}：${tag} · 成功 ${okCount} / 失败 ${failCount}`;

      const resolved = await callBridge('resolveTaskEditUrl', { task: taskRow }, 20000);
      if (!resolved || !resolved.ok || !resolved.editUrl) {
        failCount += 1;
        appendLog(`✗ ${tag}: ${(resolved && resolved.message) || '解析编辑页失败'}`, '#fca5a5');
        continue;
      }

      const flowMetaSlice = {};
      if (taskRow.flowNo && flowProfiles[taskRow.flowNo]) {
        flowMetaSlice[taskRow.flowNo] = flowProfiles[taskRow.flowNo];
      }
      const unitMetaSlice = {};
      if (taskRow.companyName && companyProfiles[taskRow.companyName]) {
        unitMetaSlice[taskRow.companyName] = companyProfiles[taskRow.companyName];
      }

      const res = await runSingleTaskInWorker(resolved.editUrl, resolved.docId, {
        taskRow,
        record,
        flowMeta: flowMetaSlice,
        unitMeta: unitMetaSlice,
        overrides,
        options: { uploadAppendix, uploadPhotos, autoSave }
      });

      if (res.ok) {
        okCount += 1;
        appendLog(`✓ ${tag}: ${res.summary || '完成'}`, '#86efac');
      } else {
        failCount += 1;
        appendLog(`✗ ${tag}: ${res.error || '失败'}`, '#fca5a5');
      }

      if (i < total - 1 && !batchCancelRequested) {
        await delay(400);
      }
    }

    isBatchRunning = false;
    stopBtn.style.display = 'none';
    prog.textContent = `完成 ${okCount + failCount} / ${total} · 成功 ${okCount} / 失败 ${failCount}`;
    refreshBatchUi();
    await callBridge('refreshMyTaskTable', {}, 2000);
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
      'box-shadow:0 8px 26px rgba(15,23,42,0.38)',
      'font:12px/1.4 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif',
      'padding:10px 12px',
      'display:none',
      'flex-direction:column',
      'gap:8px',
      'width:296px',
      'max-height:80vh',
      'overflow-y:auto'
    ].join(';');

    barEl.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <span style="font-weight:700;font-size:12px;color:#5eead4;">电梯助手 · 预同步 &amp; 批量填表</span>
        <button type="button" id="ta-mt-toggle" style="border:1px solid #475569;background:#1e293b;color:#e2e8f0;border-radius:5px;padding:1px 6px;font-size:11px;cursor:pointer;">收起</button>
      </div>
      <div id="ta-mt-body" style="display:flex;flex-direction:column;gap:7px;">
        <div id="ta-mt-count" style="color:#cbd5e1;font-size:11px;">检测任务列表中...</div>
        <div style="display:flex;gap:6px;">
          <button type="button" id="ta-mt-export-sel" style="flex:1.2;border:0;border-radius:7px;padding:6px 8px;background:#0d9488;color:#fff;font-weight:700;font-size:11px;cursor:pointer;">导出勾选任务</button>
          <button type="button" id="ta-mt-export-all" style="flex:1;border:1px solid #475569;border-radius:7px;padding:6px 8px;background:#1e293b;color:#fff;font-weight:600;font-size:11px;cursor:pointer;">导出本页全部</button>
        </div>
        <div id="ta-mt-msg" style="color:#93c5fd;font-size:11px;display:none;"></div>

        <div style="border-top:1px solid #334155;padding-top:7px;display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span style="font-weight:700;font-size:11px;color:#fde68a;">批量自动填充</span>
            <span id="ta-mt-pack-badge" style="font-size:10px;color:#94a3b8;">未导回传包</span>
          </div>
          <input type="file" accept=".json,application/json" id="ta-mt-file" style="display:none;">
          <div style="display:flex;gap:6px;">
            <button type="button" id="ta-mt-import" style="flex:1.4;border:0;border-radius:6px;padding:5px 8px;background:#2563eb;color:#fff;font-weight:600;font-size:11px;cursor:pointer;">导入回传包 JSON</button>
            <button type="button" id="ta-mt-clear" style="flex:0.6;border:1px solid #475569;border-radius:6px;padding:5px 8px;background:#1e293b;color:#fca5a5;font-size:11px;cursor:pointer;">清空</button>
          </div>
          <select id="ta-mt-target" style="width:100%;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 6px;font-size:11px;"></select>
          <input type="text" id="ta-mt-credit" placeholder="信用代码（选填，留空保留页面或已记忆值）" style="width:100%;box-sizing:border-box;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 6px;font-size:11px;">
          <div style="display:flex;gap:5px;">
            <input type="text" id="ta-mt-maint-unit" placeholder="维保单位（选填）" style="flex:1.2;min-width:0;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 6px;font-size:11px;">
            <input type="text" id="ta-mt-maint-phone" placeholder="维保电话" style="flex:1;min-width:0;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 6px;font-size:11px;">
          </div>
          <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:#cbd5e1;">
            <label style="display:flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="ta-mt-opt-app" checked>上传附表</label>
            <label style="display:flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="ta-mt-opt-photo" checked>上传照片</label>
            <label style="display:flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="ta-mt-opt-save" checked>自动保存</label>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="ta-mt-batch-run" disabled style="flex:1;border:0;border-radius:7px;padding:7px 8px;background:#f59e0b;color:#0f172a;font-weight:700;font-size:12px;cursor:pointer;">一键批量填充</button>
            <button type="button" id="ta-mt-batch-stop" style="display:none;border:0;border-radius:7px;padding:7px 10px;background:#ef4444;color:#fff;font-weight:700;font-size:11px;cursor:pointer;">停止</button>
          </div>
          <div id="ta-mt-batch-prog" style="display:none;font-size:11px;color:#fde68a;font-weight:600;"></div>
          <div id="ta-mt-batch-log" style="display:none;max-height:110px;overflow-y:auto;background:#020617;border:1px solid #334155;border-radius:6px;padding:4px 6px;"></div>
        </div>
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
      barEl.style.width = collapsed ? 'auto' : '296px';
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

    const fileInput = barEl.querySelector('#ta-mt-file');
    barEl.querySelector('#ta-mt-import').addEventListener('click', () => {
      fileInput.value = '';
      fileInput.click();
    });
    fileInput.addEventListener('change', () => {
      const f = fileInput.files && fileInput.files[0];
      if (!f) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const payload = Rules.parseImportedPayload(reader.result);
          importedRecords = payload.records;
          Object.keys(payload.flowMeta || {}).forEach((k) => {
            flowProfiles[k] = Object.assign({}, flowProfiles[k] || {}, payload.flowMeta[k]);
          });
          Object.keys(payload.unitMeta || {}).forEach((k) => {
            companyProfiles[k] = Object.assign({}, companyProfiles[k] || {}, payload.unitMeta[k]);
          });
          await storageSet({
            [STORAGE_KEYS.IMPORTED_RECORDS]: importedRecords,
            [STORAGE_KEYS.FLOW_PROFILES]: flowProfiles,
            [STORAGE_KEYS.COMPANY_PROFILES]: companyProfiles
          });
          showMsg(`已导入 ${importedRecords.length} 台回传记录，可选择流转单批量填充`);
          refreshBatchUi();
        } catch (err) {
          showMsg(`导入失败：${err.message || err}`, true);
        }
      };
      reader.readAsText(f, 'utf-8');
    });

    barEl.querySelector('#ta-mt-clear').addEventListener('click', async () => {
      importedRecords = [];
      await storageSet({ [STORAGE_KEYS.IMPORTED_RECORDS]: [] });
      showMsg('已清空回传包记录');
      refreshBatchUi();
    });

    barEl.querySelector('#ta-mt-target').addEventListener('change', () => {
      userSelectedTargetKey = barEl.querySelector('#ta-mt-target').value;
      const opts = buildTargetOptions();
      const chosen = opts.find((o) => o.key === userSelectedTargetKey);
      barEl.querySelector('#ta-mt-credit').value = '';
      barEl.querySelector('#ta-mt-maint-unit').value = '';
      barEl.querySelector('#ta-mt-maint-phone').value = '';
      if (chosen) {
        barEl.querySelector('#ta-mt-batch-run').textContent = `一键批量填充（${chosen.count} 台）`;
        barEl.querySelector('#ta-mt-batch-run').disabled = isBatchRunning || chosen.count === 0;
        prefillBatchOverrideInputs(chosen);
      }
    });

    barEl.querySelector('#ta-mt-batch-run').addEventListener('click', startBatchFill);
    barEl.querySelector('#ta-mt-batch-stop').addEventListener('click', () => {
      batchCancelRequested = true;
    });

    return barEl;
  }

  async function hydrateStorage() {
    const stored = await storageGet([
      STORAGE_KEYS.IMPORTED_RECORDS,
      STORAGE_KEYS.FLOW_PROFILES,
      STORAGE_KEYS.COMPANY_PROFILES
    ]);
    if (Array.isArray(stored[STORAGE_KEYS.IMPORTED_RECORDS])) {
      importedRecords = stored[STORAGE_KEYS.IMPORTED_RECORDS];
    }
    if (stored[STORAGE_KEYS.FLOW_PROFILES] && typeof stored[STORAGE_KEYS.FLOW_PROFILES] === 'object') {
      flowProfiles = stored[STORAGE_KEYS.FLOW_PROFILES];
    }
    if (stored[STORAGE_KEYS.COMPANY_PROFILES] && typeof stored[STORAGE_KEYS.COMPANY_PROFILES] === 'object') {
      companyProfiles = stored[STORAGE_KEYS.COMPANY_PROFILES];
    }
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
    if (!isBatchRunning) refreshBatchUi();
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
  hydrateStorage().then(() => {
    setInterval(tick, 1800);
    setTimeout(tick, 800);
  });
})();
