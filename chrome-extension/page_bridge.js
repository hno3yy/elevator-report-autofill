(function () {
  'use strict';
  if (window.__TAIAN_AUTOFILL_PAGE_BRIDGE__) return;
  window.__TAIAN_AUTOFILL_PAGE_BRIDGE__ = true;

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
          detail: detail || ''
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
        case 'ping':
          reply(true, {
            hasLoadFrameById: typeof window.loadFrameById === 'function',
            hasOnRequiredData: typeof window.onRequiredData === 'function',
            hasOnRequiredDataDT: typeof window.onRequiredDataDT === 'function'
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
