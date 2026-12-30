(function () {
  'use strict';

  const Rules = window.TaianElevatorRules;
  const Xls = window.TaianXlsBuilder;
  if (!Rules || !Xls) return;

  // 仅在包含原始记录主表单及检验结果项的页面注入
  const mainForm = document.getElementById('xreport_main_form');
  const hasJyjg = document.querySelector('[meta_data^="[JYJG-"]');
  if (!mainForm || !hasJyjg) return;
  if (document.getElementById('taian-autofill-root')) return;

  const STORAGE_KEYS = {
    PANEL_EXPANDED: 'panelExpanded',
    DEFAULTS: 'defaultFields',
    APPENDIX_SETTINGS: 'appendixSettings',
    COMPANY_PROFILES: 'companyProfiles',
    FLOW_PROFILES: 'flowProfiles',
    IMPORTED_RECORDS: 'importedRecords',
    LAST_APPENDIX_TABLES: 'lastAppendixTables'
  };

  const ENABLE_PHOTO_FEATURE = false; // 暂缓启用照片上传（保留代码，后续改 true 即可恢复）
  const DEFAULT_INSTRUMENT_PRESET = Rules.DEFAULT_INSTRUMENT_PRESET;

  const state = {
    expanded: true,
    switches: Object.assign({}, Rules.DEFAULT_SWITCHES),
    ageYearsOverride: '',
    defaults: {
      instrument: DEFAULT_INSTRUMENT_PRESET,
      note: '-',
      inspectionDate: Rules.formatDateIso(new Date()),
      syncAllDates: true,
      fillDashForEmpty: true,
      forceRemarkDash: false,
      autoUploadAppendix: false,
      autoUploadPhotos: false
    },
    appendix: Object.assign({}, Rules.DEFAULT_APPENDIX_SETTINGS),
    floorConfig: {
      floorStart: '',
      floorEnd: '',
      missingFloors: '',
      throughDoors: ''
    },
    photos: {
      devicePhoto: '',
      inspectorPhoto: '',
      parentTask: null
    },
    companyProfiles: {},
    flowProfiles: {},
    importedRecords: [],
    matchedIndex: -1,
    matchInfo: null,
    pageInfo: {},
    prediction: null,
    totalFloorsOverride: null,
    lastAppendix1Rows: null,
    lastAppendix2Rows: null,
    lastAppendixFingerprint: ''
  };

  // ---------------- Storage 封装 ----------------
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

  // ---------------- MAIN world 通信桥 ----------------
  function callPageBridge(action, payload, timeoutMs = 800) {
    return new Promise((resolve) => {
      const reqId = `ta_${Date.now()}_${Math.random().toString(36).slice(2)}`;
      const timer = setTimeout(() => {
        window.removeEventListener('message', onMsg);
        resolve({ ok: false, detail: 'timeout' });
      }, timeoutMs);

      function onMsg(event) {
        if (event.source !== window) return;
        const d = event.data;
        if (!d || d.source !== 'taian-autofill-page' || d.reqId !== reqId) return;
        clearTimeout(timer);
        window.removeEventListener('message', onMsg);
        resolve(d);
      }

      window.addEventListener('message', onMsg);
      window.postMessage(
        Object.assign({ source: 'taian-autofill-content', action, reqId }, payload || {}),
        '*'
      );
    });
  }

  // ---------------- DOM 读取/写入助手 ----------------
  function getMetaElements(metaName) {
    const attr = metaName.startsWith('[') ? metaName : `[${metaName}]`;
    return Array.from(document.querySelectorAll(`[meta_data="${attr}"]`));
  }

  function getMetaValue(metaName) {
    const els = getMetaElements(metaName);
    if (!els.length) return '';
    const el = els[0];
    return String(el.value !== undefined ? el.value : (el.textContent || '')).trim();
  }

  function getOidFromElement(el) {
    if (!el) return '';
    const oidAttr = el.getAttribute('oid');
    if (oidAttr) return oidAttr;
    const id = el.getAttribute('id') || '';
    const m = id.match(/^_dc__(?:in|sct|dt)_(.+)$/);
    return m ? m[1] : '';
  }

  function dispatchFormEvents(el) {
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new FocusEvent('blur', { bubbles: true }));
  }

  function closeEditableSelectDropdown(el) {
    el.classList.remove('open');
    const parent = el.parentElement;
    if (!parent) return;
    parent.querySelectorAll('ul.es-list').forEach((ul) => {
      ul.style.display = 'none';
    });
  }

  function setMetaValue(metaName, value, opts = {}) {
    const els = getMetaElements(metaName);
    if (!els.length) return 0;
    const valStr = value === null || value === undefined ? '' : String(value);

    els.forEach((el) => {
      const id = el.getAttribute('id') || '';
      const isDate = id.startsWith('_dc__dt_');
      const isEditableSelect = el.classList.contains('_sct_filter') || el.classList.contains('es-input');
      const oid = getOidFromElement(el);

      el.value = valStr;
      if (el.tagName === 'TEXTAREA') {
        el.textContent = valStr;
      }

      if (valStr !== '') {
        el.classList.remove('cellRequiredDataBg');
      } else if (opts.markRequiredIfEmpty) {
        el.classList.add('cellRequiredDataBg');
      }

      if (isDate) {
        const cfgId = el.getAttribute('relation-id') || `${id}_config`;
        const cfgEl = document.getElementById(cfgId);
        if (cfgEl && /^\d{4}年\d{2}月\d{2}日$/.test(valStr)) {
          try {
            const cfg = cfgEl.value ? JSON.parse(cfgEl.value) : {};
            cfg.type = 'date';
            cfg.format = 'yyyy年MM月dd日';
            cfgEl.value = JSON.stringify(cfg);
            cfgEl.textContent = cfgEl.value;
          } catch {
            // ignore config parse error
          }
        } else if (cfgEl && /^\d{4}年\d{2}月$/.test(valStr)) {
          try {
            const cfg = cfgEl.value ? JSON.parse(cfgEl.value) : {};
            cfg.type = 'month';
            cfg.format = 'yyyy年MM月';
            cfgEl.value = JSON.stringify(cfg);
            cfgEl.textContent = cfgEl.value;
          } catch {
            // ignore config parse error
          }
        }
        dispatchFormEvents(el);
        if (oid) {
          callPageBridge('onRequiredDataDT', { oid, value: valStr });
        }
      } else if (isEditableSelect) {
        dispatchFormEvents(el);
        closeEditableSelectDropdown(el);
        el.classList.remove('cellRequiredDataBg');
        if (oid) {
          callPageBridge('onRequiredData', { oid, fieldType: 'sct' });
        }
      } else {
        dispatchFormEvents(el);
        if (oid && valStr !== '') {
          callPageBridge('onRequiredData', { oid, fieldType: 'in' });
        }
      }
    });

    return els.length;
  }

  function readPageInfo() {
    const info = {
      reportNo: getMetaValue('报告编号'),
      companyName: getMetaValue('使用单位名称'),
      creditCode: getMetaValue('统一社会信用代码'),
      safetyManager: getMetaValue('安全管理人员'),
      certNo: getMetaValue('使用登记证编号'),
      productNo: getMetaValue('产品编号'),
      unitNo: getMetaValue('单位内编号'),
      deviceType: getMetaValue('设备品种'),
      mfgDateStr: getMetaValue('制造日期'),
      floorsRaw: getMetaValue('层'),
      floors: Math.max(1, parseInt(getMetaValue('层'), 10) || 1),
      stationsRaw: getMetaValue('站'),
      stations: Math.max(1, parseInt(getMetaValue('站'), 10) || parseInt(getMetaValue('层'), 10) || 1),
      doorsRaw: getMetaValue('门'),
      doors: Math.max(1, parseInt(getMetaValue('门'), 10) || parseInt(getMetaValue('层'), 10) || 1),
      regCode: getMetaValue('注册代码'),
      instrument: getMetaValue('主要检验仪器和设备'),
      note: getMetaValue('记事栏'),
      inspectionDate: getMetaValue('检验日期'),
      docId: (document.getElementById('hd_docId__') || {}).value || '',
      tempId: (document.getElementById('hd__tempId__') || {}).value || '',
      token: (document.getElementById('hd__token__') || {}).value || ''
    };
    state.pageInfo = info;
    state.prediction = Rules.predictFromPageInfo({
      mfgDateStr: info.mfgDateStr,
      deviceType: info.deviceType,
      referenceDate: new Date()
    });
    return info;
  }

  function getEffectiveTotalFloors() {
    const n = parseInt(state.totalFloorsOverride, 10);
    if (Number.isFinite(n) && n >= 1) return n;
    return Math.max(1, parseInt(state.pageInfo.floors, 10) || 1);
  }

  function getEffectiveFloorList() {
    const fc = state.floorConfig || {};
    const hasCustom = String(fc.floorStart || '').trim() !== '' && String(fc.floorEnd || '').trim() !== '';
    return Rules.buildRealFloorList({
      floorStart: hasCustom ? fc.floorStart : '',
      floorEnd: hasCustom ? fc.floorEnd : '',
      missingFloors: fc.missingFloors || '',
      throughDoors: fc.throughDoors || '',
      totalFloors: getEffectiveTotalFloors()
    });
  }

  // ---------------- 使用单位自动记忆与填充 ----------------
  function findCompanyProfileEntry(name) {
    const key = String(name || '').trim();
    if (!key) return null;
    if (state.companyProfiles[key]) {
      return { key, profile: state.companyProfiles[key], exact: true };
    }
    // 兼容手机端简称匹配（如 "万厦居业" -> "深圳市万厦居业有限公司泰安分公司"）
    const keys = Object.keys(state.companyProfiles);
    for (const k of keys) {
      if (Rules.companiesMatch(k, key)) {
        return { key: k, profile: state.companyProfiles[k], exact: false };
      }
    }
    return null;
  }

  function getCompanyProfile(name) {
    const hit = findCompanyProfileEntry(name);
    return hit ? hit.profile : null;
  }

  async function mergeImportedUnitMeta(unitMeta) {
    if (!unitMeta || typeof unitMeta !== 'object') return 0;
    let mergedCount = 0;
    const keys = Object.keys(unitMeta);
    keys.forEach((rawName) => {
      const name = String(rawName || '').trim();
      const meta = unitMeta[rawName];
      if (!name || !meta || typeof meta !== 'object') return;
      const mgr = String(meta.safetyManager || '').trim();
      const credit = String(meta.creditCode || '').trim();
      const maintUnit = String(meta.maintUnit || '').trim();
      const maintPhone = String(meta.maintPhone || '').trim();
      const inspectorPhoto = typeof meta.inspectorPhoto === 'string' && meta.inspectorPhoto.startsWith('data:image/')
        ? meta.inspectorPhoto
        : '';
      if (!mgr && !credit && !maintUnit && !maintPhone && !inspectorPhoto) return;

      const existingHit = findCompanyProfileEntry(name);
      const targetKey = existingHit && existingHit.exact ? existingHit.key : name;
      const prev = state.companyProfiles[targetKey] || {};
      state.companyProfiles[targetKey] = {
        creditCode: credit || prev.creditCode || '',
        safetyManager: mgr || prev.safetyManager || '',
        maintUnit: maintUnit || prev.maintUnit || '',
        maintPhone: maintPhone || prev.maintPhone || '',
        inspectorPhoto: inspectorPhoto || prev.inspectorPhoto || '',
        updatedAt: new Date().toISOString()
      };
      mergedCount += 1;
    });

    if (mergedCount > 0) {
      await storageSet({ [STORAGE_KEYS.COMPANY_PROFILES]: state.companyProfiles });
      renderCompanySection();
    }
    return mergedCount;
  }

  async function mergeImportedFlowMeta(flowMeta) {
    if (!flowMeta || typeof flowMeta !== 'object') return 0;
    let mergedCount = 0;
    Object.keys(flowMeta).forEach((rawFlow) => {
      const flowNo = String(rawFlow || '').trim();
      const meta = flowMeta[rawFlow];
      if (!flowNo || !meta || typeof meta !== 'object') return;
      const mgr = String(meta.safetyManager || '').trim();
      const credit = String(meta.creditCode || '').trim();
      const maintUnit = String(meta.maintUnit || '').trim();
      const maintPhone = String(meta.maintPhone || '').trim();
      const inspectorPhoto = typeof meta.inspectorPhoto === 'string' && meta.inspectorPhoto.startsWith('data:image/')
        ? meta.inspectorPhoto
        : '';
      const companyName = String(meta.companyName || '').trim();
      if (!mgr && !credit && !maintUnit && !maintPhone && !inspectorPhoto && !companyName) return;
      const prev = state.flowProfiles[flowNo] || {};
      state.flowProfiles[flowNo] = {
        flowNo,
        companyName: companyName || prev.companyName || '',
        safetyManager: mgr || prev.safetyManager || '',
        creditCode: credit || prev.creditCode || '',
        maintUnit: maintUnit || prev.maintUnit || '',
        maintPhone: maintPhone || prev.maintPhone || '',
        inspectorPhoto: inspectorPhoto || prev.inspectorPhoto || '',
        updatedAt: new Date().toISOString()
      };
      mergedCount += 1;
    });
    if (mergedCount > 0) {
      await storageSet({ [STORAGE_KEYS.FLOW_PROFILES]: state.flowProfiles });
    }
    return mergedCount;
  }

  function getActiveFlowNo() {
    const ctx = state.photos.parentTask;
    if (ctx && ctx.flowNo) return ctx.flowNo;
    if (state.matchedIndex >= 0 && state.importedRecords[state.matchedIndex]) {
      return state.importedRecords[state.matchedIndex].flowNo || '';
    }
    return '';
  }

  async function saveCompanyProfile(name, creditCode, safetyManager, silent = false, extra = {}) {
    const key = String(name || '').trim();
    if (!key) {
      if (!silent) showStatus('页面未读取到[使用单位名称]，无法记忆', 'warn');
      return false;
    }
    const existing = state.companyProfiles[key] || {};
    const nextCredit = creditCode !== undefined ? String(creditCode || '').trim() : (existing.creditCode || '');
    const nextManager = safetyManager !== undefined ? String(safetyManager || '').trim() : (existing.safetyManager || '');
    const nextMaintUnit = extra.maintUnit !== undefined ? String(extra.maintUnit || '').trim() : (existing.maintUnit || '');
    const nextMaintPhone = extra.maintPhone !== undefined ? String(extra.maintPhone || '').trim() : (existing.maintPhone || '');
    if (!nextCredit && !nextManager && !nextMaintUnit && !nextMaintPhone) {
      if (!silent) showStatus('单位信用代码、安全员、维保信息均为空，未保存', 'warn');
      return false;
    }
    state.companyProfiles[key] = {
      creditCode: nextCredit || existing.creditCode || '',
      safetyManager: nextManager || existing.safetyManager || '',
      maintUnit: nextMaintUnit || existing.maintUnit || '',
      maintPhone: nextMaintPhone || existing.maintPhone || '',
      inspectorPhoto: existing.inspectorPhoto || '',
      updatedAt: new Date().toISOString()
    };
    const flowNo = getActiveFlowNo();
    if (flowNo && (nextCredit || nextManager || nextMaintUnit || nextMaintPhone)) {
      const prevF = state.flowProfiles[flowNo] || {};
      state.flowProfiles[flowNo] = {
        flowNo,
        companyName: prevF.companyName || key,
        safetyManager: nextManager || prevF.safetyManager || '',
        creditCode: nextCredit || prevF.creditCode || '',
        maintUnit: nextMaintUnit || prevF.maintUnit || '',
        maintPhone: nextMaintPhone || prevF.maintPhone || '',
        inspectorPhoto: prevF.inspectorPhoto || '',
        updatedAt: new Date().toISOString()
      };
      await storageSet({ [STORAGE_KEYS.FLOW_PROFILES]: state.flowProfiles });
    }
    await storageSet({ [STORAGE_KEYS.COMPANY_PROFILES]: state.companyProfiles });
    renderCompanySection();
    if (!silent) {
      showStatus(`已记住单位信息：${key}`, 'success');
    }
    return true;
  }

  function applyCompanyProfileIfEmpty(forceLog = false, explicitOverrides = null) {
    const companyName = getMetaValue('使用单位名称');
    const flowNo = getActiveFlowNo();
    const flowProf = flowNo ? state.flowProfiles[flowNo] : null;
    const compProf = companyName ? getCompanyProfile(companyName) : null;
    const ov = explicitOverrides || {};
    if (!flowProf && !compProf && !ov.creditCode && !ov.maintUnit && !ov.maintPhone && !ov.safetyManager) {
      return { filled: [] };
    }

    const filled = [];
    const fillEmptyOnly = Boolean(ov.onlyFillEmpty);
    const isBlankLike = (v) => {
      const s = String(v || '').trim();
      return !s || s === '/' || s === '-';
    };
    const curCredit = getMetaValue('统一社会信用代码');
    const curManager = getMetaValue('安全管理人员');
    const curMaintUnit = getMetaValue('维护保养单位名称');
    const curMaintPhone = getMetaValue('维护保养单位电话');

    const creditVal = String(ov.creditCode || (flowProf && flowProf.creditCode) || (compProf && compProf.creditCode) || '').trim();
    const mgrVal = String(ov.safetyManager || (flowProf && flowProf.safetyManager) || (compProf && compProf.safetyManager) || '').trim();
    const maintUnitVal = String(ov.maintUnit || (flowProf && flowProf.maintUnit) || (compProf && compProf.maintUnit) || '').trim();
    const maintPhoneVal = String(ov.maintPhone || (flowProf && flowProf.maintPhone) || (compProf && compProf.maintPhone) || '').trim();

    if (creditVal && (fillEmptyOnly ? isBlankLike(curCredit) : (!curCredit || ov.creditCode))) {
      setMetaValue('统一社会信用代码', creditVal);
      filled.push('统一社会信用代码');
    }
    if (mgrVal && (fillEmptyOnly ? isBlankLike(curManager) : (!curManager || ov.safetyManager))) {
      setMetaValue('安全管理人员', mgrVal);
      filled.push('安全管理人员');
    }
    if (maintUnitVal && (fillEmptyOnly ? isBlankLike(curMaintUnit) : (isBlankLike(curMaintUnit) || ov.maintUnit))) {
      setMetaValue('维护保养单位名称', maintUnitVal);
      filled.push('维保单位');
    }
    if (maintPhoneVal && (fillEmptyOnly ? isBlankLike(curMaintPhone) : (isBlankLike(curMaintPhone) || ov.maintPhone))) {
      setMetaValue('维护保养单位电话', maintPhoneVal);
      filled.push('维保电话');
    }

    if (filled.length > 0 && forceLog) {
      showStatus(`已自动填充记忆项：${filled.join('、')}`, 'success');
    }
    return { filled, profile: compProf || flowProf };
  }

  function renderCompanyQuickInputs() {
    const companyName = getMetaValue('使用单位名称');
    const flowNo = getActiveFlowNo();
    const flowProf = flowNo ? state.flowProfiles[flowNo] : null;
    const compProf = companyName ? getCompanyProfile(companyName) : null;
    const creditEl = root.querySelector('#ta-inp-credit');
    const muEl = root.querySelector('#ta-inp-maint-unit');
    const mpEl = root.querySelector('#ta-inp-maint-phone');
    if (creditEl && document.activeElement !== creditEl) {
      creditEl.value = getMetaValue('统一社会信用代码') || (flowProf && flowProf.creditCode) || (compProf && compProf.creditCode) || '';
    }
    if (muEl && document.activeElement !== muEl) {
      const pageMu = getMetaValue('维护保养单位名称');
      muEl.value = (pageMu && pageMu !== '/' ? pageMu : '') || (flowProf && flowProf.maintUnit) || (compProf && compProf.maintUnit) || '';
    }
    if (mpEl && document.activeElement !== mpEl) {
      const pageMp = getMetaValue('维护保养单位电话');
      mpEl.value = (pageMp && pageMp !== '/' ? pageMp : '') || (flowProf && flowProf.maintPhone) || (compProf && compProf.maintPhone) || '';
    }
  }

  function bindCompanyAutoMemoryListeners() {
    const targets = ['统一社会信用代码', '安全管理人员'];
    targets.forEach((meta) => {
      getMetaElements(meta).forEach((el) => {
        if (el.dataset.taBoundMemory) return;
        el.dataset.taBoundMemory = '1';
        const handler = () => {
          const companyName = getMetaValue('使用单位名称');
          const creditCode = getMetaValue('统一社会信用代码');
          const safetyManager = getMetaValue('安全管理人员');
          if (companyName && (creditCode || safetyManager)) {
            saveCompanyProfile(companyName, creditCode, safetyManager, true);
          }
        };
        el.addEventListener('change', handler);
        el.addEventListener('blur', handler);
      });
    });
  }

  // ---------------- 附表渲染 & 服务端同步 ----------------
  function escapeHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function buildAppendix1PreviewHtml(rows) {
    const tdBase = 'border:1px solid #333;text-align:center;vertical-align:middle;padding:4px 2px;font-size:10pt;font-family:宋体;color:#000;';
    const head = `
      <table cellpadding="0" cellspacing="0" class="frametable" style="table-layout:auto;border-collapse:collapse;border-spacing:0;margin:0 auto;width:100%;word-break:break-all;">
        <tbody>
          <tr style="height:0.36in;">
            <td rowspan="2" style="${tdBase}width:8%;"><p style="text-align:right;margin:0;">项目</p><p style="text-align:left;margin:0;">层轿门</p></td>
            <td colspan="5" style="${tdBase}">A1.2.7.2</td>
            <td style="${tdBase}">A1.2.7.5</td>
            <td style="${tdBase}">A1.2.7.6</td>
            <td style="${tdBase}">A1.2.7.7</td>
            <td colspan="2" style="${tdBase}">A1.2.7.8</td>
          </tr>
          <tr style="height:0.42in;">
            <td style="${tdBase}">门扇之间</td>
            <td style="${tdBase}">门扇与立柱</td>
            <td style="${tdBase}">门扇与地坎</td>
            <td style="${tdBase}">门扇与门楣</td>
            <td style="${tdBase}">不利点间隙</td>
            <td style="${tdBase}">门的运行和导向</td>
            <td style="${tdBase}">自动关闭层门装置</td>
            <td style="${tdBase}">紧急开锁装置</td>
            <td style="${tdBase}">门的闭合</td>
            <td style="${tdBase}">门的锁紧</td>
          </tr>
          ${rows
            .map(
              (r) => `<tr style="height:0.32in;">${r
                .map((v) => `<td style="${tdBase}">${escapeHtml(v)}</td>`)
                .join('')}</tr>`
            )
            .join('')}
        </tbody>
      </table>`;
    return `<div>${head}</div>`;
  }

  function buildAppendix2PreviewHtml(rows) {
    const tdBase = 'border:1px solid #333;text-align:center;vertical-align:middle;padding:4px 6px;font-size:11pt;font-family:宋体;color:#000;';
    const head = `
      <table cellpadding="0" cellspacing="0" class="frametable" style="table-layout:auto;border-collapse:collapse;border-spacing:0;margin:0 auto;width:100%;word-break:break-all;">
        <tbody>
          <tr style="height:0.42in;">
            <td style="${tdBase}width:30%;"><p style="text-align:right;margin:0;">项目</p><p style="text-align:left;margin:0;">层站</p></td>
            <td style="${tdBase}width:70%;"><p style="margin:0;">A1.2.7.8</p><p style="margin:0;">啮合深度</p></td>
          </tr>
          ${rows
            .map(
              (r) => `<tr style="height:0.32in;">${r
                .map((v) => `<td style="${tdBase}">${escapeHtml(v)}</td>`)
                .join('')}</tr>`
            )
            .join('')}
        </tbody>
      </table>`;
    return `<div>${head}</div>`;
  }

  function extractFrameTimestamp(frameOid) {
    const div = document.getElementById(`frmTabDiv_${frameOid}`);
    if (!div) return String(Date.now());
    const dbl = div.getAttribute('ondblclick') || '';
    const m = dbl.match(/onHandleSpreadsheet\([^,]+,\s*'([^']+)'/);
    return m ? m[1] : String(Date.now());
  }

  function getHeaderQueryString() {
    const v = (document.getElementById('hd__v__') || {}).value || 'null';
    const db = (document.getElementById('hd__seiDb__') || {}).value || 'null';
    return `_v_=${encodeURIComponent(v)}&X-TO-SEI-DB=${encodeURIComponent(db)}`;
  }

  async function uploadAppendixXls(frameOid, xlsBytes, filename) {
    const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
    const docId = (document.getElementById('hd_docId__') || {}).value || '';
    const tempId = (document.getElementById('hd__tempId__') || {}).value || '';
    const token = (document.getElementById('hd__token__') || {}).value || '';
    const innerReport = (document.getElementById('hd_inner_report') || {}).value || 'false';
    const appHost = (document.getElementById('hd_app_host_') || {}).value || '';
    const ctxPath = (document.getElementById('hd__contextPath__') || {}).value || '';
    const v = (document.getElementById('hd__v__') || {}).value || 'null';
    const seiDb = (document.getElementById('hd__seiDb__') || {}).value || 'null';

    if (!isHttp) {
      return { ok: false, reason: 'local_file', message: '离线预览模式：仅本地更新预览' };
    }
    if (!docId || !token) {
      return { ok: false, reason: 'missing_auth', message: '缺少 docId 或 token，跳过自动上传' };
    }

    const div = document.getElementById(`frmTabDiv_${frameOid}`);
    const groupFrmTable = (div && div.getAttribute('group_frm_table')) || '';
    const timestamp = extractFrameTimestamp(frameOid);
    const url = `${appHost || ctxPath}/x-report/spreadsheet/importInfo?${getHeaderQueryString()}`;

    const formData = new FormData();
    const blob = new Blob([xlsBytes], { type: 'application/vnd.ms-excel' });
    formData.append('file', blob, filename);
    formData.append('frameOid', frameOid);
    formData.append('docId', docId);
    formData.append('tempId', tempId);
    formData.append('token', token);
    formData.append('innerReport', innerReport);
    formData.append('groupFrmTable', groupFrmTable);
    formData.append('timestamp', timestamp);

    try {
      const resp = await fetch(url, {
        method: 'POST',
        headers: {
          'X-Access-Token': token,
          '_v_': v,
          'X-TO-SEI-DB': seiDb
        },
        body: formData
      });
      if (!resp.ok) {
        return { ok: false, reason: 'http_error', message: `HTTP ${resp.status}` };
      }
      const data = await resp.json();
      if (data && data.success) {
        await callPageBridge('loadFrameById', { frameOid });
        return { ok: true, message: data.message || '已同步服务端' };
      }
      return { ok: false, reason: 'api_fail', message: (data && data.message) || '服务端拒绝导入' };
    } catch (err) {
      return { ok: false, reason: 'network_error', message: err && err.message ? err.message : String(err) };
    }
  }

  function generateCurrentAppendixData({ reuseIfUnchanged = false } = {}) {
    const floorList = getEffectiveFloorList();
    const sampledFloors = Rules.sampleRealFloors(floorList);
    const isFreight = state.prediction ? state.prediction.isFreight : false;

    const gapMin = isFreight ? state.appendix.freightGapMin : state.appendix.passengerGapMin;
    const gapMax = isFreight ? state.appendix.freightGapMax : state.appendix.passengerGapMax;
    const unfavorableMin = state.switches.doorType === 'side' ? state.appendix.sideGapMin : state.appendix.centerGapMin;
    const unfavorableMax = state.switches.doorType === 'side' ? state.appendix.sideGapMax : state.appendix.centerGapMax;

    const fp = JSON.stringify({
      floorList,
      sampledFloors,
      over15Years: Boolean(state.switches.over15Years),
      over15GapMode: state.appendix.over15GapMode,
      isFreight,
      doorType: state.switches.doorType,
      gapMin,
      gapMax,
      unfavorableMin,
      unfavorableMax,
      lockMin: state.appendix.lockDepthMin,
      lockMax: state.appendix.lockDepthMax,
      floorLabelFormat: state.appendix.floorLabelFormat
    });
    if (reuseIfUnchanged && state.lastAppendix1Rows && state.lastAppendix2Rows && state.lastAppendixFingerprint === fp) {
      return {
        floorList,
        totalFloors: floorList.length,
        sampledFloors,
        rows1: state.lastAppendix1Rows,
        rows2: state.lastAppendix2Rows
      };
    }

    const rows1 = Rules.generateAppendix1Rows({
      floorList,
      floors: sampledFloors,
      over15Years: state.switches.over15Years,
      over15GapMode: state.appendix.over15GapMode,
      isFreight,
      doorType: state.switches.doorType,
      gapMin,
      gapMax,
      unfavorableMin,
      unfavorableMax,
      floorLabelFormat: state.appendix.floorLabelFormat
    });

    const rows2 = Rules.generateAppendix2Rows({
      floorList,
      lockMin: state.appendix.lockDepthMin,
      lockMax: state.appendix.lockDepthMax,
      floorLabelFormat: state.appendix.floorLabelFormat
    });

    state.lastAppendix1Rows = rows1;
    state.lastAppendix2Rows = rows2;
    state.lastAppendixFingerprint = fp;
    return { floorList, totalFloors: floorList.length, sampledFloors, rows1, rows2 };
  }

  async function fillAppendixTables({ upload = false, reuseIfUnchanged = false } = {}) {
    const { floorList, totalFloors, sampledFloors, rows1, rows2 } = generateCurrentAppendixData({ reuseIfUnchanged });

    const ta1 = document.getElementById('frmTab_Data_chaosheng_bwqx');
    const div1 = document.getElementById('frmTabDiv_chaosheng_bwqx');
    if (ta1) {
      const payload1 = JSON.stringify(Rules.buildFrameJsonPayload(rows1, Rules.APPENDIX1_COL_IDS));
      ta1.value = payload1;
      ta1.textContent = payload1;
    }
    if (div1) {
      div1.innerHTML = buildAppendix1PreviewHtml(rows1);
    }

    const ta2 = document.getElementById('frmTab_Data_report_frame_table');
    const div2 = document.getElementById('frmTabDiv_report_frame_table');
    if (ta2) {
      const payload2 = JSON.stringify(Rules.buildFrameJsonPayload(rows2, Rules.APPENDIX2_COL_IDS));
      ta2.value = payload2;
      ta2.textContent = payload2;
    }
    if (div2) {
      div2.innerHTML = buildAppendix2PreviewHtml(rows2);
    }

    const docId = (document.getElementById('hd_docId__') || {}).value || '';
    const taskId = (state.photos.parentTask && state.photos.parentTask.declareSeListId) || '';
    await storageSet({
      [STORAGE_KEYS.LAST_APPENDIX_TABLES]: {
        chaosheng_bwqx: { rows: rows1, docId, taskId, updatedAt: Date.now() },
        report_frame_table: { rows: rows2, docId, taskId, updatedAt: Date.now() }
      }
    });

    if (!upload) {
      const localOnly = { ok: false, reason: 'skipped_upload', message: '仅本地预览/缓存（未上传服务器）' };
      return { floorList, totalFloors, sampledFloors, rows1, rows2, sync1: localOnly, sync2: localOnly };
    }

    const xls1 = Xls.buildAppendix1Xls(rows1);
    const xls2 = Xls.buildAppendix2Xls(rows2);
    const [res1, res2] = await Promise.all([
      uploadAppendixXls('chaosheng_bwqx', xls1, 'appendix1.xls'),
      uploadAppendixXls('report_frame_table', xls2, 'appendix2.xls')
    ]);

    return { floorList, totalFloors, sampledFloors, rows1, rows2, sync1: res1, sync2: res2 };
  }

  function downloadBinary(bytes, filename, mime) {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copyTextToClipboard(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    }
  }

  // ---------------- 现场照片压缩 / 上传 / 下载 ----------------
  function dataUrlToBlob(dataUrl) {
    const parts = String(dataUrl || '').split(',');
    if (parts.length < 2) throw new Error('无效图片数据');
    const mimeMatch = parts[0].match(/data:([^;]+);/);
    const mime = mimeMatch ? mimeMatch[1] : 'image/jpeg';
    const bstr = atob(parts[1]);
    const u8 = new Uint8Array(bstr.length);
    for (let i = 0; i < bstr.length; i++) u8[i] = bstr.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }

  function compressImageFile(file, maxSide = 1280, quality = 0.78) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('读取图片失败'));
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('解码图片失败'));
        img.onload = () => {
          let w = img.naturalWidth || img.width;
          let h = img.naturalHeight || img.height;
          if (Math.max(w, h) > maxSide) {
            const scale = maxSide / Math.max(w, h);
            w = Math.round(w * scale);
            h = Math.round(h * scale);
          }
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  async function saveCompanyInspectorPhoto(companyName, dataUrl) {
    const flowNo = getActiveFlowNo();
    if (flowNo) {
      const prevF = state.flowProfiles[flowNo] || {};
      state.flowProfiles[flowNo] = {
        flowNo,
        companyName: prevF.companyName || String(companyName || '').trim(),
        safetyManager: prevF.safetyManager || '',
        inspectorPhoto: dataUrl || '',
        updatedAt: new Date().toISOString()
      };
      await storageSet({ [STORAGE_KEYS.FLOW_PROFILES]: state.flowProfiles });
      return true;
    }
    const key = String(companyName || '').trim();
    if (!key) return false;
    const hit = findCompanyProfileEntry(key);
    const targetKey = hit && hit.exact ? hit.key : key;
    const prev = state.companyProfiles[targetKey] || {};
    state.companyProfiles[targetKey] = {
      creditCode: prev.creditCode || '',
      safetyManager: prev.safetyManager || '',
      inspectorPhoto: dataUrl || '',
      updatedAt: new Date().toISOString()
    };
    await storageSet({ [STORAGE_KEYS.COMPANY_PROFILES]: state.companyProfiles });
    renderCompanySection();
    return true;
  }

  function syncInspectorPhotoFromCompany() {
    const flowNo = getActiveFlowNo();
    if (flowNo) {
      const flowProf = state.flowProfiles[flowNo];
      state.photos.inspectorPhoto = (flowProf && flowProf.inspectorPhoto) || '';
      return;
    }
    const profile = getCompanyProfile(state.pageInfo.companyName);
    state.photos.inspectorPhoto = (profile && profile.inspectorPhoto) || '';
  }

  async function fetchExistingPhotoCount(declareSeListId) {
    const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
    if (!isHttp || !declareSeListId) return null;
    const token = (document.getElementById('hd__token__') || {}).value || '';
    if (!token) return null;
    const appHost = (document.getElementById('hd_app_host_') || {}).value || '';
    const ctxPath = (document.getElementById('hd__contextPath__') || {}).value || '';
    const v = (document.getElementById('hd__v__') || {}).value || 'null';
    const seiDb = (document.getElementById('hd__seiDb__') || {}).value || 'null';
    try {
      const resp = await fetch(
        `${appHost || ctxPath}/declare/declareVideoFile/getNewFileUrlList?declareSeListId=${encodeURIComponent(declareSeListId)}`,
        {
          method: 'GET',
          headers: {
            'X-Access-Token': token,
            '_v_': v,
            'X-TO-SEI-DB': seiDb
          }
        }
      );
      if (!resp.ok) return null;
      const data = await resp.json();
      if (data && data.success && Array.isArray(data.result)) {
        return data.result.length;
      }
    } catch {
      return null;
    }
    return null;
  }

  async function refreshParentTaskContext() {
    if (state.photos.parentTask && state.photos.parentTask.isBatch && state.photos.parentTask.declareSeListId) {
      const cnt = await fetchExistingPhotoCount(state.photos.parentTask.declareSeListId);
      if (cnt !== null) state.photos.parentTask.existingCount = cnt;
      renderPageInfo();
      renderPhotoSection();
      return state.photos.parentTask;
    }
    const res = await callPageBridge('getParentTaskContext', {}, 800);
    if (res && res.ok && res.detail && res.detail.declareSeListId) {
      state.photos.parentTask = res.detail;
    } else {
      state.photos.parentTask = null;
    }
    renderPageInfo();
    renderPhotoSection();
    return state.photos.parentTask;
  }

  async function uploadSingleSitePhoto(declareSeListId, dataUrl, filename) {
    const token = (document.getElementById('hd__token__') || {}).value || '';
    const appHost = (document.getElementById('hd_app_host_') || {}).value || '';
    const ctxPath = (document.getElementById('hd__contextPath__') || {}).value || '';
    const v = (document.getElementById('hd__v__') || {}).value || 'null';
    const seiDb = (document.getElementById('hd__seiDb__') || {}).value || 'null';

    const url = `${appHost || ctxPath}/declare/declareVideoFile/uploadImg`;
    const blob = dataUrlToBlob(dataUrl);
    const fd = new FormData();
    fd.append('file', blob, filename);
    fd.append('declareSeListId', declareSeListId);

    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'X-Access-Token': token,
        '_v_': v,
        'X-TO-SEI-DB': seiDb
      },
      body: fd
    });
    if (!resp.ok) {
      return { ok: false, message: `HTTP ${resp.status}` };
    }
    const data = await resp.json();
    if (data && data.success) {
      return { ok: true, message: data.message || '上传成功' };
    }
    return { ok: false, message: (data && data.message) || '服务端拒绝上传' };
  }

  async function uploadPhotosToPlatform({ force = false, includeDevice = true, includeInspector = true } = {}) {
    const isHttp = window.location.protocol === 'http:' || window.location.protocol === 'https:';
    const items = [];
    const ts = Date.now();
    if (includeDevice && state.photos.devicePhoto) {
      items.push({ label: '设备唯一性照', dataUrl: state.photos.devicePhoto, filename: `device_unique_${ts}.jpg` });
    }
    if (includeInspector && state.photos.inspectorPhoto) {
      items.push({ label: '检验人员合照', dataUrl: state.photos.inspectorPhoto, filename: `inspectors_${ts}.jpg` });
    }
    if (items.length === 0) {
      return { status: 'empty', message: '未勾选或未就绪任何待传照片' };
    }
    if (!isHttp) {
      return { status: 'local', message: `离线预览模式：已就绪 ${items.length} 张照片（线上自动上传）` };
    }
    const token = (document.getElementById('hd__token__') || {}).value || '';
    if (!token) {
      return { status: 'error', message: '缺少登录 token，无法上传照片' };
    }

    const ctx = await refreshParentTaskContext();
    if (!ctx || !ctx.declareSeListId) {
      return { status: 'error', message: '未识别到外层 taskId(declareSeListId)，请使用“下载照片”或从外层批量上传' };
    }

    if (!force && (ctx.existingCount === null || ctx.existingCount === undefined)) {
      return { status: 'unknown', message: '无法确认平台已有照片数量，已跳过自动上传（防重复）' };
    }
    if (!force && ctx.existingCount > 0) {
      return { status: 'skipped', message: `当前报告已有 ${ctx.existingCount} 张照片，已跳过自动上传（防重复；如需补传请点“单独上传照片”）` };
    }

    const results = [];
    let okCount = 0;
    for (const item of items) {
      try {
        const r = await uploadSingleSitePhoto(ctx.declareSeListId, item.dataUrl, item.filename);
        if (r.ok) {
          okCount += 1;
          results.push(`${item.label}✓`);
        } else {
          results.push(`${item.label}✗(${r.message})`);
        }
      } catch (err) {
        results.push(`${item.label}✗(${err.message || err})`);
      }
    }

    if (okCount > 0) {
      await callPageBridge('refreshParentImages', {}, 1000);
      setTimeout(() => refreshParentTaskContext(), 800);
    }

    return {
      status: okCount === items.length ? 'ok' : (okCount > 0 ? 'partial' : 'error'),
      message: `照片上传(${okCount}/${items.length})：${results.join('、')}`
    };
  }

  function renderPhotoSection() {
    const badge = root.querySelector('#ta-photo-badge');
    const ctx = state.photos.parentTask;
    if (ctx && ctx.declareSeListId) {
      if (ctx.existingCount === null || ctx.existingCount === undefined) {
        badge.className = 'ta-badge ta-badge-amber';
        badge.textContent = '数量未知';
      } else {
        badge.className = ctx.existingCount > 0 ? 'ta-badge ta-badge-blue' : 'ta-badge ta-badge-green';
        badge.textContent = `平台已有 ${ctx.existingCount} 张`;
      }
    } else {
      badge.className = 'ta-badge ta-badge-gray';
      badge.textContent = '未连任务ID';
    }

    const devThumb = root.querySelector('#ta-thumb-device');
    const devChk = root.querySelector('#ta-chk-photo-device');
    if (state.photos.devicePhoto) {
      devThumb.innerHTML = `<img src="${state.photos.devicePhoto}" alt="设备唯一性照" />`;
      if (devChk) { devChk.disabled = false; devChk.checked = true; }
    } else {
      devThumb.textContent = '暂无设备照';
      if (devChk) { devChk.disabled = true; devChk.checked = false; }
    }

    const insThumb = root.querySelector('#ta-thumb-inspector');
    const insChk = root.querySelector('#ta-chk-photo-inspector');
    if (state.photos.inspectorPhoto) {
      insThumb.innerHTML = `<img src="${state.photos.inspectorPhoto}" alt="检验人员合照" />`;
      if (insChk) { insChk.disabled = false; insChk.checked = true; }
    } else {
      insThumb.textContent = '暂无检验员照';
      if (insChk) { insChk.disabled = true; insChk.checked = false; }
    }

    const autoCk = root.querySelector('#ta-opt-auto-upload-photos');
    if (autoCk) autoCk.checked = Boolean(state.defaults.autoUploadPhotos);
  }

  // ---------------- 主填充流程 ----------------
  async function runFillAll(execOpts = {}) {
    const isInteractive = !execOpts.skipBtnDisable;
    if (isInteractive && state.matchInfo && ['conflict', 'wrong_task'].includes(state.matchInfo.status)) {
      if (!confirm(`当前回传包存在匹配问题：${state.matchInfo.message}\n\n确定仍按当前面板配置执行填充吗？`)) {
        return { ok: false, appendixOk: false, photoOk: false, summary: '用户取消', error: '匹配冲突取消' };
      }
    }
    const btn = root.querySelector('#ta-btn-fill-all');
    if (btn && !execOpts.skipBtnDisable) btn.disabled = true;
    try {
      const allJyjg = Array.from(document.querySelectorAll('[meta_data^="[JYJG-"]'));
      const seenMeta = new Set();
      const metaList = [];
      allJyjg.forEach((el) => {
        const md = el.getAttribute('meta_data');
        if (md && !seenMeta.has(md)) {
          seenMeta.add(md);
          metaList.push(md);
        }
      });

      // 保护页面上已有的 "×"（不合格）项，避免静默覆盖异常记录
      const preservedFailSet = new Set();
      metaList.forEach((md) => {
        if (getMetaValue(md) === '×') {
          preservedFailSet.add(md);
        } else {
          setMetaValue(md, '√');
        }
      });

      const dashList = Rules.computeDashMetaList(state.switches);
      let dashApplied = 0;
      dashList.forEach((md) => {
        if (preservedFailSet.has(md)) return;
        dashApplied += setMetaValue(md, '-');
      });

      // 3. 常用默认字段、下次检测/检验日期、四日期联动与单位记忆
      const instVal = state.defaults.instrument || DEFAULT_INSTRUMENT_PRESET;
      setMetaValue('主要检验仪器和设备', instVal);
      if (state.defaults.note !== undefined && state.defaults.note !== '') {
        setMetaValue('记事栏', state.defaults.note);
      }
      const effectiveIsoDate = execOpts.inspectionDate || state.defaults.inspectionDate || Rules.formatDateIso(new Date());
      const cnDate = Rules.isoToCnDate(effectiveIsoDate) || Rules.formatDateCn(new Date());
      setMetaValue('检验日期', cnDate);
      setMetaValue('整改确认日期', cnDate);
      if (state.defaults.syncAllDates !== false) {
        setMetaValue('编制日期', cnDate);
        setMetaValue('校核日期', cnDate);
      }

      const nextLabel = Rules.getNextInspectionLabel(state.switches.over15Years);
      const nextMonth = Rules.calcNextInspectionMonth(effectiveIsoDate);
      setMetaValue('下次', nextLabel);
      setMetaValue('日期', nextMonth);

      // 若 [注册代码] 为空，优先用待办行/父窗口自带的真实注册代码 (seCode)，其次回退到 20 位登记证号
      const curCertNo = getMetaValue('使用登记证编号');
      const curRegCode = getMetaValue('注册代码');
      const taskRegCode = (state.photos.parentTask && state.photos.parentTask.regCode) ? String(state.photos.parentTask.regCode).trim() : '';
      let regFilled = '';
      if (!curRegCode) {
        if (taskRegCode) {
          setMetaValue('注册代码', taskRegCode);
          regFilled = '待办seCode';
        } else if (/^\d{20}$/.test(curCertNo)) {
          setMetaValue('注册代码', curCertNo);
          regFilled = '20位登记证号';
        }
      }

      // 若 [设备代码] 为空或 "/" / "-"，同步为 [注册代码]
      const finalRegCode = getMetaValue('注册代码');
      const curDevCode = getMetaValue('设备代码');
      let devCodeFilled = false;
      if (finalRegCode && (!curDevCode || curDevCode === '/' || curDevCode === '-')) {
        setMetaValue('设备代码', finalRegCode);
        devCodeFilled = true;
      }

      // 清理 [额定载重量] 重复的 kg 单位（如 "800kgKg" -> "800kg"）
      const curLoad = getMetaValue('额定载重量');
      const cleanLoad = Rules.normalizeRatedLoad(curLoad);
      let loadFixed = '';
      if (cleanLoad && cleanLoad !== curLoad) {
        setMetaValue('额定载重量', cleanLoad);
        loadFixed = `${curLoad}→${cleanLoad}`;
      }

      // 附表三与附表五 [需要说明的问题] 统一设为 "-"（需说明时由用户手动填写）
      let app3Filled = 0;
      let extraDashNotes = [];
      if (state.defaults.fillDashForEmpty !== false) {
        if (setMetaValue('需要说明的问题', '-') > 0) {
          extraDashNotes.push('需要说明的问题统一"-"');
        }
        const app3Inputs = Array.from(document.querySelectorAll('input[class*="_ec_value"], input[id*="_ec_up"], input[id*="_ec_down"]'));
        app3Inputs.forEach((el) => {
          el.value = '-';
          el.classList.remove('cellRequiredDataBg');
          dispatchFormEvents(el);
          app3Filled += 1;
        });
      }
      if (state.defaults.forceRemarkDash) {
        setMetaValue('备注', '-');
        extraDashNotes.push('备注统一"-"');
      }

      const explicitOv = execOpts.overrides || {
        creditCode: (root.querySelector('#ta-inp-credit') || {}).value || '',
        maintUnit: (root.querySelector('#ta-inp-maint-unit') || {}).value || '',
        maintPhone: (root.querySelector('#ta-inp-maint-phone') || {}).value || ''
      };
      const companyRes = applyCompanyProfileIfEmpty(false, explicitOv);
      const shouldUploadAppendix = execOpts.uploadAppendix !== undefined
        ? Boolean(execOpts.uploadAppendix)
        : Boolean(state.defaults.autoUploadAppendix);
      const shouldUploadPhotos = ENABLE_PHOTO_FEATURE && (execOpts.uploadPhotos !== undefined
        ? Boolean(execOpts.uploadPhotos)
        : Boolean(state.defaults.autoUploadPhotos));
      const appRes = await fillAppendixTables({ upload: shouldUploadAppendix, reuseIfUnchanged: false });

      let photoRes = null;
      if (shouldUploadPhotos && (state.photos.devicePhoto || state.photos.inspectorPhoto)) {
        photoRes = await uploadPhotosToPlatform({ force: false, includeDevice: true, includeInspector: true });
      }

      const firstF = appRes.floorList[0];
      const lastF = appRes.floorList[appRes.floorList.length - 1];
      const lines = [
        '填充完成，请核对后手动保存',
        `检验项目：共 ${metaList.length} 项（已标 "-" ${dashApplied} 项${preservedFailSet.size > 0 ? `，已保留原有 "×" ${preservedFailSet.size} 项` : ''}）`,
        `日期：${cnDate}${state.defaults.syncAllDates !== false ? '（四日期已同步）' : ''} | ${nextLabel}：${nextMonth}`
      ];
      if (preservedFailSet.size > 0) {
        lines.push(`已保护原有 "×" 项：${Array.from(preservedFailSet).join('、')}`);
      }
      if (regFilled) lines.push(`注册代码：已自动同步（${regFilled}）`);
      if (devCodeFilled) lines.push(`设备代码：已同步注册代码`);
      if (loadFixed) lines.push(`额定载重量：已清理重复单位 ${loadFixed}`);
      if (app3Filled > 0) lines.push(`附表三：已统一填 "-" ${app3Filled} 格`);
      if (extraDashNotes.length > 0) lines.push(`附表五/备注：${extraDashNotes.join('、')}`);
      if (companyRes.filled.length > 0) {
        lines.push(`单位/维保填充：${companyRes.filled.join('、')}`);
      }
      lines.push(`附表一：已抽取 ${appRes.sampledFloors.join(', ')}（共 ${appRes.rows1.length} 行）`);
      lines.push(`附表二：已生成 ${firstF}~${lastF} 共 ${appRes.totalFloors} 门/层啮合深度`);
      if (photoRes && photoRes.message) {
        lines.push(photoRes.message);
      }

      const isLocal = appRes.sync1.reason === 'local_file' && appRes.sync2.reason === 'local_file';
      const isSkippedUpload = appRes.sync1.reason === 'skipped_upload' && appRes.sync2.reason === 'skipped_upload';
      const appendixOk = isSkippedUpload || isLocal || (appRes.sync1.ok && appRes.sync2.ok);
      const photoOk = !shouldUploadPhotos || !photoRes || !['error', 'partial', 'unknown'].includes(photoRes.status);
      const ok = Boolean(appendixOk && photoOk);
      const errParts = [];

      if (isSkippedUpload) {
        lines.push('附表同步：仅更新本地预览与缓存（未上传服务器；确认后可点“生成并上传附表”）');
      } else if (appRes.sync1.ok && appRes.sync2.ok) {
        lines.push('附表同步：服务端导入成功并已刷新');
      } else if (isLocal) {
        lines.push('附表同步：本地离线页面，已更新预览');
      } else {
        const errTip = [
          appRes.sync1.ok ? '附表一已同步' : `附表一未同步(${appRes.sync1.message})`,
          appRes.sync2.ok ? '附表二已同步' : `附表二未同步(${appRes.sync2.message})`
        ].join('；');
        errParts.push(errTip);
        lines.push(`附表提示：${errTip}。可用下方“复制TSV/下载.xls”或双击附表弹窗一键填入。`);
      }
      if (!photoOk && photoRes && photoRes.message) {
        errParts.push(photoRes.message);
      }
      showStatus(lines.join('\n'), ok ? 'success' : 'warn');
      return {
        ok,
        appendixOk,
        photoOk,
        summary: `标"-"${dashApplied}项${preservedFailSet.size > 0 ? `·保留×${preservedFailSet.size}` : ''} · 附表${shouldUploadAppendix ? (appRes.sync1.ok && appRes.sync2.ok ? '已传' : '异常') : '本地'}${photoRes ? ` · ${photoRes.message}` : ''}`,
        error: ok ? '' : errParts.join('；')
      };
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      showStatus(`填充出错：${msg}`, 'error');
      return { ok: false, appendixOk: false, photoOk: false, summary: '', error: msg };
    } finally {
      if (btn && !execOpts.skipBtnDisable) btn.disabled = false;
    }
  }

  // ---------------- UI 构建与渲染 ----------------
  const root = document.createElement('div');
  root.id = 'taian-autofill-root';
  root.innerHTML = `
    <button type="button" class="ta-toggle-btn" id="ta-open-btn" title="展开电梯定检自动填充面板">电梯填充</button>
    <div class="ta-panel">
      <div class="ta-header">
        <div>
          <div class="ta-title">电梯定检自动填充 <span class="ta-subtitle">v2.7.0</span></div>
          <div class="ta-subtitle" id="ta-hdr-device">读取设备信息中...</div>
        </div>
        <button type="button" class="ta-icon-btn" id="ta-collapse-btn">收起</button>
      </div>

      <div class="ta-body">
        <!-- 设备信息与单位记忆 -->
        <div class="ta-card">
          <div class="ta-card-title">
            <span>当前设备 & 单位记忆</span>
            <span id="ta-company-badge" class="ta-badge ta-badge-gray">未记忆</span>
          </div>
          <div class="ta-meta-grid">
            <div class="ta-meta-full">受理编号：<span class="ta-meta-val" id="ta-info-accept" style="color:#0f766e;">-</span></div>
            <div class="ta-meta-full">使用单位：<span class="ta-meta-val" id="ta-info-company">-</span></div>
            <div>登记证号：<span class="ta-meta-val" id="ta-info-cert">-</span></div>
            <div>产品编号：<span class="ta-meta-val" id="ta-info-prod">-</span></div>
            <div>单位内号：<span class="ta-meta-val" id="ta-info-unitno">-</span></div>
            <div>设备品种：<span class="ta-meta-val" id="ta-info-type">-</span></div>
            <div class="ta-meta-full">制造/梯龄：<span class="ta-meta-val" id="ta-info-mfg">-</span></div>
          </div>
          <div class="ta-field" style="margin-top:6px;margin-bottom:4px;">
            <label class="ta-label" for="ta-inp-credit">统一社会信用代码（同单位只填一次）</label>
            <input type="text" class="ta-input" id="ta-inp-credit" placeholder="手动填入后自动记住本单位">
          </div>
          <div class="ta-row" style="margin-bottom:4px;">
            <div class="ta-field" style="flex:1.2;margin-bottom:0;">
              <label class="ta-label" for="ta-inp-maint-unit">维保单位（可改）</label>
              <input type="text" class="ta-input" id="ta-inp-maint-unit" placeholder="留空不覆盖">
            </div>
            <div class="ta-field" style="flex:1;margin-bottom:0;">
              <label class="ta-label" for="ta-inp-maint-phone">维保电话</label>
              <input type="text" class="ta-input" id="ta-inp-maint-phone" placeholder="留空不覆盖">
            </div>
          </div>
          <div class="ta-row" style="margin-top:6px;">
            <button type="button" class="ta-btn ta-btn-sm ta-btn-primary" id="ta-btn-save-company">记住本单位信息</button>
            <button type="button" class="ta-btn ta-btn-sm" id="ta-btn-toggle-companies">已记忆 (<span id="ta-company-count">0</span>)</button>
          </div>
          <div class="ta-company-box" id="ta-company-list"></div>
        </div>

        <!-- JSON / 云端 / 文本导入匹配 -->
        <div class="ta-card">
          <div class="ta-card-title">
            <span>现场清单导入（云端/文本/文件）</span>
            <span id="ta-match-badge" class="ta-badge ta-badge-gray">未导入</span>
          </div>
          <input type="file" accept=".json,application/json" class="ta-file-input" id="ta-file-json">
          <div class="ta-row" style="margin-bottom:6px;">
            <input type="text" inputmode="numeric" maxlength="8" class="ta-input" id="ta-inp-pull-code" placeholder="输入手机 6 位回传码" style="flex:1;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;">
            <button type="button" class="ta-btn ta-btn-primary" id="ta-btn-pull-code" style="flex:0 0 auto;padding:0 12px;">☁ 拉取</button>
          </div>
          <div class="ta-row">
            <button type="button" class="ta-btn" id="ta-btn-paste-toggle">粘贴文本</button>
            <button type="button" class="ta-btn" id="ta-btn-import-json">选文件</button>
            <button type="button" class="ta-btn" id="ta-btn-rematch">重匹配</button>
            <button type="button" class="ta-btn ta-btn-danger" id="ta-btn-clear-json">清空</button>
          </div>
          <div id="ta-paste-box" style="display:none;margin-top:6px;">
            <textarea class="ta-textarea" id="ta-paste-ta" rows="3" placeholder="在此粘贴 TAIAN_GZ1:... 或 JSON 回传文本"></textarea>
            <div class="ta-row" style="margin-top:4px;">
              <button type="button" class="ta-btn ta-btn-primary" id="ta-btn-paste-apply">解析导入</button>
              <button type="button" class="ta-btn" id="ta-btn-paste-cancel">收起</button>
            </div>
          </div>
          <div class="ta-field" id="ta-record-select-wrap" style="display:none;">
            <select class="ta-select" id="ta-record-select"></select>
          </div>
          <div class="ta-tip" id="ta-import-tip">支持云端 6 位回传码、微信粘贴压缩文本（TAIAN_GZ1）或 JSON 文件导入，自动按受理编号精准匹配。</div>
        </div>

        <!-- 现场照片上传（暂时隐藏，保留代码后续开启） -->
        <div class="ta-card" id="ta-photo-card" style="${ENABLE_PHOTO_FEATURE ? '' : 'display:none;'}">
          <div class="ta-card-title">
            <span>现场照片上传 (jc-video)</span>
            <span id="ta-photo-badge" class="ta-badge ta-badge-gray">检测中</span>
          </div>
          <input type="file" accept="image/*" class="ta-file-input" id="ta-file-photo-device">
          <input type="file" accept="image/*" class="ta-file-input" id="ta-file-photo-inspector">
          <div class="ta-photo-grid">
            <div class="ta-photo-slot">
              <label class="ta-photo-slot-label" style="display:flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;">
                <input type="checkbox" id="ta-chk-photo-device" style="margin:0;">设备唯一性编号照
              </label>
              <div class="ta-photo-thumb" id="ta-thumb-device" title="点击放大查看">暂无设备照</div>
              <div class="ta-photo-actions">
                <button type="button" class="ta-btn" id="ta-btn-pick-device">选图</button>
                <button type="button" class="ta-btn ta-btn-danger" id="ta-btn-clear-device">清</button>
              </div>
            </div>
            <div class="ta-photo-slot">
              <label class="ta-photo-slot-label" style="display:flex;align-items:center;justify-content:center;gap:4px;cursor:pointer;">
                <input type="checkbox" id="ta-chk-photo-inspector" style="margin:0;">检验人员合照(本单)
              </label>
              <div class="ta-photo-thumb" id="ta-thumb-inspector" title="点击放大查看">暂无检验员照</div>
              <div class="ta-photo-actions">
                <button type="button" class="ta-btn" id="ta-btn-pick-inspector">选图</button>
                <button type="button" class="ta-btn ta-btn-danger" id="ta-btn-clear-inspector">清</button>
              </div>
            </div>
          </div>
          <div class="ta-switch-item">
            <label for="ta-opt-auto-upload-photos">一键填充时自动上传（默认关，仅0张时）</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-opt-auto-upload-photos"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-btn-grid">
            <button type="button" class="ta-btn ta-btn-primary" id="ta-btn-upload-photos">上传已勾选照片</button>
            <button type="button" class="ta-btn" id="ta-btn-dl-photos">下载照片到本地</button>
          </div>
        </div>

        <!-- 开关面板 -->
        <div class="ta-card">
          <div class="ta-card-title">
            <span>智能预判 & 规则开关 (TSG T7001-2023)</span>
            <button type="button" class="ta-btn ta-btn-sm" id="ta-btn-repredict">重算预判</button>
          </div>

          <div class="ta-group-label">梯龄判定（可按监检日期覆盖制造日期）</div>
          <div class="ta-switch-item">
            <label for="ta-inp-age-years">第几年（留空用制造日期）</label>
            <input type="number" min="0" max="80" class="ta-input" id="ta-inp-age-years" placeholder="自动" style="width:68px;text-align:center;">
          </div>
          <div class="ta-switch-item">
            <label for="ta-sw-over15">是否超过 15 年</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-over15"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item">
            <label for="ta-sw-brake125">需做 125% 制动试验（18年及每6年）</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-brake125"><span class="ta-slider"></span></label>
          </div>

          <div class="ta-group-label">3 个规范节点（勾选 = 置为 "-"）</div>
          <div class="ta-switch-item">
            <label for="ta-sw-node1">节点1：老旧梯（95版前且未按09版检）</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-node1"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item">
            <label for="ta-sw-node2">节点2：未按 2017/2020 修改单监检</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-node2"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item">
            <label for="ta-sw-node3">节点3：未按 2023 新版检规(24.4.2后)</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-node3"><span class="ta-slider"></span></label>
          </div>

          <div class="ta-group-label">核心设备配置</div>
          <div class="ta-switch-item">
            <span>机房类型</span>
            <span class="ta-seg" data-seg="machineRoom">
              <button type="button" data-val="with_room">有机房</button>
              <button type="button" data-val="mrl">无机房</button>
            </span>
          </div>
          <div class="ta-switch-item" id="ta-row-emergency">
            <span>紧急电动</span>
            <span class="ta-seg" data-seg="emergencyOps">
              <button type="button" data-val="yes">有</button>
              <button type="button" data-val="no">无</button>
            </span>
          </div>
          <div class="ta-switch-item" id="ta-row-handwheel">
            <span>盘车装置</span>
            <span class="ta-seg" data-seg="handwheel">
              <button type="button" data-val="with_wheel">有盘车</button>
              <button type="button" data-val="no_wheel">无盘车</button>
              <button type="button" data-val="no_electric">无电气</button>
            </span>
          </div>
          <div class="ta-switch-item">
            <span>悬挂方式</span>
            <span class="ta-seg" data-seg="suspensionType">
              <button type="button" data-val="wire_rope">钢丝绳</button>
              <button type="button" data-val="belt">包覆带</button>
            </span>
          </div>
          <div class="ta-switch-item" id="ta-row-sheave">
            <span>反绳轮</span>
            <span class="ta-seg" data-seg="sheaveType">
              <button type="button" data-val="metal">金属</button>
              <button type="button" data-val="non_metal">非金属</button>
              <button type="button" data-val="direct">直吊</button>
            </span>
          </div>
          <div class="ta-switch-item">
            <span>缓冲器</span>
            <span class="ta-seg" data-seg="bufferType">
              <button type="button" data-val="hydraulic">液压</button>
              <button type="button" data-val="polyurethane">聚脂</button>
              <button type="button" data-val="spring">弹簧</button>
            </span>
          </div>
          <div class="ta-switch-item">
            <span>开门方式（附表一）</span>
            <span class="ta-seg" data-seg="doorType">
              <button type="button" data-val="center">中分门</button>
              <button type="button" data-val="side">旁开门</button>
            </span>
          </div>
          <div class="ta-switch-item">
            <label for="ta-sw-drumBrake">是否鼓式制动器</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-drumBrake"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item">
            <label for="ta-sw-nonMetalCounterweight">是否非金属对重块</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-nonMetalCounterweight"><span class="ta-slider"></span></label>
          </div>

          <div class="ta-group-label">特殊项（默认无/否）</div>
          <div class="ta-switch-item">
            <label for="ta-sw-twoRopes">是否 2 根钢丝绳或包覆带</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-twoRopes"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item">
            <label for="ta-sw-safetyWindow">有无轿厢安全窗</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-safetyWindow"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item">
            <label for="ta-sw-safetyDoor">有无轿厢安全门</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-safetyDoor"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item">
            <label for="ta-sw-pitAccessible">底坑下有无人员空间（对重安全钳）</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-pitAccessible"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item" id="ta-row-bypass">
            <label for="ta-sw-bypass">老梯加装有旁路（保留 1.2.3.4）</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-sw-bypass"><span class="ta-slider"></span></label>
          </div>

          <div class="ta-stats">
            <span id="ta-stat-ok">预计 √: --</span>
            <span id="ta-stat-dash">预计 -: --</span>
          </div>
          <div class="ta-tip" style="margin-top:4px;">注：缓冲器试验(1.3.6)与平衡系数(1.3.2)默认打√；驱动主机停止(1.2.4.1)、上行超速监测(1.3.7-3)及非金属反绳轮(1.2.5.7-1/2)随节点3联动；紧急电动独立控制有机/无机房。</div>
        </div>

        <!-- 常用默认字段 -->
        <div class="ta-card">
          <div class="ta-card-title">
            <span>常用默认字段（自动记忆）</span>
            <button type="button" class="ta-btn ta-btn-sm" id="ta-btn-fill-inst">填入常用仪器</button>
          </div>
          <div class="ta-field">
            <label class="ta-label" for="ta-def-instrument">主要检验仪器和设备组编号</label>
            <textarea class="ta-textarea" id="ta-def-instrument" placeholder="点击右上角“填入常用仪器”或自定义"></textarea>
          </div>
          <div class="ta-row">
            <div class="ta-field" style="flex:1;margin-bottom:0;">
              <label class="ta-label" for="ta-def-note">记事栏（无此项填 -）</label>
              <input type="text" class="ta-input" id="ta-def-note" placeholder="-">
            </div>
            <div class="ta-field" style="width:130px;margin-bottom:0;">
              <label class="ta-label" for="ta-def-date">检验日期</label>
              <input type="date" class="ta-input" id="ta-def-date">
            </div>
          </div>
          <div class="ta-tip" id="ta-next-date-preview" style="margin:5px 0 4px;color:#0f766e;font-weight:600;">下次：--</div>
          <div class="ta-switch-item">
            <label for="ta-opt-sync-dates">同步填写编制/校核/整改确认日期</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-opt-sync-dates"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item">
            <label for="ta-opt-dash-empty">附表三与需要说明问题统一填 "-"</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-opt-dash-empty"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-switch-item">
            <label for="ta-opt-force-remark">备注统一覆盖填 "-"（会同步首页备注）</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-opt-force-remark"><span class="ta-slider"></span></label>
          </div>
        </div>

        <!-- 附表配置 -->
        <div class="ta-card">
          <div class="ta-card-title">
            <span>附表自动生成（mm，1位小数）</span>
            <button type="button" class="ta-btn ta-btn-sm ta-btn-primary" id="ta-btn-fill-appendix">生成并上传附表</button>
          </div>
          <div class="ta-switch-item" style="margin-bottom:4px;">
            <label for="ta-opt-auto-upload-appendix">一键填充时自动上传附表到服务器</label>
            <label class="ta-toggle"><input type="checkbox" id="ta-opt-auto-upload-appendix"><span class="ta-slider"></span></label>
          </div>
          <div class="ta-row">
            <span style="font-size:11px;color:#475569;">总层数：</span>
            <input type="number" min="1" max="120" class="ta-input" id="ta-app-floors" style="width:52px;">
            <span class="ta-seg" data-app-seg="floorLabelFormat">
              <button type="button" data-val="plain">1</button>
              <button type="button" data-val="with_unit">1层</button>
            </span>
            <span class="ta-seg" data-app-seg="over15GapMode" title="超15年时A1.2.7.2填充方式">
              <button type="button" data-val="number">数值</button>
              <button type="button" data-val="check">√</button>
            </span>
          </div>

          <div class="ta-row" style="margin-top:4px;">
            <span style="font-size:11px;color:#475569;white-space:nowrap;">真实层:</span>
            <input type="number" class="ta-input" id="ta-floor-start" placeholder="起(-2)" style="width:50px;">
            <span>~</span>
            <input type="number" class="ta-input" id="ta-floor-end" placeholder="止(17)" style="width:50px;">
            <input type="text" class="ta-input" id="ta-floor-missing" placeholder="缺层(4)" style="flex:1;">
            <input type="text" class="ta-input" id="ta-floor-through" placeholder="贯通(+1)" style="width:62px;">
          </div>
          <div class="ta-tip" id="ta-sampled-preview" style="margin:4px 0 6px;">附表一抽查层：--</div>

          <div class="ta-range-grid" id="ta-range-gap-row">
            <span id="ta-gap-label">门间隙(乘客梯)</span>
            <input type="number" step="0.1" class="ta-input" id="ta-gap-min">
            <span>~</span>
            <input type="number" step="0.1" class="ta-input" id="ta-gap-max">
          </div>
          <div class="ta-range-grid" id="ta-range-unfav-row">
            <span id="ta-unfav-label">不利点(中分门)</span>
            <input type="number" step="0.1" class="ta-input" id="ta-unfav-min">
            <span>~</span>
            <input type="number" step="0.1" class="ta-input" id="ta-unfav-max">
          </div>
          <div class="ta-range-grid">
            <span>附表二啮合深度</span>
            <input type="number" step="0.1" class="ta-input" id="ta-lock-min">
            <span>~</span>
            <input type="number" step="0.1" class="ta-input" id="ta-lock-max">
          </div>

          <div class="ta-btn-grid">
            <button type="button" class="ta-btn" id="ta-btn-copy-app1">复制附表一 TSV</button>
            <button type="button" class="ta-btn" id="ta-btn-dl-app1">下载附表一 .xls</button>
            <button type="button" class="ta-btn" id="ta-btn-copy-app2">复制附表二 TSV</button>
            <button type="button" class="ta-btn" id="ta-btn-dl-app2">下载附表二 .xls</button>
          </div>
        </div>
      </div>

      <div class="ta-footer">
        <div class="ta-status" id="ta-status"></div>
        <button type="button" class="ta-main-btn" id="ta-btn-fill-all">一键填充全部（不自动保存）</button>
      </div>
    </div>
    <div class="ta-photo-lightbox" id="ta-photo-lightbox">
      <img id="ta-lightbox-img" src="" alt="预览" />
    </div>
  `;

  document.body.appendChild(root);

  function showStatus(msg, level = 'info') {
    const el = root.querySelector('#ta-status');
    el.textContent = msg;
    el.className = `ta-status show ${level}`;
  }

  function renderPanelVisibility() {
    root.classList.toggle('ta-expanded', Boolean(state.expanded));
  }

  function renderPageInfo() {
    const info = state.pageInfo;
    const pred = state.prediction;
    const ctx = state.photos.parentTask;
    const acceptText = ctx && ctx.declareSeCode
      ? `${ctx.declareSeCode}${ctx.flowNo ? ` (流转单 ${ctx.flowNo} · #${ctx.taskSeq})` : ''}`
      : (ctx && ctx.declareSeListId ? `任务ID:${ctx.declareSeListId.slice(0, 8)}...` : '未识别(请从待办页进入)');
    const accEl = root.querySelector('#ta-info-accept');
    if (accEl) accEl.textContent = acceptText;
    root.querySelector('#ta-hdr-device').textContent = (ctx && ctx.declareSeCode) || info.unitNo || info.certNo || info.productNo || '未识别编号';
    root.querySelector('#ta-info-company').textContent = info.companyName || '-';
    root.querySelector('#ta-info-cert').textContent = info.certNo || '-';
    root.querySelector('#ta-info-prod').textContent = info.productNo || '-';
    root.querySelector('#ta-info-unitno').textContent = info.unitNo || '-';
    root.querySelector('#ta-info-type').textContent = info.deviceType || '-';
    root.querySelector('#ta-info-mfg').textContent = `${info.mfgDateStr || '-'} · ${pred ? pred.ageLabel : '-'}`;
  }

  function renderCompanySection() {
    const count = Object.keys(state.companyProfiles).length;
    root.querySelector('#ta-company-count').textContent = String(count);

    const badge = root.querySelector('#ta-company-badge');
    const hit = findCompanyProfileEntry(state.pageInfo.companyName);
    if (hit) {
      badge.className = 'ta-badge ta-badge-green';
      badge.textContent = hit.exact ? '已记忆本单位' : '简称匹配已记忆';
    } else {
      badge.className = 'ta-badge ta-badge-gray';
      badge.textContent = '未记忆';
    }

    const listEl = root.querySelector('#ta-company-list');
    const keys = Object.keys(state.companyProfiles);
    if (!keys.length) {
      listEl.innerHTML = '<div class="ta-tip">暂无已记忆单位</div>';
      return;
    }
    listEl.innerHTML = keys
      .map((k) => {
        const p = state.companyProfiles[k];
        return `
          <div class="ta-company-item">
            <div style="min-width:0;flex:1;">
              <div style="font-weight:600;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(k)}</div>
              <div style="color:#64748b;font-size:10px;">代码: ${escapeHtml(p.creditCode || '-')} | 安管: ${escapeHtml(p.safetyManager || '-')}</div>
            </div>
            <button type="button" class="ta-btn ta-btn-sm ta-btn-danger" data-del-company="${escapeHtml(k)}">删</button>
          </div>`;
      })
      .join('');

    listEl.querySelectorAll('[data-del-company]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const name = btn.getAttribute('data-del-company');
        delete state.companyProfiles[name];
        await storageSet({ [STORAGE_KEYS.COMPANY_PROFILES]: state.companyProfiles });
        renderCompanySection();
      });
    });
  }

  function formatRecordOptionLabel(r, i) {
    const parts = [];
    if (r.taskSeq) parts.push(`#${r.taskSeq}`);
    if (r.declareSeCode) parts.push(r.declareSeCode);
    if (r.projectName) parts.push(r.projectName);
    if (r.unitLabel && (!r.taskSeq || r.unitLabel !== `#${r.taskSeq}`)) parts.push(r.unitLabel);
    if (r.floorStart && r.floorEnd) parts.push(`${r.floorStart}~${r.floorEnd}`);
    if (!parts.length) parts.push(r.deviceId || `未命名#${i + 1}`);
    return parts.join(' · ');
  }

  function renderImportSection() {
    const badge = root.querySelector('#ta-match-badge');
    const tip = root.querySelector('#ta-import-tip');
    const wrap = root.querySelector('#ta-record-select-wrap');
    const sel = root.querySelector('#ta-record-select');

    if (!state.importedRecords.length) {
      badge.className = 'ta-badge ta-badge-gray';
      badge.textContent = '未导入';
      wrap.style.display = 'none';
      tip.textContent = '支持手机端导出的 v3 JSON，优先按「任务ID / 15位受理编号」100% 精准匹配，并自动带入安全员与照片。';
      return;
    }

    wrap.style.display = 'block';
    const ctx = state.photos.parentTask;
    const pageFlow = (ctx && ctx.flowNo) || '';
    const pageCompany = state.pageInfo.companyName || '';
    const flowGroup = [];
    const sameGroup = [];
    const otherGroup = [];
    state.importedRecords.forEach((r, i) => {
      if (pageFlow && r.flowNo && r.flowNo === pageFlow) {
        flowGroup.push({ r, i });
      } else if (pageCompany && r.projectName && Rules.companiesMatch(r.projectName, pageCompany)) {
        sameGroup.push({ r, i });
      } else {
        otherGroup.push({ r, i });
      }
    });

    const optHtml = ({ r, i }) =>
      `<option value="${i}" ${i === state.matchedIndex ? 'selected' : ''}>${escapeHtml(formatRecordOptionLabel(r, i))}</option>`;

    let html = `<option value="-1">-- 手动选择已导入记录（共 ${state.importedRecords.length} 台）--</option>`;
    if (flowGroup.length > 0) {
      html += `<optgroup label="当前流转单 ${escapeHtml(pageFlow)}（${flowGroup.length} 台）">${flowGroup.map(optHtml).join('')}</optgroup>`;
    }
    if (sameGroup.length > 0) {
      html += `<optgroup label="当前单位（${sameGroup.length} 台）">${sameGroup.map(optHtml).join('')}</optgroup>`;
    }
    if (otherGroup.length > 0) {
      html += `<optgroup label="${(flowGroup.length + sameGroup.length) > 0 ? '其他记录' : '全部记录'}（${otherGroup.length} 台）">${otherGroup.map(optHtml).join('')}</optgroup>`;
    }
    sel.innerHTML = html;

    if (state.matchInfo && state.matchInfo.status === 'matched' && state.matchedIndex >= 0) {
      const mType = state.matchInfo.matchType;
      const isStrong = mType === 'task_id' || mType === 'accept_code' || mType === 'exact';
      badge.className = isStrong ? 'ta-badge ta-badge-green' : 'ta-badge ta-badge-blue';
      badge.textContent =
        mType === 'task_id' ? '任务ID精准匹配'
        : mType === 'accept_code' ? '受理编号精准匹配'
        : mType === 'exact' ? '编号精确匹配'
        : mType === 'company_fuzzy' ? '同单/单位匹配'
        : '已模糊匹配';
      const rec = state.matchInfo.record;
      tip.textContent = `命中 [${state.matchInfo.matchedField}]：${state.matchInfo.matchedValue} → ${rec.declareSeCode || rec.unitLabel || rec.deviceId}`;
    } else if (state.matchInfo && ['conflict', 'wrong_task', 'unchecked', 'ambiguous'].includes(state.matchInfo.status)) {
      badge.className = 'ta-badge ta-badge-amber';
      badge.textContent =
        state.matchInfo.status === 'conflict' ? '编号冲突已拦阻'
        : state.matchInfo.status === 'wrong_task' ? '缺少当前任务'
        : state.matchInfo.status === 'unchecked' ? '待手机核对'
        : '多候选待手选';
      tip.textContent = state.matchInfo.message || '请核对下拉列表后手动选择。';
    } else if (state.matchedIndex >= 0) {
      const rec = state.importedRecords[state.matchedIndex];
      badge.className = 'ta-badge ta-badge-blue';
      badge.textContent = '已手动选择';
      tip.textContent = `当前应用：${rec.declareSeCode || rec.unitLabel || rec.deviceId}`;
    } else {
      badge.className = 'ta-badge ta-badge-amber';
      badge.textContent = '未匹配到当前梯';
      tip.textContent = flowGroup.length > 0
        ? `找到同流转单 ${flowGroup.length} 台记录，请直接从下拉框顶部选择。`
        : sameGroup.length > 0
          ? `找到本单位 ${sameGroup.length} 台记录，请直接从下拉框顶部选择。`
          : `已导入 ${state.importedRecords.length} 台记录，可从下拉框手动选择。`;
    }
  }

  function renderSwitches() {
    const s = state.switches;
    root.querySelector('#ta-sw-over15').checked = Boolean(s.over15Years);
    root.querySelector('#ta-sw-brake125').checked = Boolean(s.needBrake125);
    root.querySelector('#ta-sw-node1').checked = Boolean(s.node1_old95);
    root.querySelector('#ta-sw-node2').checked = Boolean(s.node2_before2017);
    root.querySelector('#ta-sw-node3').checked = Boolean(s.node3_before2024);
    root.querySelector('#ta-sw-twoRopes').checked = Boolean(s.twoRopes);
    root.querySelector('#ta-sw-safetyWindow').checked = Boolean(s.safetyWindow);
    root.querySelector('#ta-sw-safetyDoor').checked = Boolean(s.safetyDoor);
    root.querySelector('#ta-sw-pitAccessible').checked = Boolean(s.pitAccessible);
    root.querySelector('#ta-sw-drumBrake').checked = Boolean(s.drumBrake);
    root.querySelector('#ta-sw-nonMetalCounterweight').checked = Boolean(s.nonMetalCounterweight);
    root.querySelector('#ta-sw-bypass').checked = Boolean(s.hasBypassOverride);

    // 联动隐藏：无机房仅隐藏盘车装置（紧急电动独立显示）；包覆带隐藏反绳轮；未勾节点2隐藏老梯有旁路
    const isWithRoom = s.machineRoom === 'with_room';
    root.querySelector('#ta-row-emergency').style.display = 'flex';
    root.querySelector('#ta-row-handwheel').style.display = isWithRoom ? 'flex' : 'none';
    root.querySelector('#ta-row-sheave').style.display = s.suspensionType === 'wire_rope' ? 'flex' : 'none';
    root.querySelector('#ta-row-bypass').style.display = s.node2_before2017 ? 'flex' : 'none';

    root.querySelectorAll('.ta-seg[data-seg]').forEach((group) => {
      const key = group.getAttribute('data-seg');
      group.querySelectorAll('button').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-val') === s[key]);
      });
    });

    const uniqueMetas = new Set();
    document.querySelectorAll('[meta_data^="[JYJG-"]').forEach((el) => {
      uniqueMetas.add(el.getAttribute('meta_data'));
    });
    const dashSet = new Set(Rules.computeDashMetaList(s));
    let dashHit = 0;
    uniqueMetas.forEach((md) => {
      if (dashSet.has(md)) dashHit += 1;
    });
    root.querySelector('#ta-stat-ok').textContent = `预计 √: ${uniqueMetas.size - dashHit}`;
    root.querySelector('#ta-stat-dash').textContent = `预计 -: ${dashHit}`;

    renderAppendixInputs();
  }

  function updateNextDatePreview() {
    const el = root.querySelector('#ta-next-date-preview');
    if (!el) return;
    const label = Rules.getNextInspectionLabel(state.switches.over15Years);
    const month = Rules.calcNextInspectionMonth(state.defaults.inspectionDate || new Date());
    el.textContent = `下次自动填：${label} → ${month}`;
  }

  function renderDefaultInputs() {
    root.querySelector('#ta-def-instrument').value = state.defaults.instrument || '';
    root.querySelector('#ta-def-note').value = state.defaults.note !== undefined ? state.defaults.note : '-';
    root.querySelector('#ta-def-date').value = state.defaults.inspectionDate || Rules.formatDateIso(new Date());
    root.querySelector('#ta-opt-sync-dates').checked = state.defaults.syncAllDates !== false;
    root.querySelector('#ta-opt-dash-empty').checked = state.defaults.fillDashForEmpty !== false;
    root.querySelector('#ta-opt-force-remark').checked = Boolean(state.defaults.forceRemarkDash);
    const autoAppCk = root.querySelector('#ta-opt-auto-upload-appendix');
    if (autoAppCk) autoAppCk.checked = Boolean(state.defaults.autoUploadAppendix);
    updateNextDatePreview();
  }

  function renderAppendixInputs() {
    updateNextDatePreview();
    const isFreight = state.prediction ? state.prediction.isFreight : false;
    const isSide = state.switches.doorType === 'side';
    const pageN = Math.max(1, parseInt(state.pageInfo.floors, 10) || 1);
    const pageStations = Math.max(1, parseInt(state.pageInfo.stations, 10) || pageN);
    const pageDoors = Math.max(1, parseInt(state.pageInfo.doors, 10) || pageStations);
    const floorList = getEffectiveFloorList();
    const sampled = Rules.sampleRealFloors(floorList);
    const hasThrough = Boolean(Rules.parseThroughDoors(state.floorConfig.throughDoors).length);
    const hasMissing = Boolean(String(state.floorConfig.missingFloors || '').trim());

    root.querySelector('#ta-app-floors').value = String(getEffectiveTotalFloors());
    root.querySelector('#ta-floor-start').value = state.floorConfig.floorStart || '';
    root.querySelector('#ta-floor-end').value = state.floorConfig.floorEnd || '';
    root.querySelector('#ta-floor-missing').value = state.floorConfig.missingFloors || '';
    root.querySelector('#ta-floor-through').value = state.floorConfig.throughDoors || '';

    const hasCustom = String(state.floorConfig.floorStart || '').trim() !== '' && String(state.floorConfig.floorEnd || '').trim() !== '';
    const previewEl = root.querySelector('#ta-sampled-preview');
    let previewText = `附表一抽查（${sampled.length} 行）：${sampled.join(', ')}`;
    if (!state.switches.over15Years) {
      previewText += '（未超15年，A1.2.7.2全"-"）';
    }
    const targetCount = hasThrough ? pageDoors : pageStations;
    const targetLabel = hasThrough ? `门=${pageDoors}` : `站=${pageStations}`;
    if ((hasCustom || hasMissing || hasThrough) && floorList.length !== targetCount) {
      previewText += ` | ⚠ 共 ${floorList.length} ≠ 页面[${targetLabel}]`;
      previewEl.style.color = '#b45309';
    } else if (hasCustom || hasMissing || hasThrough) {
      previewText += ` | 共 ${floorList.length} 匹配页面`;
      previewEl.style.color = '#15803d';
    } else {
      previewEl.style.color = '#64748b';
    }
    previewEl.textContent = previewText;

    root.querySelectorAll('.ta-seg[data-app-seg]').forEach((group) => {
      const key = group.getAttribute('data-app-seg');
      group.querySelectorAll('button').forEach((btn) => {
        btn.classList.toggle('active', btn.getAttribute('data-val') === state.appendix[key]);
      });
    });

    root.querySelector('#ta-gap-label').textContent = isFreight ? '门间隙(载货梯)' : '门间隙(乘客梯)';
    root.querySelector('#ta-gap-min').value = String(isFreight ? state.appendix.freightGapMin : state.appendix.passengerGapMin);
    root.querySelector('#ta-gap-max').value = String(isFreight ? state.appendix.freightGapMax : state.appendix.passengerGapMax);

    root.querySelector('#ta-unfav-label').textContent = isSide ? '不利点(旁开门)' : '不利点(中分门)';
    root.querySelector('#ta-unfav-min').value = String(isSide ? state.appendix.sideGapMin : state.appendix.centerGapMin);
    root.querySelector('#ta-unfav-max').value = String(isSide ? state.appendix.sideGapMax : state.appendix.centerGapMax);

    root.querySelector('#ta-lock-min').value = String(state.appendix.lockDepthMin);
    root.querySelector('#ta-lock-max').value = String(state.appendix.lockDepthMax);

    const disableNumericGap = !state.switches.over15Years || state.appendix.over15GapMode === 'check';
    root.querySelector('#ta-range-gap-row').style.opacity = disableNumericGap ? '0.45' : '1';
    root.querySelector('#ta-range-unfav-row').style.opacity = disableNumericGap ? '0.45' : '1';
  }

  function applyRecordToState(rec) {
    if (!rec) return;

    // 1. 先应用硬件开关；时间/规范 5 项优先保留页面 [制造日期] 预判（除非 v1 导入无 overrides 或 v2 显式勾选例外）
    const isV2 = Boolean(rec.overrides && Object.keys(rec.overrides).length > 0) || Boolean(rec.projectName || rec.unitLabel || rec.floorStart);
    const predKeys = new Set(['over15Years', 'needBrake125', 'node1_old95', 'node2_before2017', 'node3_before2024']);

    if (rec.switches) {
      Object.keys(rec.switches).forEach((k) => {
        if (rec.switches[k] === undefined || !(k in state.switches)) return;
        if (isV2 && predKeys.has(k)) return; // v2 格式默认由电脑自动预判，不盲目覆盖
        state.switches[k] = rec.switches[k];
      });
    }

    // 2. 应用梯龄（按监检日期）与旧版 overrides
    state.ageYearsOverride = rec.elevatorAgeYears !== undefined && rec.elevatorAgeYears !== null ? String(rec.elevatorAgeYears).trim() : '';
    const ageInput = root.querySelector('#ta-inp-age-years');
    if (ageInput) ageInput.value = state.ageYearsOverride;
    if (state.ageYearsOverride !== '') {
      const agePred = Rules.predictAgeSwitches(Number(state.ageYearsOverride));
      if (agePred) {
        state.switches.over15Years = agePred.over15Years;
        state.switches.needBrake125 = agePred.needBrake125;
      }
    }
    if (rec.overrides) {
      if (rec.overrides.forceOver15) state.switches.over15Years = true;
      if (rec.overrides.forceBrake125) state.switches.needBrake125 = true;
      if (rec.overrides.forceNode1) state.switches.node1_old95 = true;
      if (rec.overrides.isNew2023) {
        state.switches.node1_old95 = false;
        state.switches.node2_before2017 = false;
        state.switches.node3_before2024 = false;
      }
    }
    // 2.5 应用新版手机端逐项 nodeOverrides（true/false 优先于电脑自动预判，'auto' 保持预判）
    if (rec.nodeOverrides && typeof rec.nodeOverrides === 'object') {
      ['over15Years', 'needBrake125', 'node1_old95', 'node2_before2017', 'node3_before2024'].forEach((k) => {
        if (rec.nodeOverrides[k] === true || rec.nodeOverrides[k] === false) {
          state.switches[k] = rec.nodeOverrides[k];
        }
      });
    }

    // 3. 同步真实楼层站与贯通门（支持仅填缺层而不填起止层）
    if (rec.floorStart && rec.floorEnd) {
      state.floorConfig.floorStart = String(rec.floorStart);
      state.floorConfig.floorEnd = String(rec.floorEnd);
    } else {
      state.floorConfig.floorStart = '';
      state.floorConfig.floorEnd = '';
    }
    state.floorConfig.missingFloors = String(rec.missingFloors || '');
    state.floorConfig.throughDoors = String(rec.throughDoors || '');
    state.photos.devicePhoto = rec.devicePhoto || '';
    syncInspectorPhotoFromCompany();

    renderSwitches();
    renderPhotoSection();
  }

  function resetAppliedRecordState() {
    state.floorConfig = { floorStart: '', floorEnd: '', missingFloors: '', throughDoors: '' };
    state.ageYearsOverride = '';
    state.lastAppendix1Rows = null;
    state.lastAppendix2Rows = null;
    state.lastAppendixFingerprint = '';
    const ageInput = root.querySelector('#ta-inp-age-years');
    if (ageInput) ageInput.value = '';
    state.photos.devicePhoto = '';
    applyPagePrediction();
    syncInspectorPhotoFromCompany();
    renderPhotoSection();
  }

  function runAutoMatch(silentIfNone = true) {
    if (!state.importedRecords.length) {
      state.matchedIndex = -1;
      state.matchInfo = null;
      resetAppliedRecordState();
      renderImportSection();
      return;
    }
    const ctx = state.photos.parentTask;
    const res = Rules.matchRecordDetailed(state.importedRecords, {
      declareSeListId: (ctx && ctx.declareSeListId) || '',
      declareSeCode: (ctx && ctx.declareSeCode) || '',
      flowNo: (ctx && ctx.flowNo) || '',
      companyName: state.pageInfo.companyName || (ctx && ctx.companyName) || '',
      regCode: state.pageInfo.regCode,
      certNo: state.pageInfo.certNo,
      productNo: state.pageInfo.productNo,
      unitNo: state.pageInfo.unitNo
    });
    if (res && res.status === 'matched') {
      state.matchedIndex = res.index;
      state.matchInfo = res;
      applyRecordToState(res.record);
      const label = res.record.declareSeCode || res.record.unitLabel || res.record.deviceId;
      showStatus(`已自动匹配：${label}（${res.matchedField}）`, 'success');
    } else if (res && ['conflict', 'wrong_task', 'unchecked', 'ambiguous'].includes(res.status)) {
      state.matchedIndex = -1;
      state.matchInfo = res;
      resetAppliedRecordState();
      showStatus(res.message, 'warn');
    } else {
      state.matchedIndex = -1;
      state.matchInfo = null;
      resetAppliedRecordState();
      if (!silentIfNone) {
        showStatus('未自动命中当前电梯，请从下拉列表选择（已将同流转单/本单位置顶）', 'warn');
      }
    }
    renderImportSection();
  }

  function applyPagePrediction() {
    readPageInfo();
    if (state.prediction && state.prediction.predictedSwitches) {
      Object.assign(state.switches, state.prediction.predictedSwitches);
    }
    renderPageInfo();
    renderSwitches();
  }

  // ---------------- 事件绑定 ----------------
  function bindEvents() {
    root.querySelector('#ta-open-btn').addEventListener('click', () => {
      state.expanded = true;
      renderPanelVisibility();
      storageSet({ [STORAGE_KEYS.PANEL_EXPANDED]: true });
    });

    root.querySelector('#ta-collapse-btn').addEventListener('click', () => {
      state.expanded = false;
      renderPanelVisibility();
      storageSet({ [STORAGE_KEYS.PANEL_EXPANDED]: false });
    });

    root.querySelector('#ta-btn-save-company').addEventListener('click', async () => {
      const name = getMetaValue('使用单位名称');
      const credit = root.querySelector('#ta-inp-credit').value.trim() || getMetaValue('统一社会信用代码');
      const mgr = getMetaValue('安全管理人员');
      const maintUnit = root.querySelector('#ta-inp-maint-unit').value.trim() || getMetaValue('维护保养单位名称');
      const maintPhone = root.querySelector('#ta-inp-maint-phone').value.trim() || getMetaValue('维护保养单位电话');
      await saveCompanyProfile(name, credit, mgr, false, {
        maintUnit: maintUnit === '/' ? '' : maintUnit,
        maintPhone: maintPhone === '/' ? '' : maintPhone
      });
      if (credit && !getMetaValue('统一社会信用代码')) setMetaValue('统一社会信用代码', credit);
      if (maintUnit && maintUnit !== '/') setMetaValue('维护保养单位名称', maintUnit);
      if (maintPhone && maintPhone !== '/') setMetaValue('维护保养单位电话', maintPhone);
    });

    const saveQuickCompanyField = async () => {
      const name = getMetaValue('使用单位名称');
      if (!name) return;
      const credit = root.querySelector('#ta-inp-credit').value.trim();
      const maintUnit = root.querySelector('#ta-inp-maint-unit').value.trim();
      const maintPhone = root.querySelector('#ta-inp-maint-phone').value.trim();
      if (credit) setMetaValue('统一社会信用代码', credit);
      if (maintUnit) setMetaValue('维护保养单位名称', maintUnit);
      if (maintPhone) setMetaValue('维护保养单位电话', maintPhone);
      await saveCompanyProfile(name, credit, undefined, true, { maintUnit, maintPhone });
    };
    ['#ta-inp-credit', '#ta-inp-maint-unit', '#ta-inp-maint-phone'].forEach((sel) => {
      root.querySelector(sel).addEventListener('change', saveQuickCompanyField);
    });

    root.querySelector('#ta-inp-age-years').addEventListener('input', (e) => {
      const val = e.target.value.trim();
      state.ageYearsOverride = val;
      if (val === '') {
        if (state.prediction && state.prediction.predictedSwitches) {
          state.switches.over15Years = state.prediction.predictedSwitches.over15Years;
          state.switches.needBrake125 = state.prediction.predictedSwitches.needBrake125;
        }
      } else {
        const agePred = Rules.predictAgeSwitches(Number(val));
        if (agePred) {
          state.switches.over15Years = agePred.over15Years;
          state.switches.needBrake125 = agePred.needBrake125;
        }
      }
      renderSwitches();
    });

    root.querySelector('#ta-btn-toggle-companies').addEventListener('click', () => {
      root.querySelector('#ta-company-list').classList.toggle('show');
    });

    const importReturnPayload = async (rawOrObj, sourceLabel) => {
      const payload = Rules.parseImportedPayload(
        typeof rawOrObj === 'string' ? rawOrObj : JSON.stringify(rawOrObj)
      );
      state.importedRecords = payload.records;
      await storageSet({ [STORAGE_KEYS.IMPORTED_RECORDS]: payload.records });
      const mergedFlow = await mergeImportedFlowMeta(payload.flowMeta);
      const merged = await mergeImportedUnitMeta(payload.unitMeta);
      applyPagePrediction();
      await refreshParentTaskContext();
      const autoComp = applyCompanyProfileIfEmpty(false);
      syncInspectorPhotoFromCompany();
      renderPhotoSection();
      runAutoMatch(false);
      const extra = [];
      if (sourceLabel) extra.push(`来源：${sourceLabel}`);
      if (mergedFlow > 0) extra.push(`已导入 ${mergedFlow} 张流转单共用信息`);
      else if (merged > 0) extra.push(`已导入 ${merged} 家单位信息`);
      if (autoComp.filled.length > 0) extra.push(`已自动填充 ${autoComp.filled.join('、')}`);
      if (extra.length > 0) {
        showStatus(`${root.querySelector('#ta-status').textContent}\n${extra.join('；')}`, 'success');
      }
    };

    const doPullCode = async () => {
      const Sync = window.TaianSyncClient;
      if (!Sync) {
        showStatus('同步模块未加载，请刷新页面重试', 'error');
        return;
      }
      const inp = root.querySelector('#ta-inp-pull-code');
      const code = Sync.normalizeCode(inp.value);
      if (!/^\d{4,8}$/.test(code)) {
        showStatus('请输入手机生成的 6 位数字回传码', 'warn');
        return;
      }
      const btn = root.querySelector('#ta-btn-pull-code');
      btn.disabled = true;
      btn.textContent = '拉取中';
      try {
        const res = await Sync.pullFromCloud(code);
        if (res.kind === 'presync') {
          showStatus('这是发给手机的待检任务码，请输入手机生成的回传码', 'warn');
          return;
        }
        await importReturnPayload(res.payload, `云端码 ${Sync.formatCodeDisplay(res.code)}`);
        inp.value = '';
      } catch (err) {
        showStatus(`云端拉取失败：${err.message || err}`, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = '☁ 拉取';
      }
    };
    root.querySelector('#ta-btn-pull-code').addEventListener('click', doPullCode);
    root.querySelector('#ta-inp-pull-code').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') doPullCode();
    });

    const pasteBox = root.querySelector('#ta-paste-box');
    const pasteTa = root.querySelector('#ta-paste-ta');
    root.querySelector('#ta-btn-paste-toggle').addEventListener('click', () => {
      const show = pasteBox.style.display === 'none' || !pasteBox.style.display;
      pasteBox.style.display = show ? 'block' : 'none';
      if (show) pasteTa.focus();
    });
    root.querySelector('#ta-btn-paste-cancel').addEventListener('click', () => {
      pasteBox.style.display = 'none';
    });
    root.querySelector('#ta-btn-paste-apply').addEventListener('click', async () => {
      const Sync = window.TaianSyncClient;
      if (!Sync) {
        showStatus('同步模块未加载', 'error');
        return;
      }
      try {
        const obj = await Sync.decodeTransferText(pasteTa.value);
        await importReturnPayload(obj, '粘贴文本');
        pasteTa.value = '';
        pasteBox.style.display = 'none';
      } catch (err) {
        showStatus(`文本解析失败：${err.message || err}`, 'error');
      }
    });

    const fileInput = root.querySelector('#ta-file-json');
    root.querySelector('#ta-btn-import-json').addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => {
      const file = fileInput.files && fileInput.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          await importReturnPayload(reader.result, 'JSON 文件');
        } catch (err) {
          showStatus(`JSON 解析失败：${err.message || err}`, 'error');
        } finally {
          fileInput.value = '';
        }
      };
      reader.readAsText(file, 'utf-8');
    });

    root.querySelector('#ta-btn-rematch').addEventListener('click', () => {
      applyPagePrediction();
      runAutoMatch(false);
    });

    root.querySelector('#ta-btn-clear-json').addEventListener('click', async () => {
      state.importedRecords = [];
      state.matchedIndex = -1;
      state.matchInfo = null;
      await storageSet({ [STORAGE_KEYS.IMPORTED_RECORDS]: [] });
      resetAppliedRecordState();
      renderImportSection();
      showStatus('已清空导入的 JSON 记录并重置已套用项', 'info');
    });

    root.querySelector('#ta-record-select').addEventListener('change', (e) => {
      const idx = parseInt(e.target.value, 10);
      if (idx >= 0 && state.importedRecords[idx]) {
        state.matchedIndex = idx;
        state.matchInfo = null;
        applyPagePrediction();
        applyRecordToState(state.importedRecords[idx]);
        renderImportSection();
        const rec = state.importedRecords[idx];
        showStatus(`已切换至：${rec.projectName ? rec.projectName + ' · ' : ''}${rec.unitLabel || rec.deviceId}`, 'info');
      }
    });

    root.querySelector('#ta-btn-repredict').addEventListener('click', () => {
      applyPagePrediction();
      showStatus(`已按 [制造日期] 重新预判：${state.prediction.ageLabel}`, 'info');
    });

    const checkboxMap = {
      '#ta-sw-over15': 'over15Years',
      '#ta-sw-brake125': 'needBrake125',
      '#ta-sw-node1': 'node1_old95',
      '#ta-sw-node2': 'node2_before2017',
      '#ta-sw-node3': 'node3_before2024',
      '#ta-sw-twoRopes': 'twoRopes',
      '#ta-sw-safetyWindow': 'safetyWindow',
      '#ta-sw-safetyDoor': 'safetyDoor',
      '#ta-sw-pitAccessible': 'pitAccessible',
      '#ta-sw-drumBrake': 'drumBrake',
      '#ta-sw-nonMetalCounterweight': 'nonMetalCounterweight',
      '#ta-sw-bypass': 'hasBypassOverride'
    };
    Object.keys(checkboxMap).forEach((sel) => {
      const key = checkboxMap[sel];
      root.querySelector(sel).addEventListener('change', (e) => {
        state.switches[key] = e.target.checked;
        renderSwitches();
      });
    });

    root.querySelectorAll('.ta-seg[data-seg]').forEach((group) => {
      const key = group.getAttribute('data-seg');
      group.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.switches[key] = btn.getAttribute('data-val');
          renderSwitches();
        });
      });
    });

    const saveDefaults = () => {
      state.defaults.instrument = root.querySelector('#ta-def-instrument').value;
      state.defaults.note = root.querySelector('#ta-def-note').value;
      state.defaults.inspectionDate = root.querySelector('#ta-def-date').value;
      state.defaults.syncAllDates = root.querySelector('#ta-opt-sync-dates').checked;
      state.defaults.fillDashForEmpty = root.querySelector('#ta-opt-dash-empty').checked;
      state.defaults.forceRemarkDash = root.querySelector('#ta-opt-force-remark').checked;
      state.defaults.autoUploadAppendix = root.querySelector('#ta-opt-auto-upload-appendix').checked;
      state.defaults.autoUploadPhotos = root.querySelector('#ta-opt-auto-upload-photos').checked;
      updateNextDatePreview();
      storageSet({ [STORAGE_KEYS.DEFAULTS]: state.defaults });
    };
    ['#ta-def-instrument', '#ta-def-note', '#ta-def-date'].forEach((sel) => {
      root.querySelector(sel).addEventListener('input', saveDefaults);
      root.querySelector(sel).addEventListener('change', saveDefaults);
    });
    ['#ta-opt-sync-dates', '#ta-opt-dash-empty', '#ta-opt-force-remark', '#ta-opt-auto-upload-appendix', '#ta-opt-auto-upload-photos'].forEach((sel) => {
      root.querySelector(sel).addEventListener('change', saveDefaults);
    });

    // 现场照片交互
    const lightbox = root.querySelector('#ta-photo-lightbox');
    const lightboxImg = root.querySelector('#ta-lightbox-img');
    lightbox.addEventListener('click', () => lightbox.classList.remove('show'));
    root.querySelector('#ta-thumb-device').addEventListener('click', () => {
      if (!state.photos.devicePhoto) return;
      lightboxImg.src = state.photos.devicePhoto;
      lightbox.classList.add('show');
    });
    root.querySelector('#ta-thumb-inspector').addEventListener('click', () => {
      if (!state.photos.inspectorPhoto) return;
      lightboxImg.src = state.photos.inspectorPhoto;
      lightbox.classList.add('show');
    });

    const devFileInput = root.querySelector('#ta-file-photo-device');
    root.querySelector('#ta-btn-pick-device').addEventListener('click', () => devFileInput.click());
    devFileInput.addEventListener('change', async () => {
      const f = devFileInput.files && devFileInput.files[0];
      if (!f) return;
      try {
        state.photos.devicePhoto = await compressImageFile(f);
        renderPhotoSection();
        showStatus('已载入设备唯一性照片（压缩后就绪）', 'info');
      } catch (err) {
        showStatus(`图片处理失败：${err.message || err}`, 'error');
      } finally {
        devFileInput.value = '';
      }
    });
    root.querySelector('#ta-btn-clear-device').addEventListener('click', () => {
      state.photos.devicePhoto = '';
      renderPhotoSection();
    });

    const insFileInput = root.querySelector('#ta-file-photo-inspector');
    root.querySelector('#ta-btn-pick-inspector').addEventListener('click', () => insFileInput.click());
    insFileInput.addEventListener('change', async () => {
      const f = insFileInput.files && insFileInput.files[0];
      if (!f) return;
      try {
        const dataUrl = await compressImageFile(f);
        state.photos.inspectorPhoto = dataUrl;
        if (state.pageInfo.companyName) {
          await saveCompanyInspectorPhoto(state.pageInfo.companyName, dataUrl);
          showStatus('已记住本单位共用检验人员合照', 'success');
        } else {
          showStatus('已载入检验人员合照', 'info');
        }
        renderPhotoSection();
      } catch (err) {
        showStatus(`图片处理失败：${err.message || err}`, 'error');
      } finally {
        insFileInput.value = '';
      }
    });
    root.querySelector('#ta-btn-clear-inspector').addEventListener('click', async () => {
      state.photos.inspectorPhoto = '';
      if (state.pageInfo.companyName) {
        await saveCompanyInspectorPhoto(state.pageInfo.companyName, '');
      }
      renderPhotoSection();
    });

    root.querySelector('#ta-btn-upload-photos').addEventListener('click', async () => {
      const btn = root.querySelector('#ta-btn-upload-photos');
      btn.disabled = true;
      try {
        const includeDevice = Boolean(root.querySelector('#ta-chk-photo-device').checked);
        const includeInspector = Boolean(root.querySelector('#ta-chk-photo-inspector').checked);
        const res = await uploadPhotosToPlatform({ force: true, includeDevice, includeInspector });
        showStatus(res.message, res.status === 'ok' ? 'success' : (res.status === 'error' ? 'error' : 'warn'));
      } finally {
        btn.disabled = false;
      }
    });

    root.querySelector('#ta-btn-dl-photos').addEventListener('click', () => {
      const tag = (state.pageInfo.unitNo || state.pageInfo.certNo || 'elevator').replace(/[^\w\u4e00-\u9fa5#-]/g, '_');
      let count = 0;
      if (state.photos.devicePhoto) {
        const b = dataUrlToBlob(state.photos.devicePhoto);
        downloadBinary(b, `${tag}_唯一性编号.jpg`, 'image/jpeg');
        count += 1;
      }
      if (state.photos.inspectorPhoto) {
        const b = dataUrlToBlob(state.photos.inspectorPhoto);
        downloadBinary(b, `${tag}_检验人员.jpg`, 'image/jpeg');
        count += 1;
      }
      showStatus(count > 0 ? `已下载 ${count} 张照片` : '当前没有可下载的照片', count > 0 ? 'success' : 'warn');
    });
    root.querySelector('#ta-btn-fill-inst').addEventListener('click', () => {
      root.querySelector('#ta-def-instrument').value = DEFAULT_INSTRUMENT_PRESET;
      saveDefaults();
      showStatus('已填入常用仪器组（可按需删改）', 'info');
    });

    const saveAppendix = () => {
      storageSet({ [STORAGE_KEYS.APPENDIX_SETTINGS]: state.appendix });
    };

    root.querySelector('#ta-app-floors').addEventListener('input', (e) => {
      const v = parseInt(e.target.value, 10);
      state.totalFloorsOverride = Number.isFinite(v) && v >= 1 ? v : null;
      renderAppendixInputs();
    });

    root.querySelector('#ta-floor-start').addEventListener('input', (e) => {
      state.floorConfig.floorStart = e.target.value.trim();
      renderAppendixInputs();
    });
    root.querySelector('#ta-floor-end').addEventListener('input', (e) => {
      state.floorConfig.floorEnd = e.target.value.trim();
      renderAppendixInputs();
    });
    root.querySelector('#ta-floor-missing').addEventListener('input', (e) => {
      state.floorConfig.missingFloors = e.target.value.trim();
      renderAppendixInputs();
    });
    root.querySelector('#ta-floor-through').addEventListener('input', (e) => {
      state.floorConfig.throughDoors = e.target.value.trim();
      renderAppendixInputs();
    });

    root.querySelectorAll('.ta-seg[data-app-seg]').forEach((group) => {
      const key = group.getAttribute('data-app-seg');
      group.querySelectorAll('button').forEach((btn) => {
        btn.addEventListener('click', () => {
          state.appendix[key] = btn.getAttribute('data-val');
          saveAppendix();
          renderAppendixInputs();
        });
      });
    });

    const bindRangeInput = (sel, getterKeyFn) => {
      root.querySelector(sel).addEventListener('change', (e) => {
        const val = parseFloat(e.target.value);
        if (!Number.isFinite(val)) return;
        const key = getterKeyFn();
        state.appendix[key] = Number(val.toFixed(1));
        saveAppendix();
      });
    };
    bindRangeInput('#ta-gap-min', () => (state.prediction && state.prediction.isFreight ? 'freightGapMin' : 'passengerGapMin'));
    bindRangeInput('#ta-gap-max', () => (state.prediction && state.prediction.isFreight ? 'freightGapMax' : 'passengerGapMax'));
    bindRangeInput('#ta-unfav-min', () => (state.switches.doorType === 'side' ? 'sideGapMin' : 'centerGapMin'));
    bindRangeInput('#ta-unfav-max', () => (state.switches.doorType === 'side' ? 'sideGapMax' : 'centerGapMax'));
    bindRangeInput('#ta-lock-min', () => 'lockDepthMin');
    bindRangeInput('#ta-lock-max', () => 'lockDepthMax');

    root.querySelector('#ta-btn-fill-appendix').addEventListener('click', async () => {
      const res = await fillAppendixTables({ upload: true, reuseIfUnchanged: true });
      if (res.sync1.ok && res.sync2.ok) {
        showStatus(`附表一(${res.rows1.length}行)、附表二(${res.rows2.length}行)已同步服务端并刷新`, 'success');
      } else if (res.sync1.reason === 'local_file') {
        showStatus(`已更新本地附表预览（附表一 ${res.sampledFloors.join(', ')} 层，附表二 ${res.totalFloors} 层）`, 'success');
      } else {
        showStatus(`附表已更新预览与缓存；服务端未自动同步(${res.sync1.message || res.sync2.message})，可复制TSV或双击附表一键填入`, 'warn');
      }
    });

    root.querySelector('#ta-btn-copy-app1').addEventListener('click', async () => {
      if (!state.lastAppendix1Rows) generateCurrentAppendixData();
      const ok = await copyTextToClipboard(Xls.toTsv(state.lastAppendix1Rows));
      showStatus(ok ? `已复制附表一 ${state.lastAppendix1Rows.length} 行 TSV（可在编辑器首格 Ctrl+V）` : '复制失败', ok ? 'success' : 'error');
    });

    root.querySelector('#ta-btn-copy-app2').addEventListener('click', async () => {
      if (!state.lastAppendix2Rows) generateCurrentAppendixData();
      const ok = await copyTextToClipboard(Xls.toTsv(state.lastAppendix2Rows));
      showStatus(ok ? `已复制附表二 ${state.lastAppendix2Rows.length} 行 TSV（可在编辑器首格 Ctrl+V）` : '复制失败', ok ? 'success' : 'error');
    });

    root.querySelector('#ta-btn-dl-app1').addEventListener('click', () => {
      if (!state.lastAppendix1Rows) generateCurrentAppendixData();
      const bytes = Xls.buildAppendix1Xls(state.lastAppendix1Rows);
      const tag = (state.pageInfo.unitNo || state.pageInfo.certNo || 'elevator').replace(/[^\w\u4e00-\u9fa5#-]/g, '_');
      downloadBinary(bytes, `附表一_${tag}.xls`, 'application/vnd.ms-excel');
      showStatus('已下载附表一 .xls（可在附表弹窗点“上传excel”导入）', 'success');
    });

    root.querySelector('#ta-btn-dl-app2').addEventListener('click', () => {
      if (!state.lastAppendix2Rows) generateCurrentAppendixData();
      const bytes = Xls.buildAppendix2Xls(state.lastAppendix2Rows);
      const tag = (state.pageInfo.unitNo || state.pageInfo.certNo || 'elevator').replace(/[^\w\u4e00-\u9fa5#-]/g, '_');
      downloadBinary(bytes, `附表二_${tag}.xls`, 'application/vnd.ms-excel');
      showStatus('已下载附表二 .xls（可在附表弹窗点“上传excel”导入）', 'success');
    });

    root.querySelector('#ta-btn-fill-all').addEventListener('click', runFillAll);
  }

  // ---------------- 初始化 ----------------
  async function init() {
    bindEvents();

    const stored = await storageGet([
      STORAGE_KEYS.PANEL_EXPANDED,
      STORAGE_KEYS.DEFAULTS,
      STORAGE_KEYS.APPENDIX_SETTINGS,
      STORAGE_KEYS.COMPANY_PROFILES,
      STORAGE_KEYS.FLOW_PROFILES,
      STORAGE_KEYS.IMPORTED_RECORDS
    ]);

    if (typeof stored[STORAGE_KEYS.PANEL_EXPANDED] === 'boolean') {
      state.expanded = stored[STORAGE_KEYS.PANEL_EXPANDED];
    }
    if (stored[STORAGE_KEYS.DEFAULTS]) {
      const savedDef = stored[STORAGE_KEYS.DEFAULTS];
      state.defaults = Object.assign(state.defaults, savedDef);
      // 默认仪器组升级到含 TG082 温湿度计的最新版本
      if (!savedDef.instrument || savedDef.instrument === Rules.OLD_INSTRUMENT_PRESET) {
        state.defaults.instrument = DEFAULT_INSTRUMENT_PRESET;
      }
      // 每次打开新报告默认当天，避免跨天沿用昨日日期
      state.defaults.inspectionDate = Rules.formatDateIso(new Date());
      // 若旧配置未显式存过自动上传附表开关，保持默认关闭
      if (savedDef.autoUploadAppendix === undefined) state.defaults.autoUploadAppendix = false;
    }
    if (stored[STORAGE_KEYS.APPENDIX_SETTINGS]) {
      state.appendix = Object.assign({}, Rules.DEFAULT_APPENDIX_SETTINGS, stored[STORAGE_KEYS.APPENDIX_SETTINGS]);
    }
    if (stored[STORAGE_KEYS.COMPANY_PROFILES] && typeof stored[STORAGE_KEYS.COMPANY_PROFILES] === 'object') {
      state.companyProfiles = stored[STORAGE_KEYS.COMPANY_PROFILES];
    }
    if (stored[STORAGE_KEYS.FLOW_PROFILES] && typeof stored[STORAGE_KEYS.FLOW_PROFILES] === 'object') {
      state.flowProfiles = stored[STORAGE_KEYS.FLOW_PROFILES];
    }
    if (Array.isArray(stored[STORAGE_KEYS.IMPORTED_RECORDS])) {
      state.importedRecords = stored[STORAGE_KEYS.IMPORTED_RECORDS];
    }

    renderPanelVisibility();
    applyPagePrediction();
    renderDefaultInputs();
    renderCompanySection();
    bindCompanyAutoMemoryListeners();
    await refreshParentTaskContext();
    syncInspectorPhotoFromCompany();
    renderPhotoSection();

    const autoComp = applyCompanyProfileIfEmpty(false);
    renderCompanyQuickInputs();
    if (autoComp.filled.length > 0) {
      showStatus(`已自动填入记忆项：${autoComp.filled.join('、')}`, 'success');
    }

    runAutoMatch(true);
    setupBatchWorkerListener();
  }

  function setupBatchWorkerListener() {
    if (window === window.top) return;
    const docId = (document.getElementById('hd_docId__') || {}).value || '';
    try {
      window.parent.postMessage({ source: 'taian-autofill-batch', event: 'ready', docId }, '*');
    } catch {
      return;
    }

    window.addEventListener('message', async (event) => {
      const msg = event.data;
      if (!msg || msg.source !== 'taian-mytask-batch' || msg.action !== 'executeBatchFill') return;
      const reply = (payload) => {
        try {
          event.source.postMessage(
            Object.assign({ source: 'taian-autofill-batch', event: 'done', reqId: msg.reqId }, payload),
            '*'
          );
        } catch {}
      };
      try {
        const taskRow = msg.taskRow || {};
        if (taskRow.declareSeListId) {
          const existingCount = await fetchExistingPhotoCount(taskRow.declareSeListId);
          state.photos.parentTask = {
            isBatch: true,
            declareSeListId: String(taskRow.declareSeListId),
            declareSeCode: String(taskRow.declareSeCode || ''),
            flowNo: String(taskRow.flowNo || ''),
            taskSeq: String(taskRow.taskSeq || ''),
            companyName: String(taskRow.companyName || ''),
            regCode: String(taskRow.regCode || ''),
            existingCount: existingCount,
            treeType: 'record',
            canRefresh: false
          };
        }
        if (msg.flowMeta) await mergeImportedFlowMeta(msg.flowMeta);
        if (msg.unitMeta) await mergeImportedUnitMeta(msg.unitMeta);

        applyPagePrediction();
        if (msg.record) applyRecordToState(msg.record);
        syncInspectorPhotoFromCompany();

        const opts = msg.options || {};
        const fillRes = await runFillAll({
          uploadAppendix: Boolean(opts.uploadAppendix),
          uploadPhotos: Boolean(opts.uploadPhotos),
          inspectionDate: opts.inspectionDate || '',
          skipBtnDisable: true,
          overrides: Object.assign({ onlyFillEmpty: true }, msg.overrides || {})
        });

        let saveMsg = '';
        let saveOk = true;
        if (opts.autoSave) {
          if (!fillRes.ok) {
            reply({
              ok: false,
              summary: `${fillRes.summary || ''} · 前序失败已中止保存`,
              error: fillRes.error || '附表或照片步骤失败，未执行保存'
            });
            return;
          }
          const saveRes = await callPageBridge('saveReportForm', {}, 15000);
          saveOk = Boolean(saveRes && saveRes.ok);
          saveMsg = (saveRes && saveRes.detail && saveRes.detail.msg) || (saveOk ? '已保存' : '保存失败');
        }

        const ok = Boolean(fillRes.ok && saveOk);
        reply({
          ok,
          summary: `${fillRes.summary || ''}${opts.autoSave ? ` · ${saveOk ? '已保存' : `保存失败(${saveMsg})`}` : ''}`,
          error: ok ? '' : (fillRes.error || saveMsg || '未知错误')
        });
      } catch (err) {
        reply({ ok: false, summary: '', error: err && err.message ? err.message : String(err) });
      }
    });
  }

  init();
})();
