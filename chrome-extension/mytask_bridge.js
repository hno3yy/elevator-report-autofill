(function () {
  'use strict';
  if (window.__TAIAN_MYTASK_BRIDGE__) return;
  window.__TAIAN_MYTASK_BRIDGE__ = true;

  function cleanAcceptanceCode(raw) {
    const text = String(raw || '').trim();
    const m = text.match(/(\d{12,18})/);
    const code = m ? m[1] : text.replace(/\s+/g, '');
    const flowNo = code.length >= 12 ? code.slice(0, -3) : '';
    const taskSeq = code.length >= 12 ? code.slice(-3) : '';
    return { declareSeCode: code, flowNo, taskSeq };
  }

  function normalizeRow(row) {
    if (!row || typeof row !== 'object') return null;
    const rawCode = row.declareSeCode || '';
    const parsed = cleanAcceptanceCode(rawCode);
    const id = String(row.id || row.declareSeListId || '').trim();
    if (!id && !parsed.declareSeCode) return null;

    return {
      declareSeListId: id,
      declareSeCode: parsed.declareSeCode,
      flowNo: parsed.flowNo,
      taskSeq: parsed.taskSeq,
      companyName: String(row.useUnitName || row.unitNameDeclareForm || '').trim(),
      regCode: String(row.seCode || '').trim(),
      certNo: String(row.useRegNum || '').trim(),
      productNo: String(row.factoryNum || '').trim(),
      unitNo: String(row.innerNum || '').trim(),
      installAddress: String(row.installAddress || '').trim(),
      deviceType: String(row.seNameReport || row.seName || '').trim(),
      seName: String(row.seName || '').trim(),
      seTypeView: String(row.seTypeView || '').trim(),
      seKindView: String(row.seKindView || '').trim(),
      reportSeVarieties: String(row.reportSeVarieties || '').trim(),
      model: String(row.seModel || '').trim(),
      paramView: String(row.paramView || '').trim(),
      testBookNum: String(row.testBookNum || '').trim(),
      contactName: String(row.linkManDeclareForm || '').trim(),
      contactPhone: String(row.linkManPhoneDeclareForm || '').trim(),
      seType: String(row.seType || '').trim(),
      examineType: String(row.examineType || '').trim(),
      examineTypeView: String(row.examineTypeView || '').trim(),
      recordId: String(row.recordId || '').trim(),
      taskNodeName: String(row.taskNodeName || '').trim()
    };
  }

  function isElementVisible(el) {
    if (!el) return false;
    if (el.offsetParent !== null && el.offsetParent !== undefined) return true;
    if (typeof el.getClientRects === 'function') {
      const rects = el.getClientRects();
      if (rects && rects.length > 0) return true;
    }
    return false;
  }

  function collectAllVueVms() {
    const vms = new Set();
    const stack = [];

    function enqueue(vm) {
      if (vm && typeof vm === 'object' && !vms.has(vm)) {
        vms.add(vm);
        stack.push(vm);
      }
    }

    const appEl = document.getElementById && document.getElementById('app');
    if (appEl && appEl.__vue__) enqueue(appEl.__vue__);

    const nodes = document.querySelectorAll('*');
    for (let i = 0; i < nodes.length; i++) {
      if (nodes[i].__vue__) enqueue(nodes[i].__vue__);
    }

    while (stack.length > 0) {
      const vm = stack.pop();
      if (vm.$parent) enqueue(vm.$parent);
      if (Array.isArray(vm.$children)) {
        for (let i = 0; i < vm.$children.length; i++) {
          enqueue(vm.$children[i]);
        }
      }
    }
    return Array.from(vms);
  }

  function scoreMyTaskVm(vm) {
    if (!vm || typeof vm !== 'object') return -1;
    if (!Array.isArray(vm.dataSource) || vm.dataSource.length === 0) return -1;
    const sample = vm.dataSource[0];
    const hasCode = sample && typeof sample === 'object' && ('declareSeCode' in sample);
    if (!hasCode) return -1;

    let score = 0;
    if (isElementVisible(vm.$el)) score += 1000;
    if (Array.isArray(vm.selectionRows) && Array.isArray(vm.selectedRowKeys)) score += 500;
    if (
      (Array.isArray(vm.selectionRows) && vm.selectionRows.length > 0) ||
      (Array.isArray(vm.selectedRowKeys) && vm.selectedRowKeys.length > 0)
    ) {
      score += 200;
    }
    if (vm.rowSelection && Array.isArray(vm.rowSelection.selectedRowKeys)) {
      score += 100;
      if (vm.rowSelection.selectedRowKeys.length > 0) score += 50;
    }
    return score;
  }

  function findMyTaskVm() {
    const vms = collectAllVueVms();
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < vms.length; i++) {
      const s = scoreMyTaskVm(vms[i]);
      if (s > bestScore) {
        bestScore = s;
        best = vms[i];
      }
    }
    return best;
  }

  function getSelectedRowsFromDom(rootEl, allRows) {
    const scope = (rootEl && typeof rootEl.querySelectorAll === 'function') ? rootEl : document;
    let trs = Array.from(scope.querySelectorAll('.ant-table-tbody tr'));
    if (trs.length === 0 && scope !== document) {
      trs = Array.from(document.querySelectorAll('.ant-table-tbody tr'));
    }

    const byId = new Map();
    const byCode = new Map();
    allRows.forEach((item) => {
      if (item.declareSeListId) byId.set(item.declareSeListId, item);
      if (item.declareSeCode) byCode.set(item.declareSeCode, item);
    });

    const seen = new Set();
    const matched = [];
    trs.forEach((tr) => {
      if (!isElementVisible(tr)) return;
      const isSelected = tr.classList.contains('ant-table-row-selected') ||
        Boolean(tr.querySelector('input[type="checkbox"]:checked'));
      if (!isSelected) return;

      const rowKey = String(tr.getAttribute('data-row-key') || '').trim();
      let item = rowKey && byId.has(rowKey) ? byId.get(rowKey) : null;
      if (!item) {
        const text = tr.innerText || '';
        const m = text.match(/(\d{12,18})/);
        if (m) {
          const parsed = cleanAcceptanceCode(m[1]);
          item = byCode.get(parsed.declareSeCode) || null;
        }
      }
      if (!item) return;

      const dedupKey = item.declareSeListId || item.declareSeCode;
      if (dedupKey && !seen.has(dedupKey)) {
        seen.add(dedupKey);
        matched.push(item);
      }
    });
    return matched;
  }

  function extractTasksFromDomFallback() {
    const trs = Array.from(document.querySelectorAll('.ant-table-tbody tr'));
    const allRows = [];
    const selectedRows = [];
    const seenAll = new Set();
    const seenSel = new Set();
    trs.forEach((tr) => {
      if (!isElementVisible(tr)) return;
      const text = tr.innerText || '';
      const m = text.match(/(\d{12,18})/);
      if (!m) return;
      const parsed = cleanAcceptanceCode(m[1]);
      const rowKey = String(tr.getAttribute('data-row-key') || '').trim();
      const dedupKey = rowKey || parsed.declareSeCode;
      if (!dedupKey) return;

      const isSelected = tr.classList.contains('ant-table-row-selected') ||
        Boolean(tr.querySelector('input[type="checkbox"]:checked'));
      const item = {
        declareSeListId: rowKey,
        declareSeCode: parsed.declareSeCode,
        flowNo: parsed.flowNo,
        taskSeq: parsed.taskSeq,
        companyName: '',
        regCode: '',
        certNo: '',
        productNo: '',
        unitNo: '',
        installAddress: '',
        deviceType: '',
        model: '',
        paramView: '',
        testBookNum: '',
        contactName: '',
        contactPhone: '',
        taskNodeName: ''
      };
      if (!seenAll.has(dedupKey)) {
        seenAll.add(dedupKey);
        allRows.push(item);
      }
      if (isSelected && !seenSel.has(dedupKey)) {
        seenSel.add(dedupKey);
        selectedRows.push(item);
      }
    });
    return { source: 'dom', allRows, selectedRows };
  }

  function inspectTasks() {
    const isHashMyTask = (location.hash || '').includes('/declare/myTask');
    const vm = findMyTaskVm();
    if (vm) {
      const allRaw = Array.isArray(vm.dataSource) ? vm.dataSource : [];
      const allRows = allRaw.map(normalizeRow).filter(Boolean);

      // Tier 1: Vue selectionRows
      let selectedRows = [];
      if (Array.isArray(vm.selectionRows) && vm.selectionRows.length > 0) {
        selectedRows = vm.selectionRows.map(normalizeRow).filter(Boolean);
      } else {
        // Tier 2: Vue selectedRowKeys / rowSelection.selectedRowKeys
        const rawKeys = (Array.isArray(vm.selectedRowKeys) && vm.selectedRowKeys.length > 0)
          ? vm.selectedRowKeys
          : (vm.rowSelection && Array.isArray(vm.rowSelection.selectedRowKeys)
            ? vm.rowSelection.selectedRowKeys
            : []);
        if (rawKeys.length > 0) {
          const keySet = new Set(rawKeys.map((k) => String(k).trim()).filter(Boolean));
          selectedRows = allRaw
            .filter((r) => {
              if (!r || typeof r !== 'object') return false;
              const candidates = [r.id, r.declareSeListId, r.key];
              return candidates.some((c) => c !== undefined && c !== null && keySet.has(String(c).trim()));
            })
            .map(normalizeRow)
            .filter(Boolean);
        }
      }

      // Tier 3: visible DOM checked rows matched back to allRows
      if (selectedRows.length === 0) {
        selectedRows = getSelectedRowsFromDom(vm.$el, allRows);
      }

      return {
        isMyTask: true,
        source: 'vue',
        totalCount: allRows.length,
        selectedCount: selectedRows.length,
        allRows,
        selectedRows
      };
    }

    if (isHashMyTask) {
      const fb = extractTasksFromDomFallback();
      return {
        isMyTask: true,
        source: fb.source,
        totalCount: fb.allRows.length,
        selectedCount: fb.selectedRows.length,
        allRows: fb.allRows,
        selectedRows: fb.selectedRows
      };
    }

    return {
      isMyTask: false,
      source: 'none',
      totalCount: 0,
      selectedCount: 0,
      allRows: [],
      selectedRows: []
    };
  }

  function makeUuid() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
      return window.crypto.randomUUID().replace(/-/g, '');
    }
    return 'xxxxxxxxxxxx4xxxyxxxxxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      const r = Math.random() * 16 | 0;
      const v = c === 'x' ? r : (r & 0x3 | 0x8);
      return v.toString(16);
    });
  }

  function getAuthContext() {
    let token = '';
    try {
      const raw = window.localStorage && window.localStorage.getItem('pro__Access-Token');
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          token = String((parsed && parsed.value) || '').trim();
        } catch {
          token = String(raw).trim();
        }
      }
    } catch {}
    if (!token) {
      try {
        const vm = findMyTaskVm();
        if (vm && vm.$ls && typeof vm.$ls.get === 'function') {
          token = String(vm.$ls.get('Access-Token') || '').trim();
        }
      } catch {}
    }
    const cfg = window._CONFIG || {};
    const rawDomain = String(cfg.domianURL || cfg.domainURL || window.location.origin || '').trim();
    const apiBase = rawDomain.replace(/\/+$/, '');
    const contextPath = String(cfg.contextPath || '').replace(/\/+$/, '');
    return { token, apiBase, contextPath };
  }

  async function apiGetJson(url, token) {
    const resp = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: {
        'X-Access-Token': token
      }
    });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    return resp.json();
  }

  function isNonTractionElevator(task) {
    if (!task || typeof task !== 'object') return false;
    const text = [
      task.seKindView || '',
      task.reportSeVarieties || '',
      task.deviceType || '',
      task.seName || ''
    ].join(' ');
    return /扶梯|人行道|杂物|液压|斜行|防爆/.test(text);
  }

  function pickBestRecordTemplate(list) {
    if (!Array.isArray(list) || !list.length) return null;
    const score = (item) => {
      const name = String((item && item.reportModalName) || '');
      let s = 0;
      if (name.includes('曳引驱动乘客与载货电梯定期检验原始记录')) s += 200;
      if (name.includes('附页细化')) s += 30;
      if (name.includes('原始记录')) s += 100;
      if (name.includes('定期')) s += 40;
      if (name.includes('曳引')) s += 20;
      if (name.includes('乘客') || name.includes('电梯')) s += 10;
      if (/扶梯|人行道|杂物|液压|斜行|消防员/.test(name)) s -= 500;
      return s;
    };
    let best = list[0];
    let bestScore = score(best);
    for (let i = 1; i < list.length; i++) {
      const sc = score(list[i]);
      if (sc > bestScore) {
        bestScore = sc;
        best = list[i];
      }
    }
    return best;
  }

  async function queryRecordTemplates(task) {
    if (!task || !task.declareSeListId) {
      return { ok: false, message: '缺少任务ID', templates: [], recommendedId: '' };
    }
    const { token, apiBase } = getAuthContext();
    if (!token) {
      return { ok: false, message: '未读取到登录 token', templates: [], recommendedId: '' };
    }
    const seType = encodeURIComponent(String(task.seType || '3000'));
    const examType = encodeURIComponent(String(task.examineType || 'dq'));
    const id = encodeURIComponent(String(task.declareSeListId));
    const dicRes = await apiGetJson(
      `${apiBase}/app/queryRecordDic?seType=${seType}&examType=${examType}&declareSeListId=${id}`,
      token
    );
    if (!dicRes || !dicRes.success || !Array.isArray(dicRes.result) || !dicRes.result.length) {
      return { ok: false, message: (dicRes && dicRes.message) || '未获取到可用原始记录模板', templates: [], recommendedId: '' };
    }
    const templates = dicRes.result
      .filter((x) => x && x.id && x.reportModalName)
      .map((x) => ({ id: String(x.id), name: String(x.reportModalName) }));
    const best = pickBestRecordTemplate(dicRes.result);
    return {
      ok: templates.length > 0,
      templates,
      recommendedId: best && best.id ? String(best.id) : (templates[0] ? templates[0].id : '')
    };
  }

  async function resolveTaskEditUrl(task, opts = {}) {
    if (!task || !task.declareSeListId) {
      return { ok: false, message: '缺少任务ID (declareSeListId)' };
    }
    const { token, apiBase, contextPath } = getAuthContext();
    if (!token) {
      return { ok: false, message: '未读取到登录 token，请确认已登录平台' };
    }
    const id = encodeURIComponent(String(task.declareSeListId));

    // 1. 查询已有原始记录模板（严格区分接口报错与确定未建记录）
    let reportModalId = '';
    let createdNew = false;
    try {
      const recRes = await apiGetJson(`${apiBase}/report/reportInfoTree/getRecordByDeclareSeListId?declareSeListId=${id}`, token);
      if (recRes && recRes.success && recRes.result && recRes.result.reportModalId) {
        reportModalId = String(recRes.result.reportModalId);
      }
    } catch (err) {
      return { ok: false, message: `查询已有原始记录失败(${err && err.message ? err.message : '网络异常'})，已跳过` };
    }

    // 2. 若未建立原始记录，仅在显式允许新建且确认为曳引直梯定检时按所选模板创建
    if (!reportModalId) {
      if (isNonTractionElevator(task)) {
        return { ok: false, message: `非曳引直梯（${task.deviceType || task.seName || task.seKindView}），已自动跳过` };
      }
      if (task.examineType && task.examineType !== 'dq') {
        return { ok: false, message: `非定期检验任务（${task.examineTypeView || task.examineType}），已自动跳过` };
      }
      if (opts && opts.allowCreateBlank === true && opts.templateId) {
        reportModalId = String(opts.templateId).trim();
        createdNew = true;
      }
      if (!reportModalId) {
        return { ok: false, message: '尚未建立原始记录（请先在面板选择模板并勾选“允许新建原始记录”）' };
      }
    }

    // 3. 初始化/读取原始记录树
    const treeRes = await apiGetJson(
      `${apiBase}/report/reportInfoTree/initReportTree?declareSeListId=${id}&reportModalId=${encodeURIComponent(reportModalId)}&treeType=record`,
      token
    );
    if (!treeRes || !treeRes.success || !Array.isArray(treeRes.result) || !treeRes.result[0] || !Array.isArray(treeRes.result[0].children) || !treeRes.result[0].children.length) {
      return { ok: false, message: (treeRes && treeRes.message) || '初始化原始记录树失败' };
    }
    const children = treeRes.result[0].children;
    const mainNode = children.find((c) => c && String(c.type) === '0') || children[0];

    // 4. 校验并获取 docId
    const chkRes = await apiGetJson(
      `${apiBase}/report/reportInfoContent/checkContent?reportInfoTreeId=${encodeURIComponent(mainNode.id)}&reportModalListId=${encodeURIComponent(mainNode.reportModalListId || '')}`,
      token
    );
    if (!chkRes || !chkRes.success || !chkRes.result) {
      return { ok: false, message: (chkRes && chkRes.message) || '校验原始记录编辑权限失败' };
    }
    const info = chkRes.result;
    if (!info.ifCanEditReport || !info.id) {
      return { ok: false, message: '当前任务不可编辑原始记录（可能为只读或离线PDF）' };
    }

    const docId = String(info.id);
    const editUrl = `${contextPath}/x-report/edit?id=${encodeURIComponent(docId)}&__token__=${encodeURIComponent(token)}&__dataDocContent__=content&uuid=${makeUuid()}`;
    return { ok: true, docId, editUrl, createdNew };
  }

  window.addEventListener('message', async function (event) {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== 'taian-mytask-helper') return;

    const reply = (ok, detail) => {
      window.postMessage(
        { source: 'taian-mytask-bridge', reqId: msg.reqId, ok, detail },
        '*'
      );
    };

    try {
      if (msg.action === 'inspectTasks') {
        reply(true, inspectTasks());
      } else if (msg.action === 'queryRecordTemplates') {
        const r = await queryRecordTemplates(msg.task);
        reply(Boolean(r && r.ok), r);
      } else if (msg.action === 'resolveTaskEditUrl') {
        const r = await resolveTaskEditUrl(msg.task, msg.options || {});
        reply(Boolean(r && r.ok), r);
      } else if (msg.action === 'refreshMyTaskTable') {
        const vm = findMyTaskVm();
        if (vm && typeof vm.loadData === 'function') {
          vm.loadData();
          reply(true, 'refreshed');
        } else {
          reply(false, 'loadData not found');
        }
      }
    } catch (err) {
      reply(false, err && err.message ? err.message : String(err));
    }
  });
})();
