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
      model: String(row.seModel || '').trim(),
      paramView: String(row.paramView || '').trim(),
      testBookNum: String(row.testBookNum || '').trim(),
      contactName: String(row.linkManDeclareForm || '').trim(),
      contactPhone: String(row.linkManPhoneDeclareForm || '').trim(),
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

  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== 'taian-mytask-helper' || msg.action !== 'inspectTasks') return;
    try {
      const result = inspectTasks();
      window.postMessage(
        { source: 'taian-mytask-bridge', reqId: msg.reqId, ok: true, detail: result },
        '*'
      );
    } catch (err) {
      window.postMessage(
        { source: 'taian-mytask-bridge', reqId: msg.reqId, ok: false, detail: err.message || String(err) },
        '*'
      );
    }
  });
})();
