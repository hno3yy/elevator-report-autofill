(function () {
  'use strict';
  if (window.__TAIAN_SPREADSHEET_BRIDGE__) return;
  window.__TAIAN_SPREADSHEET_BRIDGE__ = true;

  function fillLuckysheet(startRow, rows) {
    if (!window.luckysheet || typeof window.luckysheet.setCellValue !== 'function') return false;
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        window.luckysheet.setCellValue(startRow + r, c, String(rows[r][c]));
      }
    }
    if (typeof window.luckysheet.refresh === 'function') {
      window.luckysheet.refresh();
    }
    return true;
  }

  function fillXSpreadsheet(startRow, rows) {
    const inst = window.xs || window.x_spreadsheet_instance || window.spreadsheet;
    if (!inst || typeof inst.cellText !== 'function') return false;
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        inst.cellText(startRow + r, c, String(rows[r][c]));
      }
    }
    if (typeof inst.reRender === 'function') inst.reRender();
    return true;
  }

  function fillHandsontable(startRow, rows) {
    const inst = window.hot || window.hotInstance;
    if (!inst || typeof inst.setDataAtCell !== 'function') return false;
    const changes = [];
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        changes.push([startRow + r, c, String(rows[r][c])]);
      }
    }
    inst.setDataAtCell(changes);
    return true;
  }

  function fillSpreadJS(startRow, rows) {
    const spread = window.spread || (window.GC && window.GC.Spread && window.GC.Spread.Sheets && typeof window.GC.Spread.Sheets.findControl === 'function'
      ? window.GC.Spread.Sheets.findControl(document.querySelector('[gcuielement="gcSpread"]') || document.body)
      : null);
    if (!spread || typeof spread.getActiveSheet !== 'function') return false;
    const sheet = spread.getActiveSheet();
    if (!sheet || typeof sheet.setValue !== 'function') return false;
    if (typeof sheet.suspendPaint === 'function') sheet.suspendPaint();
    try {
      for (let r = 0; r < rows.length; r++) {
        for (let c = 0; c < rows[r].length; c++) {
          sheet.setValue(startRow + r, c, String(rows[r][c]));
        }
      }
    } finally {
      if (typeof sheet.resumePaint === 'function') sheet.resumePaint();
    }
    return true;
  }

  function fillJspreadsheet(startRow, rows) {
    const el = document.querySelector('.jexcel_container');
    const inst = window.jexcelInstance || (el && (el.jexcel || el.jspreadsheet));
    if (!inst || typeof inst.setValueFromCoords !== 'function') return false;
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        inst.setValueFromCoords(c, startRow + r, String(rows[r][c]));
      }
    }
    return true;
  }

  function fillHtmlInputs(startRow, rows) {
    const tables = Array.from(document.querySelectorAll('table'));
    for (const table of tables) {
      const trs = Array.from(table.querySelectorAll('tr'));
      if (trs.length <= startRow) continue;
      let filled = 0;
      for (let r = 0; r < rows.length; r++) {
        const tr = trs[startRow + r];
        if (!tr) break;
        const inputs = Array.from(tr.querySelectorAll('input, textarea'));
        if (inputs.length < rows[r].length) continue;
        for (let c = 0; c < rows[r].length; c++) {
          inputs[c].value = String(rows[r][c]);
          inputs[c].dispatchEvent(new Event('input', { bubbles: true }));
          inputs[c].dispatchEvent(new Event('change', { bubbles: true }));
          filled += 1;
        }
      }
      if (filled > 0) return true;
    }
    return false;
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== 'taian-spreadsheet-helper' || msg.action !== 'fill') return;

    const startRow = Number(msg.startRow) || 0;
    const rows = Array.isArray(msg.rows) ? msg.rows : [];
    let method = null;

    try {
      if (fillLuckysheet(startRow, rows)) method = 'Luckysheet';
      else if (fillXSpreadsheet(startRow, rows)) method = 'x-spreadsheet';
      else if (fillHandsontable(startRow, rows)) method = 'Handsontable';
      else if (fillSpreadJS(startRow, rows)) method = 'SpreadJS';
      else if (fillJspreadsheet(startRow, rows)) method = 'Jspreadsheet';
      else if (fillHtmlInputs(startRow, rows)) method = 'HTML表格输入框';
    } catch (e) {
      window.postMessage(
        { source: 'taian-spreadsheet-bridge', reqId: msg.reqId, ok: false, error: e.message || String(e) },
        '*'
      );
      return;
    }

    window.postMessage(
      { source: 'taian-spreadsheet-bridge', reqId: msg.reqId, ok: Boolean(method), method: method || '' },
      '*'
    );
  });
})();
