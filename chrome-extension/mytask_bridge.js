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
      deviceType: String(row.seNameReport || row.seName || '').trim(),
      model: String(row.seModel || '').trim(),
      paramView: String(row.paramView || '').trim(),
      testBookNum: String(row.testBookNum || '').trim(),
      contactName: String(row.linkManDeclareForm || '').trim(),
      contactPhone: String(row.linkManPhoneDeclareForm || '').trim(),
      taskNodeName: String(row.taskNodeName || '').trim()
    };
  }

  function findMyTaskVm() {
    let best = null;
    const nodes = document.querySelectorAll('*');
    for (let i = 0; i < nodes.length; i++) {
      const vm = nodes[i].__vue__;
      if (!vm || typeof vm !== 'object') continue;
      if (!Array.isArray(vm.dataSource)) continue;
      const sample = vm.dataSource[0];
      const hasCode = sample && typeof sample === 'object' && ('declareSeCode' in sample);
      const hasSelection = Array.isArray(vm.selectionRows);
      if (hasCode && hasSelection) {
        return vm;
      }
      if (hasCode && !best) {
        best = vm;
      }
    }
    return best;
  }

  function extractTasksFromDomFallback() {
    const trs = Array.from(document.querySelectorAll('.ant-table-tbody tr'));
    const allRows = [];
    const selectedRows = [];
    trs.forEach((tr) => {
      const text = tr.innerText || '';
      const m = text.match(/(\d{12,18})/);
      if (!m) return;
      const parsed = cleanAcceptanceCode(m[1]);
      const rowKey = tr.getAttribute('data-row-key') || '';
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
        deviceType: '',
        model: '',
        paramView: '',
        testBookNum: '',
        contactName: '',
        contactPhone: '',
        taskNodeName: ''
      };
      allRows.push(item);
      if (isSelected) selectedRows.push(item);
    });
    return { source: 'dom', allRows, selectedRows };
  }

  function inspectTasks() {
    const isHashMyTask = (location.hash || '').includes('/declare/myTask');
    const vm = findMyTaskVm();
    if (vm) {
      const allRows = (vm.dataSource || []).map(normalizeRow).filter(Boolean);
      const selectedRows = (Array.isArray(vm.selectionRows) ? vm.selectionRows : [])
        .map(normalizeRow)
        .filter(Boolean);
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
