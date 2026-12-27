(function () {
  'use strict';
  if (window.__TAIAN_AUTOFILL_PAGE_BRIDGE__) return;
  window.__TAIAN_AUTOFILL_PAGE_BRIDGE__ = true;

  function findActiveReportEditorVm() {
    let parentWin = null;
    try {
      parentWin = window.parent;
      if (!parentWin || parentWin === window || !parentWin.document) return null;
    } catch {
      return null;
    }

    let fallbackVm = null;
    try {
      const nodes = parentWin.document.querySelectorAll('*');
      for (let i = 0; i < nodes.length; i++) {
        const vm = nodes[i].__vue__;
        if (!vm || typeof vm !== 'object') continue;
        // 优先匹配 ReportEditorModal（同时具有 record.taskId 和 loadImages）
        if (vm.record && vm.record.taskId && typeof vm.loadImages === 'function') {
          if (vm.visible === true) return vm;
          if (!fallbackVm) fallbackVm = vm;
        }
      }
      // 兜底：若祖先组件链存在 taskId / declareSeListId
      if (!fallbackVm) {
        for (let i = 0; i < nodes.length; i++) {
          const vm = nodes[i].__vue__;
          if (!vm || typeof vm !== 'object') continue;
          if (vm.visible === true && vm.record && (vm.record.taskId || vm.record.declareSeListId)) {
            fallbackVm = vm;
            break;
          }
        }
      }
    } catch {
      return fallbackVm;
    }
    return fallbackVm;
  }

  function lookupTaskRowInParent(parentWin, taskId) {
    try {
      const nodes = parentWin.document.querySelectorAll('*');
      for (let i = 0; i < nodes.length; i++) {
        const vm = nodes[i].__vue__;
        if (!vm || typeof vm !== 'object') continue;
        const pools = [];
        if (Array.isArray(vm.dataSource)) pools.push(vm.dataSource);
        if (Array.isArray(vm.selectionRows)) pools.push(vm.selectionRows);
        for (const list of pools) {
          for (let j = 0; j < list.length; j++) {
            const r = list[j];
            if (r && String(r.id || '') === taskId) {
              const raw = String(r.declareSeCode || '').trim();
              const m = raw.match(/(\d{12,18})/);
              const code = m ? m[1] : raw.replace(/\s+/g, '');
              return {
                declareSeCode: code,
                flowNo: code.length >= 12 ? code.slice(0, -3) : '',
                taskSeq: code.length >= 12 ? code.slice(-3) : '',
                companyName: String(r.useUnitName || r.unitNameDeclareForm || '').trim(),
                regCode: String(r.seCode || '').trim()
              };
            }
          }
        }
      }
    } catch {
      return null;
    }
    return null;
  }

  function extractParentTaskContext() {
    const vm = findActiveReportEditorVm();
    if (!vm) return null;
    const taskId = String((vm.record && (vm.record.taskId || vm.record.declareSeListId)) || '').trim();
    if (!taskId) return null;
    const images = Array.isArray(vm.images) ? vm.images : [];
    let extra = null;
    try {
      extra = lookupTaskRowInParent(window.parent, taskId);
    } catch {
      extra = null;
    }
    const fallbackCodeRaw = String((vm.record && vm.record.declareSeCode) || '').trim();
    const fm = fallbackCodeRaw.match(/(\d{12,18})/);
    const fallbackCode = fm ? fm[1] : '';
    const declareSeCode = (extra && extra.declareSeCode) || fallbackCode;
    return {
      declareSeListId: taskId,
      declareSeCode,
      flowNo: (extra && extra.flowNo) || (declareSeCode.length >= 12 ? declareSeCode.slice(0, -3) : ''),
      taskSeq: (extra && extra.taskSeq) || (declareSeCode.length >= 12 ? declareSeCode.slice(-3) : ''),
      companyName: (extra && extra.companyName) || '',
      regCode: (extra && extra.regCode) || '',
      existingCount: images.length,
      treeType: String((vm.record && vm.record.treeType) || ''),
      canRefresh: typeof vm.loadImages === 'function'
    };
  }

  window.addEventListener('message', function (event) {
    if (event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.source !== 'taian-autofill-content') return;

    const reply = (ok, detail) => {
      window.postMessage(
        {
          source: 'taian-autofill-page',
          reqId: msg.reqId,
          action: msg.action,
          ok: ok,
          detail: detail !== undefined ? detail : ''
        },
        '*'
      );
    };

    try {
      switch (msg.action) {
        case 'loadFrameById':
          if (typeof window.loadFrameById === 'function') {
            window.loadFrameById(msg.frameOid);
            reply(true, 'called loadFrameById');
          } else {
            reply(false, 'loadFrameById not found');
          }
          break;
        case 'onRequiredData':
          if (typeof window.onRequiredData === 'function') {
            window.onRequiredData(msg.oid, msg.fieldType);
            reply(true);
          } else {
            reply(false, 'onRequiredData not found');
          }
          break;
        case 'onRequiredDataDT':
          if (typeof window.onRequiredDataDT === 'function') {
            window.onRequiredDataDT(msg.oid, msg.value);
            reply(true);
          } else {
            reply(false, 'onRequiredDataDT not found');
          }
          break;
        case 'getParentTaskContext': {
          const ctx = extractParentTaskContext();
          if (ctx) reply(true, ctx);
          else reply(false, 'parent ReportEditorModal not found');
          break;
        }
        case 'refreshParentImages': {
          const vm = findActiveReportEditorVm();
          if (vm && typeof vm.loadImages === 'function') {
            vm.loadImages();
            reply(true, 'called vm.loadImages()');
          } else {
            reply(false, 'vm.loadImages not found');
          }
          break;
        }
        case 'saveReportForm': {
          const form = document.getElementById('xreport_main_form');
          if (!form) {
            reply(false, 'xreport_main_form not found');
            break;
          }
          const formData = (window.$ && typeof window.$ === 'function')
            ? window.$('#xreport_main_form').serialize()
            : new URLSearchParams(new FormData(form)).toString();
          const appHostUrl = (document.getElementById('hd_app_host_') || {}).value || '';
          const baseUrl = (document.getElementById('hd__contextPath__') || {}).value || '';
          const token = (document.getElementById('hd__token__') || {}).value || '';
          const v = (document.getElementById('hd__v__') || {}).value || 'null';
          const seiDb = (document.getElementById('hd__seiDb__') || {}).value || 'null';
          if (!token) {
            reply(false, 'missing token');
            break;
          }
          fetch(`${appHostUrl || baseUrl}/report/reportInfoContent/save`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
              'X-Access-Token': token,
              '_v_': v,
              'X-TO-SEI-DB': seiDb
            },
            body: formData
          })
            .then((r) => r.json())
            .then((data) => {
              const ok = Boolean(data && data.result);
              reply(ok, { result: ok, msg: (data && data.msg) || (ok ? '保存成功' : '服务端拒绝保存') });
            })
            .catch((err) => {
              reply(false, { result: false, msg: err && err.message ? err.message : String(err) });
            });
          break;
        }
        case 'ping':
          reply(true, {
            hasLoadFrameById: typeof window.loadFrameById === 'function',
            hasOnRequiredData: typeof window.onRequiredData === 'function',
            hasOnRequiredDataDT: typeof window.onRequiredDataDT === 'function',
            parentTask: extractParentTaskContext()
          });
          break;
        default:
          reply(false, 'unknown action');
      }
    } catch (err) {
      reply(false, err && err.message ? err.message : String(err));
    }
  });
})();
