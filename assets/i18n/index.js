/* ============================================================
   轻量多语言引擎（无依赖，纯静态）
   资源文件：assets/i18n/zh.js、assets/i18n/en.js …（仅文案数据）
   加载顺序（见 index.html）：
     assets/i18n/zh.js  →  assets/i18n/en.js  →  assets/i18n/index.js  →  assets/app.js
   对外暴露 window.HWDB_I18N；新增语言只需：
     1. 复制一份资源文件（如 ja.js）并替换文案；
     2. 在 index.html 中按需引入；
     3. 页面右上角语言按钮会自动轮换 available 中的所有语言。
   ============================================================ */
(function () {
  'use strict';

  const RES = window.HWDB_I18N_RES || {};
  const ORDER = Object.keys(RES);                 // 资源加载顺序即切换顺序
  const FALLBACK = RES.en ? 'en' : (ORDER[0] || 'zh');
  const STORAGE_KEY = 'hwdb-lang';

  /* 处理器 / 显卡分类（products.type）→ 文案 key */
  const SEG_LABEL_KEYS = {
    cpu: { dk: 'segCpuDk', mb: 'segCpuMb', dw: 'segCpuDw', mw: 'segCpuMw', sv: 'segCpuSv', ed: 'segCpuEd', cs: 'segCpuCs', __other__: 'segOther' },
    gpu: { dk: 'segGpuDk', mb: 'segGpuMb', dw: 'segGpuDw', mw: 'segGpuMw', sv: 'segGpuSv', sc: 'segGpuSc', ed: 'segGpuEd', cs: 'segGpuCs', cm: 'segGpuCm', __other__: 'segOther' }
  };

  let current = RES.zh ? 'zh' : FALLBACK;

  function has(obj, key) {
    return !!obj && Object.prototype.hasOwnProperty.call(obj, key);
  }
  function normalize(code) {
    if (!code) return null;
    const low = String(code).toLowerCase();
    if (RES[low]) return low;
    const prefix = low.split(/[-_]/)[0];
    if (RES[prefix]) return prefix;
    return null;
  }
  function res() { return RES[current] || RES[FALLBACK] || {}; }

  /* ---------------- 生命周期 ---------------- */
  function init(browserLang) {
    let saved = null;
    try { saved = localStorage.getItem(STORAGE_KEY); } catch (err) { /* ignore */ }
    current = normalize(saved) || normalize(browserLang) || FALLBACK;
    return current;
  }
  function setLang(next) {
    const n = normalize(next);
    if (!n) return false;
    current = n;
    try { localStorage.setItem(STORAGE_KEY, current); } catch (err) { /* ignore */ }
    return true;
  }
  function getLang() { return current; }
  function available() { return ORDER.slice(); }
  /* 各语言的自称（用下拉框展示，不随当前界面语言变化） */
  function langName(code) {
    const n = normalize(code) || String(code || '');
    const r = RES[n];
    if (r && r.langName) return r.langName;
    if (r && r.htmlLang) return r.htmlLang;
    return n;
  }
  function nextLang() {
    if (!ORDER.length) return current;
    const i = ORDER.indexOf(current);
    return ORDER[(i + 1) % ORDER.length];
  }
  function htmlLang() {
    const r = res();
    return r.htmlLang || (current === 'zh' ? 'zh-CN' : current);
  }

  /* ---------------- 取词 ---------------- */
  function t(key, vars) {
    let s = res().ui ? res().ui[key] : undefined;
    if (s === undefined && current !== FALLBACK && RES[FALLBACK] && RES[FALLBACK].ui) {
      s = RES[FALLBACK].ui[key];
    }
    if (s === undefined) return key;
    if (!vars) return s;
    return String(s).replace(/\{(\w+)\}/g, function (m, k) {
      return has(vars, k) ? String(vars[k]) : m;
    });
  }

  /* ---------------- 字段名 ---------------- */
  function labelFor(type, key) {
    const r = res();
    const ov = r.overrides ? r.overrides[type] : null;
    if (has(ov, key)) return ov[key];
    if (has(r.fields, key)) return r.fields[key];
    if (current !== FALLBACK && RES[FALLBACK] && has(RES[FALLBACK].fields, key)) {
      return RES[FALLBACK].fields[key];
    }
    return key;
  }

  /* ---------------- SoC 芯片家族 / 系列名 ---------------- */
  function familyLabel(type, raw) {
    if (!raw) return '';
    if (raw === '__custom__') return t('customSeries');
    if (type !== 'soc') return raw;
    const map = res().socFamily || {};
    if (has(map, raw)) return map[raw];
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }
  function familyBucketLabel(type, key) {
    return key === '__none__' ? t('unclassified') : familyLabel(type, key);
  }
  function genBucketLabel(key) {
    return key === '__none__' ? t('unclassified') : key;
  }

  /* ---------------- 分类 / 筛选选项 / 发布时间 ---------------- */
  function segmentLabel(type, code) {
    if (type !== 'cpu' && type !== 'gpu') return '';
    const map = SEG_LABEL_KEYS[type];
    if (map && map[code]) return t(map[code]);
    return code || t('segOther');
  }
  function optionText(label, count) {
    return t('optionCount', { label: label, n: count });
  }
  function launchText(L) {
    if (!L || !L.kind) return '';
    if (L.kind === 'ym') return L.year + '-' + String(L.month).padStart(2, '0');
    if (L.kind === 'yq') return L.year + ' Q' + L.quarter;
    if (L.kind === 'y') {
      return L.uncertain ? L.year + t('launchExpectedSuffix') : String(L.year);
    }
    const base = String(L.raw || '').replace(/\s*[?？]\s*$/, '');
    return L.uncertain ? base + t('launchExpectedSuffix') : base;
  }

  window.HWDB_I18N = {
    init: init,
    setLang: setLang,
    getLang: getLang,
    langName: langName,
    nextLang: nextLang,
    available: available,
    htmlLang: htmlLang,
    t: t,
    labelFor: labelFor,
    familyLabel: familyLabel,
    familyBucketLabel: familyBucketLabel,
    genBucketLabel: genBucketLabel,
    segmentLabel: segmentLabel,
    optionText: optionText,
    launchText: launchText
  };
})();
