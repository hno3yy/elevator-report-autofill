(function () {
  'use strict';
  if (window !== window.top) return;

  const Rules = window.TaianElevatorRules;
  const Sync = window.TaianSyncClient;
  const ENABLE_PHOTO_FEATURE = false; // 暂缓启用照片上传（保留代码，后续改 true 即可恢复）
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
  let loadedTemplates = [];
  let templateLoadKey = '';
  let templateLoading = false;
  let lastGeneratedCode = '';

  function todayIso() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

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

  function isTractionPeriodicTask(row) {
    if (!row || typeof row !== 'object') return false;
    const text = [
      row.seKindView || '',
      row.reportSeVarieties || '',
      row.deviceType || '',
      row.seName || ''
    ].join(' ');
    if (/扶梯|人行道|杂物|液压|斜行|防爆/.test(text)) return false;
    if (row.examineType && row.examineType !== 'dq') return false;
    return true;
  }

  function sanitizeConfigForReuse(sourceRec, targetRow) {
    return {
      declareSeListId: targetRow.declareSeListId || '',
      declareSeCode: targetRow.declareSeCode || '',
      flowNo: targetRow.flowNo || '',
      taskSeq: targetRow.taskSeq || '',
      projectName: targetRow.companyName || sourceRec.projectName || '',
      unitLabel: targetRow.unitNo || (targetRow.taskSeq ? `#${targetRow.taskSeq}` : ''),
      deviceId: targetRow.declareSeCode || '',
      regCode: targetRow.regCode || '',
      certNo: targetRow.certNo || '',
      productNo: targetRow.productNo || '',
      floorStart: '',
      floorEnd: '',
      missingFloors: '',
      throughDoors: '',
      devicePhoto: '',
      checked: true,
      switches: Object.assign({}, sourceRec.switches || {}),
      overrides: Object.assign({}, sourceRec.overrides || {}),
      elevatorAgeYears: sourceRec.elevatorAgeYears !== undefined && sourceRec.elevatorAgeYears !== null ? String(sourceRec.elevatorAgeYears) : '',
      nodeOverrides: Object.assign({}, sourceRec.nodeOverrides || {}),
      note: ''
    };
  }

  function findMatchedPairs(taskRows, { reuseFirstConfig = false } = {}) {
    if (!Rules || !importedRecords.length || !Array.isArray(taskRows)) {
      return { pairs: [], reusedCount: 0 };
    }
    const pairs = [];
    const unmatchedRows = [];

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
        pairs.push({ taskRow: row, record: m.record, reusedConfig: false });
      } else {
        unmatchedRows.push(row);
      }
    });

    let reusedCount = 0;
    if (reuseFirstConfig && unmatchedRows.length > 0) {
      const seedByFlow = new Map();
      pairs.forEach((p) => {
        const fn = p.taskRow.flowNo || '';
        if (fn && !seedByFlow.has(fn)) seedByFlow.set(fn, p.record);
      });
      importedRecords.forEach((r) => {
        if (r && r.checked !== false && r.flowNo && !seedByFlow.has(r.flowNo)) {
          seedByFlow.set(r.flowNo, r);
        }
      });

      unmatchedRows.forEach((row) => {
        const fn = row.flowNo || '';
        const seed = fn ? seedByFlow.get(fn) : null;
        if (seed) {
          pairs.push({
            taskRow: row,
            record: sanitizeConfigForReuse(seed, row),
            reusedConfig: true
          });
          reusedCount += 1;
        }
      });
    }

    return { pairs, reusedCount };
  }

  function isReuseFlowEnabled() {
    if (!barEl) return false;
    const ck = barEl.querySelector('#ta-mt-opt-reuse-flow');
    return Boolean(ck && ck.checked);
  }

  function buildTargetOptions() {
    const reuseFirstConfig = isReuseFlowEnabled();
    const opts = [];
    if (lastState.selectedRows && lastState.selectedRows.length > 0) {
      const res = findMatchedPairs(lastState.selectedRows, { reuseFirstConfig });
      const reuseTxt = res.reusedCount > 0 ? `·含复用${res.reusedCount}` : '';
      opts.push({
        key: 'selected',
        label: `已勾选任务（${res.pairs.length}/${lastState.selectedRows.length} 台${reuseTxt}）`,
        count: res.pairs.length,
        pairs: res.pairs,
        reusedCount: res.reusedCount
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
      const res = findMatchedPairs(rows, { reuseFirstConfig });
      if (res.pairs.length > 0) {
        const comp = rows[0].companyName || '';
        const shortComp = comp.length > 8 ? comp.slice(0, 8) + '…' : comp;
        const reuseTxt = res.reusedCount > 0 ? `·含复用${res.reusedCount}` : '';
        opts.push({
          key: `flow:${fn}`,
          label: `流转单 ${fn} · ${shortComp}（${res.pairs.length}/${rows.length}${reuseTxt}）`,
          count: res.pairs.length,
          pairs: res.pairs,
          reusedCount: res.reusedCount,
          flowNo: fn,
          companyName: comp
        });
      }
    });
    return opts;
  }

  async function ensureTemplatesLoaded(opt, force = false) {
    if (!barEl || templateLoading) return;
    const sel = barEl.querySelector('#ta-mt-template');
    if (!sel) return;
    const firstTask = opt && opt.pairs && opt.pairs[0] ? opt.pairs[0].taskRow : null;
    if (!firstTask || !firstTask.declareSeListId) return;
    const key = `${firstTask.seType || '3000'}_${firstTask.examineType || 'dq'}`;
    if (!force && templateLoadKey === key && loadedTemplates.length > 0) return;

    templateLoading = true;
    sel.innerHTML = '<option value="">加载平台模板中...</option>';
    try {
      const res = await callBridge('queryRecordTemplates', { task: firstTask }, 12000);
      if (res && res.ok && Array.isArray(res.templates) && res.templates.length > 0) {
        loadedTemplates = res.templates;
        templateLoadKey = key;
        const prev = sel.getAttribute('data-picked') || '';
        sel.innerHTML = loadedTemplates
          .map((t) => `<option value="${t.id}">${t.name}</option>`)
          .join('');
        const targetId = (prev && loadedTemplates.some((t) => t.id === prev))
          ? prev
          : (res.recommendedId || loadedTemplates[0].id);
        sel.value = targetId;
        sel.setAttribute('data-picked', targetId);
      } else {
        loadedTemplates = [];
        sel.innerHTML = `<option value="">${(res && res.message) || '未获取到模板'}</option>`;
      }
    } finally {
      templateLoading = false;
    }
  }

  function prefillBatchOverrideInputs(opt) {
    if (!barEl) return;
    const creditEl = barEl.querySelector('#ta-mt-credit');
    const mgrEl = barEl.querySelector('#ta-mt-safety-mgr');
    const muEl = barEl.querySelector('#ta-mt-maint-unit');
    const mpEl = barEl.querySelector('#ta-mt-maint-phone');
    if (!creditEl || !mgrEl || !muEl || !mpEl) return;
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
    if (document.activeElement !== mgrEl && !mgrEl.value) {
      mgrEl.value = (fp && fp.safetyManager) || (cp && cp.safetyManager) || '';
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
    ensureTemplatesLoaded(chosen, false);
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
    const uploadPhotos = ENABLE_PHOTO_FEATURE && Boolean(barEl.querySelector('#ta-mt-opt-photo').checked);
    const autoSave = Boolean(barEl.querySelector('#ta-mt-opt-save').checked);
    const allowCreateBlank = Boolean(barEl.querySelector('#ta-mt-opt-create').checked);
    const inspectionDate = barEl.querySelector('#ta-mt-inspect-date').value || todayIso();

    const tplSel = barEl.querySelector('#ta-mt-template');
    let templateId = tplSel ? tplSel.value : '';
    if (allowCreateBlank && !templateId) {
      await ensureTemplatesLoaded(chosen, true);
      templateId = tplSel ? tplSel.value : '';
    }
    if (allowCreateBlank && !templateId) {
      appendLog('未获取到平台原始记录模板，请点“刷新”重试或取消勾选自动新建', '#fca5a5');
      return;
    }
    const tplName = (tplSel && tplSel.selectedOptions && tplSel.selectedOptions[0])
      ? tplSel.selectedOptions[0].textContent
      : '';

    let overrides = {
      creditCode: barEl.querySelector('#ta-mt-credit').value.trim(),
      safetyManager: barEl.querySelector('#ta-mt-safety-mgr').value.trim(),
      maintUnit: barEl.querySelector('#ta-mt-maint-unit').value.trim(),
      maintPhone: barEl.querySelector('#ta-mt-maint-phone').value.trim()
    };

    const uniqueCompanies = new Set(
      chosen.pairs.map((p) => String((p.taskRow && p.taskRow.companyName) || '').trim()).filter(Boolean)
    );
    const hasMixedCompanies = uniqueCompanies.size > 1;
    const hasOverrides = Boolean(overrides.creditCode || overrides.safetyManager || overrides.maintUnit || overrides.maintPhone);
    let mixedWarn = '';
    if (hasMixedCompanies && hasOverrides) {
      overrides = {};
      mixedWarn = '\n\n⚠ 检测到多个不同使用单位，已自动忽略统一填写的信用代码/安全员/维保补空（防串单位）。';
    }

    const actions = [allowCreateBlank ? '新建(如空白)+填主表' : '填主表'];
    if (uploadAppendix) actions.push('上传附表');
    if (uploadPhotos) actions.push('上传照片');
    if (autoSave) actions.push('自动保存');
    const codeList = chosen.pairs.map((p) => `${(p.taskRow && (p.taskRow.declareSeCode || p.taskRow.unitNo)) || '-'}${p.reusedConfig ? '(复用配置)' : ''}`);
    const previewCodes = codeList.slice(0, 10).join('\n') + (codeList.length > 10 ? `\n...等共 ${codeList.length} 台` : '');
    const tplInfo = allowCreateBlank ? `\n新建模板：${tplName}` : '';

    if ((allowCreateBlank || uploadAppendix || uploadPhotos || autoSave) && !confirm(`即将对以下 ${chosen.pairs.length} 台任务执行：${actions.join(' + ')}\n检验日期：${inspectionDate}${tplInfo}\n\n${previewCodes}${mixedWarn}\n\n确认继续？`)) {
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
      appendLog('提示：勾选了多个不同使用单位，已禁用统一信用代码/安全员/维保补空防串单位', '#fcd34d');
    }

    let okCount = 0;
    let failCount = 0;
    const total = chosen.pairs.length;

    for (let i = 0; i < total; i++) {
      if (batchCancelRequested) {
        appendLog(`已手动停止（剩余 ${total - i} 台未执行）`, '#fcd34d');
        break;
      }
      const { taskRow, record, reusedConfig } = chosen.pairs[i];
      const tag = taskRow.unitNo || `#${taskRow.taskSeq || i + 1}`;
      prog.textContent = `执行中 ${i + 1} / ${total}：${tag} · 成功 ${okCount} / 失败 ${failCount}`;

      const resolved = await callBridge('resolveTaskEditUrl', {
        task: taskRow,
        options: { allowCreateBlank, templateId }
      }, 20000);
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
        options: { uploadAppendix, uploadPhotos, autoSave, inspectionDate }
      });

      const prefix = `${resolved.createdNew ? '[新建]' : ''}${reusedConfig ? '[复用]' : ''}`;
      if (res.ok) {
        okCount += 1;
        appendLog(`✓ ${prefix}${tag}: ${res.summary || '完成'}`, '#86efac');
      } else {
        failCount += 1;
        appendLog(`✗ ${prefix}${tag}: ${res.error || '失败'}`, '#fca5a5');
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
          <button type="button" id="ta-mt-cloud-sel" style="flex:1.25;border:0;border-radius:7px;padding:6px 8px;background:#0d9488;color:#fff;font-weight:700;font-size:11px;cursor:pointer;">☁ 云端发手机(勾选)</button>
          <button type="button" id="ta-mt-cloud-all" style="flex:0.85;border:1px solid #0d9488;border-radius:7px;padding:6px 8px;background:#134e4a;color:#99f6e4;font-weight:600;font-size:11px;cursor:pointer;">发本页</button>
        </div>
        <div style="display:flex;gap:6px;">
          <button type="button" id="ta-mt-copy-txt" style="flex:1;border:1px solid #475569;border-radius:6px;padding:5px 6px;background:#1e293b;color:#e2e8f0;font-weight:600;font-size:10px;cursor:pointer;">📋 复制文本(内网)</button>
          <button type="button" id="ta-mt-export-json" style="flex:1;border:1px solid #475569;border-radius:6px;padding:5px 6px;background:#1e293b;color:#cbd5e1;font-weight:600;font-size:10px;cursor:pointer;">⬇ 下载JSON</button>
        </div>
        <div id="ta-mt-code-box" style="display:none;background:#042f2e;border:1px solid #14b8a6;border-radius:8px;padding:6px 8px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
            <span id="ta-mt-code-val" style="font:700 18px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace;color:#5eead4;letter-spacing:1px;">------</span>
            <button type="button" id="ta-mt-copy-code" style="border:1px solid #14b8a6;background:#0f766e;color:#fff;border-radius:5px;padding:3px 7px;font-size:10px;font-weight:600;cursor:pointer;">复制码</button>
          </div>
          <div id="ta-mt-code-meta" style="font-size:10px;color:#99f6e4;margin-top:2px;">手机端输入此 6 位码拉取（24h有效）</div>
        </div>
        <div id="ta-mt-msg" style="color:#93c5fd;font-size:11px;display:none;word-break:break-all;"></div>

        <div style="border-top:1px solid #334155;padding-top:7px;display:flex;flex-direction:column;gap:6px;">
          <div style="display:flex;align-items:center;justify-content:space-between;">
            <span style="font-weight:700;font-size:11px;color:#fde68a;">批量自动填充</span>
            <span id="ta-mt-pack-badge" style="font-size:10px;color:#94a3b8;">未导回传包</span>
          </div>
          <input type="file" accept=".json,application/json" id="ta-mt-file" style="display:none;">
          <div style="display:flex;gap:5px;">
            <input type="text" inputmode="numeric" maxlength="8" id="ta-mt-pull-code" placeholder="输入手机 6 位回传码" style="flex:1;min-width:0;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:5px 7px;font-size:11px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
            <button type="button" id="ta-mt-pull-btn" style="border:0;border-radius:6px;padding:5px 9px;background:#0284c7;color:#fff;font-weight:700;font-size:11px;cursor:pointer;white-space:nowrap;">☁ 拉取</button>
          </div>
          <div style="display:flex;gap:5px;">
            <button type="button" id="ta-mt-paste-toggle" style="flex:1.1;border:0;border-radius:6px;padding:5px 6px;background:#2563eb;color:#fff;font-weight:600;font-size:10px;cursor:pointer;">📋 粘贴导入</button>
            <button type="button" id="ta-mt-import" style="flex:1;border:1px solid #475569;border-radius:6px;padding:5px 6px;background:#1e293b;color:#e2e8f0;font-weight:600;font-size:10px;cursor:pointer;">📁 选文件</button>
            <button type="button" id="ta-mt-clear" style="flex:0.55;border:1px solid #475569;border-radius:6px;padding:5px 6px;background:#1e293b;color:#fca5a5;font-size:10px;cursor:pointer;">清空</button>
          </div>
          <div id="ta-mt-paste-box" style="display:none;flex-direction:column;gap:4px;">
            <textarea id="ta-mt-paste-ta" rows="3" placeholder="在此粘贴 TAIAN_GZ1:... 或 JSON 回传文本" style="width:100%;box-sizing:border-box;border-radius:6px;border:1px solid #475569;background:#020617;color:#e2e8f0;padding:5px;font-size:10px;resize:vertical;"></textarea>
            <div style="display:flex;gap:5px;">
              <button type="button" id="ta-mt-paste-apply" style="flex:1;border:0;border-radius:5px;padding:4px 6px;background:#2563eb;color:#fff;font-weight:600;font-size:10px;cursor:pointer;">解析导入</button>
              <button type="button" id="ta-mt-paste-cancel" style="border:1px solid #475569;border-radius:5px;padding:4px 8px;background:#1e293b;color:#cbd5e1;font-size:10px;cursor:pointer;">收起</button>
            </div>
          </div>
          <select id="ta-mt-target" style="width:100%;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 6px;font-size:11px;"></select>
          <div style="display:flex;gap:4px;align-items:center;">
            <select id="ta-mt-template" title="空白任务新建原始记录时使用的平台模板" style="flex:1;min-width:0;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 5px;font-size:10px;"><option value="">模板未加载（自动读取）</option></select>
            <button type="button" id="ta-mt-load-tpl" style="border:1px solid #475569;border-radius:6px;background:#1e293b;color:#cbd5e1;padding:4px 6px;font-size:10px;cursor:pointer;white-space:nowrap;">刷新</button>
          </div>
          <div style="display:flex;gap:5px;">
            <input type="text" id="ta-mt-credit" placeholder="信用代码（仅补空）" style="flex:1.4;min-width:0;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 6px;font-size:11px;">
            <input type="text" id="ta-mt-safety-mgr" placeholder="安全员" style="flex:0.8;min-width:0;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 6px;font-size:11px;">
          </div>
          <div style="display:flex;gap:5px;">
            <input type="text" id="ta-mt-maint-unit" placeholder="维保单位（仅补空）" style="flex:1.2;min-width:0;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 6px;font-size:11px;">
            <input type="text" id="ta-mt-maint-phone" placeholder="维保电话" style="flex:1;min-width:0;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:4px 6px;font-size:11px;">
          </div>
          <div style="display:flex;align-items:center;gap:6px;font-size:11px;color:#cbd5e1;">
            <span style="white-space:nowrap;">检验日期:</span>
            <input type="date" id="ta-mt-inspect-date" value="${todayIso()}" style="flex:1;min-width:0;border-radius:6px;border:1px solid #475569;background:#1e293b;color:#f8fafc;padding:2px 5px;font-size:11px;">
          </div>
          <label style="display:flex;align-items:center;gap:4px;font-size:10px;color:#fde68a;cursor:pointer;"><input type="checkbox" id="ta-mt-opt-create" checked>空白任务自动按所选模板新建原始记录</label>
          <label style="display:flex;align-items:center;gap:4px;font-size:10px;color:#cbd5e1;cursor:pointer;"><input type="checkbox" id="ta-mt-opt-reuse-flow">同单其余未录梯复用本单首台配置(不含设备照/手填层)</label>
          <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:#cbd5e1;">
            <label style="display:flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="ta-mt-opt-app" checked>上传附表</label>
            <label style="display:${ENABLE_PHOTO_FEATURE ? 'flex' : 'none'};align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="ta-mt-opt-photo">上传照片</label>
            <label style="display:flex;align-items:center;gap:3px;cursor:pointer;"><input type="checkbox" id="ta-mt-opt-save" checked>自动保存</label>
          </div>
          <div style="display:flex;gap:6px;">
            <button type="button" id="ta-mt-batch-run" disabled style="flex:1;border:0;border-radius:7px;padding:7px 8px;background:#f59e0b;color:#0f172a;font-weight:700;font-size:12px;cursor:pointer;">一键批量填充</button>
            <button type="button" id="ta-mt-batch-stop" style="display:none;border:0;border-radius:7px;padding:7px 10px;background:#ef4444;color:#fff;font-weight:700;font-size:11px;cursor:pointer;">停止</button>
          </div>
          <div id="ta-mt-batch-prog" style="display:none;font-size:11px;color:#fde68a;font-weight:600;"></div>
          <div id="ta-mt-batch-log" style="display:none;max-height:110px;overflow-y:auto;background:#020617;border:1px solid #334155;border-radius:6px;padding:4px 6px;"></div>
        </div>

        <details style="border-top:1px solid #334155;padding-top:5px;font-size:10px;color:#94a3b8;">
          <summary style="cursor:pointer;user-select:none;">⚙ 云中转地址（默认已配置）</summary>
          <div style="display:flex;gap:4px;margin-top:5px;">
            <input type="text" id="ta-mt-sync-url" placeholder="https://sync.yyzhao.cn" style="flex:1;min-width:0;border-radius:5px;border:1px solid #475569;background:#020617;color:#e2e8f0;padding:3px 5px;font-size:10px;">
            <button type="button" id="ta-mt-sync-url-save" style="border:1px solid #475569;border-radius:5px;background:#1e293b;color:#cbd5e1;padding:3px 7px;font-size:10px;cursor:pointer;">保存</button>
          </div>
        </details>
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

    const showCodeBox = (code, count) => {
      lastGeneratedCode = String(code || '');
      const box = barEl.querySelector('#ta-mt-code-box');
      const val = barEl.querySelector('#ta-mt-code-val');
      const meta = barEl.querySelector('#ta-mt-code-meta');
      if (val) val.textContent = Sync ? Sync.formatCodeDisplay(lastGeneratedCode) : lastGeneratedCode;
      if (meta) meta.textContent = `共 ${count} 台 · 手机输入此 6 位码拉取（24h有效）`;
      if (box) box.style.display = 'block';
    };

    const getExportRows = async (preferSelected, allowFallbackAll) => {
      const res = await queryTasks();
      if (!res) {
        showMsg('未读取到任务列表', true);
        return null;
      }
      if (preferSelected && res.selectedRows && res.selectedRows.length > 0) {
        return { rows: res.selectedRows, scopeLabel: '勾选' };
      }
      if (preferSelected && !allowFallbackAll) {
        showMsg('请先在表格左侧勾选任务，或点“发本页”', true);
        return null;
      }
      if (res.allRows && res.allRows.length > 0) {
        return { rows: res.allRows, scopeLabel: '本页全部' };
      }
      showMsg('当前页未读取到任务行', true);
      return null;
    };

    const applyImportedObject = async (rawOrObj, sourceDesc) => {
      const payload = Rules.parseImportedPayload(
        typeof rawOrObj === 'string' ? rawOrObj : JSON.stringify(rawOrObj)
      );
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
      showMsg(`已导入 ${importedRecords.length} 台回传记录（${sourceDesc}），可选择流转单批量填充`);
      refreshBatchUi();
    };

    const syncUrlInp = barEl.querySelector('#ta-mt-sync-url');
    if (syncUrlInp && Sync) {
      Sync.getSyncUrl().then((u) => { syncUrlInp.value = u; });
    }
    barEl.querySelector('#ta-mt-sync-url-save').addEventListener('click', async () => {
      if (!Sync) return;
      const saved = await Sync.setSyncUrl(syncUrlInp.value);
      syncUrlInp.value = saved;
      showMsg(`已保存云中转地址：${saved}`);
    });

    barEl.querySelector('#ta-mt-cloud-sel').addEventListener('click', async () => {
      if (!Sync) { showMsg('同步模块未加载', true); return; }
      const picked = await getExportRows(true, false);
      if (!picked) return;
      const pkg = buildPresyncPackage(picked.rows);
      const btn = barEl.querySelector('#ta-mt-cloud-sel');
      btn.disabled = true;
      btn.textContent = '上传中...';
      try {
        const res = await Sync.pushToCloud('presync', pkg.payload);
        showCodeBox(res.code, res.count);
        const flows = Object.keys(pkg.payload.flowMeta).length;
        showMsg(`已生成取件码 ${Sync.formatCodeDisplay(res.code)}（${res.count} 台 / ${flows} 张流转单）`);
      } catch (err) {
        showMsg(`云端发送失败：${err.message || err}`, true);
      } finally {
        btn.disabled = false;
        btn.textContent = '☁ 云端发手机(勾选)';
      }
    });

    barEl.querySelector('#ta-mt-cloud-all').addEventListener('click', async () => {
      if (!Sync) { showMsg('同步模块未加载', true); return; }
      const picked = await getExportRows(false, true);
      if (!picked) return;
      const pkg = buildPresyncPackage(picked.rows);
      const btn = barEl.querySelector('#ta-mt-cloud-all');
      btn.disabled = true;
      btn.textContent = '上传中';
      try {
        const res = await Sync.pushToCloud('presync', pkg.payload);
        showCodeBox(res.code, res.count);
        const flows = Object.keys(pkg.payload.flowMeta).length;
        showMsg(`已生成本页取件码 ${Sync.formatCodeDisplay(res.code)}（${res.count} 台 / ${flows} 张流转单）`);
      } catch (err) {
        showMsg(`云端发送失败：${err.message || err}`, true);
      } finally {
        btn.disabled = false;
        btn.textContent = '发本页';
      }
    });

    barEl.querySelector('#ta-mt-copy-code').addEventListener('click', async () => {
      if (!lastGeneratedCode || !Sync) return;
      try {
        await Sync.copyText(lastGeneratedCode);
        showMsg(`已复制取件码：${lastGeneratedCode}`);
      } catch (err) {
        showMsg(err.message || '复制失败', true);
      }
    });

    barEl.querySelector('#ta-mt-copy-txt').addEventListener('click', async () => {
      if (!Sync) { showMsg('同步模块未加载', true); return; }
      const picked = await getExportRows(true, true);
      if (!picked) return;
      const pkg = buildPresyncPackage(picked.rows);
      try {
        const encoded = await Sync.encodeCompactText(pkg.payload, `待检任务${pkg.payload.count}台`);
        await Sync.copyText(encoded.text);
        const rawKb = (encoded.rawBytes / 1024).toFixed(1);
        const encKb = (encoded.encodedBytes / 1024).toFixed(1);
        showMsg(`已复制${picked.scopeLabel} ${pkg.payload.count} 台压缩文本（${rawKb}KB → ${encKb}KB），可直接粘到微信发给手机`);
      } catch (err) {
        showMsg(`复制失败：${err.message || err}`, true);
      }
    });

    barEl.querySelector('#ta-mt-export-json').addEventListener('click', async () => {
      const picked = await getExportRows(true, true);
      if (!picked) return;
      const pkg = buildPresyncPackage(picked.rows);
      downloadJson(pkg.payload, pkg.filename);
      const flows = Object.keys(pkg.payload.flowMeta).length;
      showMsg(`已下载${picked.scopeLabel} ${pkg.payload.count} 台（${flows} 张流转单）`);
    });

    const doPullCode = async () => {
      if (!Sync) { showMsg('同步模块未加载', true); return; }
      const codeInp = barEl.querySelector('#ta-mt-pull-code');
      const code = Sync.normalizeCode(codeInp.value);
      if (!/^\d{4,8}$/.test(code)) {
        showMsg('请输入手机生成的 6 位数字回传码', true);
        return;
      }
      const btn = barEl.querySelector('#ta-mt-pull-btn');
      btn.disabled = true;
      btn.textContent = '拉取中';
      try {
        const res = await Sync.pullFromCloud(code);
        if (res.kind === 'presync') {
          showMsg('这是发给手机的待检任务码，请输入手机生成的回传码', true);
          return;
        }
        await applyImportedObject(res.payload, `云端码 ${Sync.formatCodeDisplay(res.code)}`);
        codeInp.value = '';
      } catch (err) {
        showMsg(`拉取失败：${err.message || err}`, true);
      } finally {
        btn.disabled = false;
        btn.textContent = '☁ 拉取';
      }
    };
    barEl.querySelector('#ta-mt-pull-btn').addEventListener('click', doPullCode);
    barEl.querySelector('#ta-mt-pull-code').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doPullCode();
    });

    const pasteBox = barEl.querySelector('#ta-mt-paste-box');
    const pasteTa = barEl.querySelector('#ta-mt-paste-ta');
    barEl.querySelector('#ta-mt-paste-toggle').addEventListener('click', () => {
      const showing = pasteBox.style.display === 'flex';
      pasteBox.style.display = showing ? 'none' : 'flex';
      if (!showing) pasteTa.focus();
    });
    barEl.querySelector('#ta-mt-paste-cancel').addEventListener('click', () => {
      pasteBox.style.display = 'none';
    });
    barEl.querySelector('#ta-mt-paste-apply').addEventListener('click', async () => {
      if (!Sync) { showMsg('同步模块未加载', true); return; }
      try {
        const obj = await Sync.decodeTransferText(pasteTa.value);
        await applyImportedObject(obj, '粘贴文本');
        pasteTa.value = '';
        pasteBox.style.display = 'none';
      } catch (err) {
        showMsg(`解析失败：${err.message || err}`, true);
      }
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
          await applyImportedObject(reader.result, 'JSON文件');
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

    barEl.querySelector('#ta-mt-template').addEventListener('change', (e) => {
      e.target.setAttribute('data-picked', e.target.value || '');
    });

    barEl.querySelector('#ta-mt-load-tpl').addEventListener('click', () => {
      const opts = buildTargetOptions();
      const chosen = opts.find((o) => o.key === barEl.querySelector('#ta-mt-target').value) || opts[0];
      if (chosen) ensureTemplatesLoaded(chosen, true);
    });

    barEl.querySelector('#ta-mt-opt-reuse-flow').addEventListener('change', () => {
      refreshBatchUi();
    });

    barEl.querySelector('#ta-mt-target').addEventListener('change', () => {
      userSelectedTargetKey = barEl.querySelector('#ta-mt-target').value;
      const opts = buildTargetOptions();
      const chosen = opts.find((o) => o.key === userSelectedTargetKey);
      barEl.querySelector('#ta-mt-credit').value = '';
      barEl.querySelector('#ta-mt-safety-mgr').value = '';
      barEl.querySelector('#ta-mt-maint-unit').value = '';
      barEl.querySelector('#ta-mt-maint-phone').value = '';
      if (chosen) {
        barEl.querySelector('#ta-mt-batch-run').textContent = `一键批量填充（${chosen.count} 台）`;
        barEl.querySelector('#ta-mt-batch-run').disabled = isBatchRunning || chosen.count === 0;
        prefillBatchOverrideInputs(chosen);
        ensureTemplatesLoaded(chosen, false);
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
