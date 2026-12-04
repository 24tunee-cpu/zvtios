const invoke = (...args) => {
  if (!window.api || typeof window.api.invoke !== 'function') {
    console.error('[invoke] window.api hazır değil', args[0]);
    return Promise.resolve({ success: false, error: 'api-not-ready' });
  }
  return window.api.invoke(...args);
};

let discountType = 'percent';
let kdvMode = 'haric';
let quoteCounter = 1;
let invoiceCounter = 1;
let companySettings = null;
let logoData = null;
let editingQuoteId = null;
let editingQuoteNo = null;
let editingQuoteDate = null;
let allQuotes = [];
let allInvoices = [];
let allCustomers = [];
let allExpenses = [];
let allJobs = [];
let allOverheads = [];
let allWorkers = [];
let allWorkerVisits = [];
let priceTemplates = [];
let selectedInvoiceQuote = null;
let selectedProfitQuoteId = null;
let editingExpenseId = null;
let editingOverheadId = null;
let editingWorkerId = null;
let editingWorkerVisitId = null;
let selectedWorkerId = null;
let workerCalCursor = new Date();
let selectedWorkerVisitDate = null;
let priceAdviceManual = false;
let scheduleCursor = new Date();
let scheduleViewMode = 'month';
let selectedScheduleDate = null;
let editingJobId = null;
let lineItems = [];
let engagementType = 'once';
let suppressServiceAutofill = false;

const QUOTE_STATUSES = ['Taslak', 'Gönderildi', 'Onaylandı', 'Reddedildi', 'PDF Hazır'];
const INVOICE_ELIGIBLE = ['Onaylandı', 'PDF Hazır'];
const CATALOG = window.SERVICE_CATALOG;

let dataLoadedAt = 0;
let customerStatsCache = new Map();
let quotesByClientName = null;
let expensesByQuoteId = null;
let jobsByDate = null;
let visitsByDate = null;
let monthPnLCache = new Map();
let pdfLibsPromise = null;

document.addEventListener('DOMContentLoaded', async () => {
  try {
    initWindowChrome();
    await loadSettings();
    await Promise.all([
      loadLogo(),
      loadTemplates(),
      loadQuotes({ skipRender: true }),
      loadCustomers({ skipPicker: false, skipCrm: true }),
      loadExpenses(),
      loadJobs(),
      loadOverheads(),
      loadWorkers(),
      loadWorkerVisits(),
    ]);
    allInvoices = [];
    dataLoadedAt = Date.now();
    rebuildLookupIndexes();
    if (!lineItems.length) {
      reloadServiceLineItems(false);
    } else {
      renderLineItems();
    }
    applyDefaultsToForm(true);
    calc();
    updateDate();
    updateEditingBanner();
    renderDashboard();
    window.__zvGetNotifContext = () => ({
      quotes: allQuotes,
      jobs: allJobs,
      visits: allWorkerVisits,
    });
    window.ZVNotifications?.scheduleSyncSoon?.(900);
    let payToggleBusy = false;
    const onPayToggle = async () => {
      if (payToggleBusy) return;
      payToggleBusy = true;
      try {
        if (editingQuoteId == null) {
          const name = (document.getElementById('clientName')?.value || '').trim();
          if (!name) {
            showToast('Önce müşteri adı girip teklifi kaydedin');
            const depEl = document.getElementById('depositPaidToggle');
            const balEl = document.getElementById('balancePaidToggle');
            if (depEl) depEl.checked = false;
            if (balEl) balEl.checked = false;
            return;
          }
        }
        await saveQuoteToHistory();
        window.ZVEnhance?.renderCollectionsCard?.();
        showToast('✅ Ödeme durumu kaydedildi');
      } finally {
        payToggleBusy = false;
      }
    };
    document.getElementById('depositPaidToggle')?.addEventListener('change', onPayToggle);
    document.getElementById('balancePaidToggle')?.addEventListener('change', onPayToggle);
  } catch (err) {
    console.error('[boot] renderer init failed', err);
  }
});

function rebuildLookupIndexes() {
  quotesByClientName = new Map();
  allQuotes.forEach(q => {
    if (q.archived) return;
    const key = normName(q.clientName);
    if (!key) return;
    if (!quotesByClientName.has(key)) quotesByClientName.set(key, []);
    quotesByClientName.get(key).push(q);
  });

  expensesByQuoteId = new Map();
  allExpenses.forEach(e => {
    const key = String(e.quoteId);
    if (!expensesByQuoteId.has(key)) expensesByQuoteId.set(key, []);
    expensesByQuoteId.get(key).push(e);
  });

  jobsByDate = new Map();
  allJobs.forEach(j => {
    const key = j.date;
    if (!key) return;
    if (!jobsByDate.has(key)) jobsByDate.set(key, []);
    jobsByDate.get(key).push(j);
  });

  visitsByDate = new Map();
  allWorkerVisits.forEach(v => {
    const key = v.date;
    if (!key) return;
    if (!visitsByDate.has(key)) visitsByDate.set(key, []);
    visitsByDate.get(key).push(v);
  });

  customerStatsCache = new Map();
  monthPnLCache = new Map();
}

function invalidateDataCaches() {
  rebuildLookupIndexes();
}

async function ensurePdfLibs() {
  if (window.html2canvas && window.jspdf?.jsPDF) return true;
  if (pdfLibsPromise) return pdfLibsPromise;
  pdfLibsPromise = (async () => {
    const load = (src) => new Promise((res, rej) => {
      const file = src.split('/').pop();
      if ([...document.scripts].some((s) => (s.src || '').includes(file))) return res();
      const el = document.createElement('script');
      el.src = src;
      el.onload = () => res();
      el.onerror = () => rej(new Error('PDF kütüphanesi yüklenemedi: ' + src));
      document.head.appendChild(el);
    });
    const local = [
      'js/vendor/html2canvas.min.js',
      'js/vendor/jspdf.umd.min.js',
    ];
    const cdn = [
      'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js',
      'https://cdn.jsdelivr.net/npm/jspdf@2.5.1/dist/jspdf.umd.min.js',
    ];
    try {
      await Promise.all(local.map(load));
    } catch (_) {
      await Promise.all(cdn.map(load));
    }
    if (!(window.html2canvas && window.jspdf?.jsPDF)) {
      throw new Error('PDF kütüphaneleri hazır değil');
    }
    return true;
  })();
  return pdfLibsPromise;
}

function setWindowMaximizedUi(maximized) {
  document.querySelector('.app-shell')?.classList.toggle('is-maximized', !!maximized);
  const maxBtn = document.getElementById('winMax');
  if (maxBtn) {
    maxBtn.title = maximized ? 'Tam ekrandan çık (Esc)' : 'Tam ekran';
    maxBtn.setAttribute('aria-label', maxBtn.title);
  }
  const exitBtn = document.getElementById('winExitFs');
  if (exitBtn) exitBtn.style.display = maximized ? '' : 'none';
}

function initWindowChrome() {
  // Capacitor / mobil: native pencere kontrolleri yok
  if (document.body.classList.contains('is-mobile-app')) return;
  const closeBtn = document.getElementById('winClose');
  const minBtn = document.getElementById('winMin');
  const maxBtn = document.getElementById('winMax');
  const titlebar = document.getElementById('appTitlebar');

  closeBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    invoke('window-close');
  });
  minBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    invoke('window-minimize');
  });
  maxBtn?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const res = await invoke('window-maximize-toggle');
    if (res?.success) setWindowMaximizedUi(res.maximized);
  });

  titlebar?.addEventListener('dblclick', async (e) => {
    if (e.target.closest('.tl, .titlebar-brand button, a, input, select, textarea')) return;
    const res = await invoke('window-maximize-toggle');
    if (res?.success) setWindowMaximizedUi(res.maximized);
  });

  invoke('window-is-maximized').then((res) => {
    if (res?.success) setWindowMaximizedUi(res.maximized);
  }).catch(() => {});

  if (typeof window.api?.onWindowMaximized === 'function') {
    window.api.onWindowMaximized(setWindowMaximizedUi);
  }

  invoke('get-app-info').then((info) => {
    window.__zvAppVersion = info?.version || '';
    refreshTitlebarSub();
  }).catch(() => {});

  document.getElementById('winExitFs')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    const res = await invoke('window-maximize-toggle');
    if (res?.success) setWindowMaximizedUi(res.maximized);
  });

  document.addEventListener('keydown', async (e) => {
    if (e.key !== 'Escape') return;
    if (!document.querySelector('.app-shell.is-maximized')) return;
    const res = await invoke('window-maximize-toggle');
    if (res?.success) setWindowMaximizedUi(res.maximized);
  });
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunk = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* —— Ortak Zümrüt Vadi CSV / rapor PDF —— */
function getExportCompanyName() {
  return companySettings?.companyName || 'Zümrüt Vadi Temizlik';
}

function getExportFileDate() {
  return new Date().toLocaleDateString('tr-TR').replace(/\./g, '-');
}

function csvCell(value) {
  return `"${String(value ?? '').replace(/"/g, '""')}"`;
}

function buildBrandCsv({ title, meta = [], headers = null, rows = [] }) {
  const lines = [
    '\uFEFF' + getExportCompanyName(),
    title,
    `Oluşturma;${new Date().toLocaleString('tr-TR')}`,
  ];
  meta.forEach(([key, val]) => lines.push(`${key};${val}`));
  lines.push('');
  if (headers?.length) lines.push(headers.map(csvCell).join(';'));
  rows.forEach(row => lines.push(row.map(csvCell).join(';')));
  return lines.join('\n');
}

async function saveBrandCsv(content, filename) {
  const result = await invoke('save-text-file', content, filename, [
    { name: 'CSV', extensions: ['csv'] },
  ]);
  showToast(result.success ? '✅ CSV kaydedildi' : '❌ CSV kaydedilemedi');
  return result;
}

function syncBrandReportChrome() {
  const name = getExportCompanyName();
  const slogan = companySettings?.slogan || companySettings?.bannerSlogan || 'Şeffaf Hizmet Politikası';
  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setText('brCompanyName', name);
  setText('brBannerSlogan', slogan);
  setText('br-bar-address', companySettings?.address || '—');
  setText('br-bar-phone', companySettings?.phone || '—');
  setText('br-bar-email', companySettings?.email || '—');
  setText('br-bar-iban', companySettings?.iban || '—');

  const logoEl = document.getElementById('brLogo');
  const srcLogo = document.getElementById('pdfLogo');
  if (logoEl && srcLogo) logoEl.innerHTML = srcLogo.innerHTML;
}

function fillBrandReport({
  docLabel = 'Kurumsal Rapor',
  ribbon = 'Kurumsal Rapor',
  title,
  subtitle = '',
  kpis = [],
  sections = [],
  footer = '',
}) {
  syncBrandReportChrome();
  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val || ''; };
  setText('brDocLabel', docLabel);
  setText('brTitle', title);
  setText('brSubtitle', subtitle);
  setText('brRibbon', ribbon);
  setText('brFooter', footer || `${getExportCompanyName()} — ${new Date().toLocaleString('tr-TR')}`);

  const kpiBox = document.getElementById('brKpis');
  if (kpiBox) {
    kpiBox.innerHTML = kpis.map(k => `
      <div class="br-kpi${k.tone ? ' ' + k.tone : ''}">
        <span>${escapeHtml(k.label)}</span>
        <b>${escapeHtml(k.value)}</b>
      </div>`).join('');
    kpiBox.style.display = kpis.length ? '' : 'none';
  }

  const secBox = document.getElementById('brSections');
  if (!secBox) return;
  secBox.innerHTML = sections.map(sec => {
    if (sec.type === 'note') {
      return `<div class="br-section"><div class="br-note">${escapeHtml(sec.text)}</div></div>`;
    }
    if (sec.type === 'kv') {
      const rows = (sec.rows || []).map(([k, v]) => `
        <div class="pdf-kv"><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></div>`).join('');
      return `<div class="br-section">
        ${sec.title ? `<div class="br-section-title">${escapeHtml(sec.title)}</div>` : ''}
        <div class="pdf-meta-card">${rows}</div>
      </div>`;
    }
    const head = (sec.headers || []).map(h => `<th>${escapeHtml(h)}</th>`).join('');
    const body = (sec.rows || []).map(r => `
      <tr>${r.map((c, i) => `<td${i === r.length - 1 && sec.alignEnd ? ' style="text-align:right"' : ''}>${escapeHtml(c)}</td>`).join('')}</tr>`).join('');
    return `<div class="br-section">
      ${sec.title ? `<div class="br-section-title">${escapeHtml(sec.title)}</div>` : ''}
      <div class="pdf-table-wrap">
        <table class="pdf-table">
          <thead><tr>${head}</tr></thead>
          <tbody>${body || '<tr><td colspan="8">Kayıt yok</td></tr>'}</tbody>
        </table>
      </div>
    </div>`;
  }).join('');
}

async function exportBrandReportPdf(filenamePrefix) {
  const section = document.getElementById('brandReportSection');
  const prev = section ? section.getAttribute('style') : null;
  if (section) {
    section.style.cssText = 'position:fixed;left:0;top:0;width:794px;z-index:-1;opacity:1;pointer-events:none;';
  }
  try {
    const result = await renderPdfToFile({
      elementId: 'brandReportPreview',
      saveToHistory: false,
      filenamePrefix,
      filenameParts: { clientName: 'Rapor', docNo: getExportFileDate() },
    });
    showToast(result.success ? '✅ PDF kaydedildi' : '❌ PDF kaydedilemedi');
    return result;
  } finally {
    if (section) {
      if (prev == null) section.removeAttribute('style');
      else section.setAttribute('style', prev);
    }
  }
}

function parseMoney(str) {
  const cleaned = String(str ?? '').replace(/₺/g, '').replace(/\s/g, '').replace(/\./g, '').replace(',', '.');
  return parseFloat(cleaned) || 0;
}

function parseTurkishDate(dateStr) {
  if (!dateStr) return null;
  const parts = dateStr.split('.');
  if (parts.length !== 3) return null;
  return new Date(parseInt(parts[2], 10), parseInt(parts[1], 10) - 1, parseInt(parts[0], 10));
}

function getKdvRatePercent() {
  const raw = companySettings?.kdvRate ?? document.getElementById('setKdvRate')?.value ?? 20;
  const rate = parseFloat(raw);
  if (isNaN(rate) || rate < 0) return 20;
  return Math.min(100, rate);
}

function getKdvRate() { return getKdvRatePercent() / 100; }

function getDisplayQuoteNo() {
  if (editingQuoteNo) return editingQuoteNo;
  return `ZV-${new Date().getFullYear()}-${String(quoteCounter).padStart(3, '0')}`;
}

function getDisplayInvoiceNo() {
  return `FV-${new Date().getFullYear()}-${String(invoiceCounter).padStart(3, '0')}`;
}

function updateDate() {
  const today = new Date().toLocaleDateString('tr-TR');
  document.getElementById('pdf-date').textContent = today;
  const invDate = document.getElementById('inv-date');
  if (invDate) invDate.textContent = today;
}

function updateEditingBanner() {
  const banner = document.getElementById('editingBanner');
  if (!banner) return;
  banner.style.display = editingQuoteId ? 'flex' : 'none';
  if (editingQuoteId) banner.querySelector('.editing-no').textContent = editingQuoteNo;
}

function updateKdvButtonLabels() {
  const haricBtn = document.getElementById('kdvHaricBtn');
  if (haricBtn) haricBtn.textContent = `KDV Hariç (+%${getKdvRatePercent()})`;
}

function showTab(name, evt) {
  try {
  if (name === 'invoice') {
    showTab('dashboard', { target: document.querySelector('[data-tab="dashboard"]') });
    return;
  }
  const panel = document.getElementById('tab-' + name);
  if (!panel) return;
  document.querySelectorAll('.tab-panel').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  panel.classList.add('active');
  if (evt?.target?.classList?.contains?.('tab-btn')) evt.target.classList.add('active');

  const pdfSection = document.getElementById('quotePdfSection');
  if (pdfSection) {
    pdfSection.style.display = name === 'create' ? '' : 'none';
  }

  // Sekme geçişinde disk reload yok; veri zaten bellekte. Kaydet sonrası invalidate edilir.
  if (name === 'history') {
    historyFocusIndex = -1;
    renderHistory();
  }
  if (name === 'dashboard') renderDashboard();
  if (name === 'customers') renderCustomerCrm();
  if (name === 'profit') renderProfitTab();
  if (name === 'schedule') renderScheduleTab();
  if (name === 'workers') renderWorkersTab();
  if (name === 'settings') {
    renderTemplateList();
    populateTplServiceSelect();
    updateNumeratorPreview();
    refreshDataHealth();
    previewSettings();
    if (document.getElementById('set-sec-system')?.classList.contains('active')) {
      renderSystemScreen();
    }
  }
  } catch (err) {
    console.error('[showTab]', name, err);
  }
}
window.showTab = showTab;

function debounce(fn, wait = 220) {
  let t;
  let lastArgs;
  const wrapped = (...args) => {
    lastArgs = args;
    clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      fn(...lastArgs);
    }, wait);
  };
  wrapped.flush = () => {
    if (t == null) return;
    clearTimeout(t);
    t = null;
    if (lastArgs) fn(...lastArgs);
  };
  wrapped.cancel = () => {
    clearTimeout(t);
    t = null;
  };
  return wrapped;
}

const onHistoryFilterChangeDebounced = debounce(() => onHistoryFilterChange(), 220);
const onInvoiceFilterChangeDebounced = debounce(() => onInvoiceFilterChange(), 220);
const onCustomerFilterChangeDebounced = debounce(() => onCustomerFilterChange(), 220);
/** Yazarken her tuşta PDF/DOM yenilemeyi ertele — donma hissini keser */
const calcDebounced = debounce(() => calc(), 140);
const updatePdfPreviewDebounced = debounce((fin, ctx) => updatePdfPreviewFromCalc(fin, ctx), 220);
const previewSettingsDebounced = debounce(() => previewSettings(), 160);
const previewManualInvoiceDebounced = debounce(() => previewManualInvoice(), 140);
const onPriceAdviceInputDebounced = debounce(() => {
  renderPriceAdvice();
  renderPnlScenario();
}, 120);
const onPnlScenarioInputDebounced = debounce(() => renderPnlScenario(), 80);

function showSettingsSection(id, btn) {
  document.querySelectorAll('.settings-section').forEach(s => s.classList.remove('active'));
  document.querySelectorAll('.settings-nav-btn').forEach(b => b.classList.remove('active'));
  document.getElementById('set-sec-' + id)?.classList.add('active');
  if (btn) btn.classList.add('active');
  else {
    const nav = document.querySelector(`.settings-nav-btn[data-set="${id}"]`);
    if (nav) nav.classList.add('active');
  }
  if (id === 'firma') previewSettingsBrandCard();
  if (id === 'data') refreshDataHealth();
  if (id === 'templates') { populateTplServiceSelect(); renderTemplateList(); }
  if (id === 'defaults') { updateNumeratorPreview(); refreshDefaultsSummary(); }
  if (id === 'system') renderSystemScreen();
  if (id === 'pdf') renderPdfTextsPreview();
  if (id === 'notifications') window.ZVNotifications?.renderSettingsUI?.();
  if (id === 'security') window.ZVEnhance?.renderBiometricSettings?.();
}

let pdfTextsPreviewMode = 'quote';

function setPdfTextsPreviewMode(mode) {
  pdfTextsPreviewMode = 'quote';
  document.getElementById('pdfPrevQuoteBtn')?.classList.toggle('active', true);
  renderPdfTextsPreview();
}

function onPdfTextsInput() {
  renderPdfTextsPreviewDebounced();
}

function renderPdfTextsPreview() {
  const company = document.getElementById('setCompanyName')?.value?.trim()
    || companySettings?.companyName
    || 'ZÜMRÜT VADİ TEMİZLİK';
  const slogan = document.getElementById('setSlogan')?.value?.trim()
    || companySettings?.slogan
    || 'Şeffaf Hizmet Politikası';
  const ribbon = (document.getElementById('setPdfRibbon')?.value || '').trim() || 'Premium Hizmet';
  const validity = document.getElementById('validity')?.value || '7';
  const quoteFooterRaw = (document.getElementById('setQuoteFooter')?.value || '').trim();

  const defaultQuote = `Bu teklif düzenleme tarihinden itibaren ${validity} gün geçerlidir. ${company} olarak, sunduğumuz her hizmette radikal fiyat şeffaflığı ve üst düzey operasyonel kalite taahhüdümüzü koruyoruz.`;

  const quoteFooter = quoteFooterRaw
    ? quoteFooterRaw.replace(/\{validity\}/gi, validity).replace(/\{company\}/gi, company)
    : defaultQuote;

  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  setText('pdfPrevCompany', company);
  setText('pdfPrevSlogan', slogan);
  setText('pdfPrevRibbon', ribbon);
  setText('pdfPrevDocLabel', 'Teklif önizleme');
  setText('pdfPrevDocNo', 'ZV-2026-001');
  setText('pdfPrevFooter', quoteFooter);

  const ribbonEl = document.getElementById('pdfPrevRibbon');
  if (ribbonEl) ribbonEl.style.display = ribbon ? '' : 'none';
}

const renderPdfTextsPreviewDebounced = debounce(() => renderPdfTextsPreview(), 120);

function openSettingsDataSection() {
  showSettingsSection('data');
}

async function renderSystemScreen() {
  const versionEl = document.getElementById('sysVersion');
  const badgeEl = document.getElementById('sysHealthBadge');
  const chipEl = document.getElementById('sysChangelogChip');
  const titleEl = document.getElementById('sysChangelogTitle');
  const envBox = document.getElementById('sysEnvLines');
  if (!versionEl && !envBox) return;

  const info = await invoke('get-app-info').catch(() => null);
  const version = info?.version || '4.15.0';
  if (versionEl) versionEl.textContent = `v${version}`;
  if (chipEl) chipEl.textContent = `v${String(version).split('.').slice(0, 2).join('.')}`;
  if (titleEl) titleEl.textContent = `v${version} — Bu sürümde`;

  if (badgeEl) {
    badgeEl.textContent = info?.success === false ? 'Bilgi alınamadı' : 'Sistem hazır';
    badgeEl.className = info?.success === false ? 'sys-hero-badge warn' : 'sys-hero-badge ok';
  }

  const platformRaw = info?.platform || '—';
  const platformLabel = ({
    win32: 'Windows',
    darwin: 'macOS',
    linux: 'Linux',
    ios: 'iOS',
    web: 'Web (mobil önizleme)',
  })[platformRaw] || platformRaw;

  const runtimeLabel = platformRaw === 'ios' || info?.electron === 'capacitor'
    ? 'Capacitor'
    : (info?.electron && info.electron !== 'capacitor' ? 'Electron' : 'Web');

  if (envBox) {
    envBox.innerHTML = [
      ['Uygulama', info?.name || 'Zümrüt Vadi Teklif Sihirbazı'],
      ['Platform', `${platformLabel}${info?.arch && info.arch !== 'n/a' ? ` · ${info.arch}` : ''}`],
      ['Çalışma zamanı', runtimeLabel],
      ['Motor', info?.chrome || '—'],
      ['Dil', info?.locale || 'tr'],
    ].map(([k, v]) => `<div class="line"><span>${escapeHtml(k)}</span><span>${escapeHtml(v)}</span></div>`).join('');
  }
}

function setDiscountType(type) {
  discountType = type;
  document.getElementById('discPercentBtn').classList.toggle('active', type === 'percent');
  document.getElementById('discFixedBtn').classList.toggle('active', type === 'fixed');
  calc();
}

function setKdvMode(mode) {
  kdvMode = mode;
  document.getElementById('kdvHaricBtn').classList.toggle('active', mode === 'haric');
  document.getElementById('kdvDahilBtn').classList.toggle('active', mode === 'dahil');
  calc();
}

let editingTemplateId = null;

function normalizeTemplate(t) {
  if (!t) return t;
  if (Array.isArray(t.lineItems) && t.lineItems.length) return t;
  const labor = parseFloat(t.labor) || 0;
  const material = parseFloat(t.material) || 0;
  const operation = parseFloat(t.operation) || 0;
  const target = labor + material + operation;
  const staff = parseInt(t.staff, 10) || 2;
  const items = CATALOG.buildLineItems(t.service, {
    target: target || undefined,
    staff,
    periodic: false,
  });
  return {
    ...t,
    lineItems: items,
    target: target || items.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0),
    migrated: true,
  };
}

function templateTotal(t) {
  const n = normalizeTemplate(t);
  if (Array.isArray(n.lineItems) && n.lineItems.length) {
    return n.lineItems.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
  }
  return (parseFloat(t.labor) || 0) + (parseFloat(t.material) || 0) + (parseFloat(t.operation) || 0);
}

async function loadTemplates() {
  priceTemplates = ((await invoke('load-templates')) || []).map(normalizeTemplate);
  renderTemplateSelect();
  renderTemplateList();
  populateTplServiceSelect();
}

function populateTplServiceSelect() {
  const sel = document.getElementById('tplService');
  if (!sel) return;
  const current = sel.value;
  const services = Object.keys(CATALOG.presets || {});
  sel.innerHTML = '<option value="">— Hizmet seçin —</option>';
  services.forEach(s => {
    const opt = document.createElement('option');
    opt.value = s;
    opt.textContent = s;
    sel.appendChild(opt);
  });
  if (services.includes(current)) sel.value = current;
}

function onTplServiceChange() {
  const service = document.getElementById('tplService')?.value;
  const preview = document.getElementById('tplItemsPreview');
  if (!preview) return;
  if (!service) {
    preview.className = 'tpl-items-preview muted-cell';
    preview.textContent = 'Hizmet seçince kalemler burada listelenir.';
    refreshTplFormPreviewMeta([], service);
    return;
  }
  const staff = parseInt(document.getElementById('tplStaff')?.value, 10) || 2;
  let target = parseFloat(document.getElementById('tplTarget')?.value) || 0;
  const preset = CATALOG.getPreset(service);
  if (preset?.staff && !editingTemplateId) document.getElementById('tplStaff').value = preset.staff;
  if (preset?.target && !(target > 0) && !editingTemplateId) {
    document.getElementById('tplTarget').value = preset.target;
    target = preset.target;
  }
  const items = CATALOG.buildLineItems(service, {
    target: target || undefined,
    staff: parseInt(document.getElementById('tplStaff').value, 10) || staff,
    periodic: false,
  });
  preview.className = 'tpl-items-preview' + (items.length ? '' : ' muted-cell');
  preview.innerHTML = items.length
    ? `<ul>${items.map(i => `<li><span>${escapeHtml(i.label)}</span><b>₺${Number(i.amount || 0).toLocaleString('tr-TR')}</b></li>`).join('')}</ul>`
    : 'Kalem yok';
  refreshTplFormPreviewMeta(items, service);
}

function refreshTplFormPreviewMeta(items, service) {
  const name = document.getElementById('tplName')?.value?.trim();
  const svc = service ?? document.getElementById('tplService')?.value;
  const titleEl = document.getElementById('tplPreviewTitle');
  const totalEl = document.getElementById('tplPreviewTotal');
  let list = Array.isArray(items) ? items : null;
  if (!list) {
    if (svc) {
      const staff = parseInt(document.getElementById('tplStaff')?.value, 10) || 2;
      const target = parseFloat(document.getElementById('tplTarget')?.value) || 0;
      list = CATALOG.buildLineItems(svc, { target: target || undefined, staff, periodic: false });
    } else {
      list = [];
    }
  }
  const total = list.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
  if (titleEl) titleEl.textContent = name || svc || 'Hizmet seçin';
  if (totalEl) totalEl.textContent = formatMoneyShort(total);
}

function updateTemplateHeroStats() {
  const countEl = document.getElementById('tplCountLabel');
  const avgEl = document.getElementById('tplAvgLabel');
  const metaEl = document.getElementById('tplListMeta');
  const badgeEl = document.getElementById('tplHeroBadge');
  const n = priceTemplates.length;
  const totals = priceTemplates.map(templateTotal);
  const avg = n ? totals.reduce((s, v) => s + v, 0) / n : 0;
  if (countEl) countEl.textContent = String(n);
  if (avgEl) avgEl.textContent = formatMoneyShort(avg);
  if (metaEl) metaEl.textContent = `${n} adet`;
  if (badgeEl) {
    badgeEl.textContent = n ? `${n} şablon hazır` : 'Henüz şablon yok';
    badgeEl.className = n ? 'sys-hero-badge ok' : 'sys-hero-badge warn';
  }
}

function startNewTemplateForm() {
  clearTemplateForm();
  document.getElementById('tplName')?.focus();
}

function renderTemplateSelect() {
  const sel = document.getElementById('template');
  if (!sel) return;
  sel.innerHTML = '<option value="">— Şablon seçin (opsiyonel) —</option>';
  priceTemplates.forEach(t => {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = `${t.name} · ${formatMoneyShort(templateTotal(t))}`;
    sel.appendChild(opt);
  });
}

function renderTemplateList() {
  const list = document.getElementById('templateList');
  if (!list) return;
  updateTemplateHeroStats();
  list.innerHTML = '';
  if (!priceTemplates.length) {
    list.innerHTML = '<div class="tpl-empty">Henüz şablon yok. Sağdan yeni şablon oluştur.</div>';
    return;
  }
  priceTemplates.forEach(t => {
    const item = document.createElement('div');
    const selected = String(editingTemplateId) === String(t.id);
    item.className = 'template-item' + (selected ? ' selected' : '');
    const total = templateTotal(t);
    const itemsCount = (normalizeTemplate(t).lineItems || []).length;
    item.innerHTML = `
      <div class="tpl-item-main">
        <b>${escapeHtml(t.name)}</b>
        <span>${escapeHtml(t.service || '—')}</span>
        <div class="tpl-item-chips">
          <span class="tpl-chip">${itemsCount} kalem</span>
          <span class="tpl-chip accent">${formatMoneyShort(total)}</span>
          ${t.staff ? `<span class="tpl-chip">${escapeHtml(String(t.staff))} kişi</span>` : ''}
        </div>
      </div>`;
    const actions = document.createElement('div');
    actions.className = 'tpl-item-actions';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = selected ? 'Açık' : 'Düzenle';
    editBtn.addEventListener('click', () => editTemplate(t.id));
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.textContent = 'Kopya';
    copyBtn.addEventListener('click', () => duplicateTemplate(t.id));
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'del';
    delBtn.textContent = 'Sil';
    delBtn.addEventListener('click', () => deleteTemplate(t.id));
    actions.appendChild(editBtn);
    actions.appendChild(copyBtn);
    actions.appendChild(delBtn);
    item.appendChild(actions);
    list.appendChild(item);
  });
}

function applyTemplate() {
  const key = document.getElementById('template').value;
  if (!key) return;
  const raw = priceTemplates.find(x => x.id === key);
  if (!raw) return;
  const t = normalizeTemplate(raw);
  const sel = document.getElementById('serviceType');
  for (const opt of sel.options) {
    if (opt.text === t.service || opt.value === t.service) { sel.value = opt.value || t.service; break; }
  }
  document.getElementById('staffCount').value = t.staff || 2;
  suppressServiceAutofill = true;
  if (Array.isArray(t.lineItems) && t.lineItems.length) {
    lineItems = t.lineItems.map(i => ({
      id: i.id || newLineItemId(),
      label: i.label || 'Kalem',
      amount: Math.max(0, parseFloat(i.amount) || 0),
      group: i.group || 'operation',
    }));
  } else {
    const target = templateTotal(t);
    lineItems = CATALOG.buildLineItems(t.service, {
      target: target || undefined,
      staff: parseInt(t.staff, 10) || 2,
      periodic: engagementType === 'periodic',
    });
  }
  renderLineItems();
  suppressServiceAutofill = false;
  calc();
  showToast('📋 Şablon uygulandı · kalemler dolduruldu');
}

function setEngagementType(type) {
  engagementType = type;
  document.getElementById('engOnceBtn').classList.toggle('active', type === 'once');
  document.getElementById('engPeriodicBtn').classList.toggle('active', type === 'periodic');
  document.getElementById('periodicFields').style.display = type === 'periodic' ? '' : 'none';
  calc();
}

function onServiceTypeChange() {
  if (suppressServiceAutofill) { calc(); return; }
  const preset = CATALOG.getPreset(document.getElementById('serviceType').value);
  if (preset) {
    if (preset.staff) document.getElementById('staffCount').value = preset.staff;
    if (preset.duration) document.getElementById('duration').value = preset.duration;
  }
  reloadServiceLineItems(false);
  calc();
}

function onStaffChange() {
  calc();
}

function newLineItemId() {
  return 'li-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
}

function collectLineItemsFromDom() {
  const rows = document.querySelectorAll('#lineItemsList .line-item-row');
  const items = [];
  rows.forEach(row => {
    const id = row.dataset.id;
    const label = row.querySelector('.li-label')?.value?.trim() || '';
    const amount = Math.max(0, parseFloat(row.querySelector('.li-amount')?.value) || 0);
    const group = row.querySelector('.li-group')?.value || 'operation';
    items.push({ id, label, amount, group });
  });
  lineItems = items;
  return items;
}

function getActiveLineItems(data) {
  if (Array.isArray(data?.lineItems) && data.lineItems.length) {
    return data.lineItems.map(i => ({
      id: i.id || newLineItemId(),
      label: i.label || 'Kalem',
      amount: Math.max(0, parseFloat(i.amount) || 0),
      group: i.group || 'operation',
    }));
  }
  const labor = Math.max(0, parseFloat(data?.labor) || 0);
  const material = Math.max(0, parseFloat(data?.material) || 0);
  const operation = Math.max(0, parseFloat(data?.operation) || 0);
  if (labor || material || operation) return CATALOG.fromLegacy(labor, material, operation);
  return lineItems.length ? lineItems : [];
}

function legacyTotalsFromItems(items) {
  let labor = 0, material = 0, operation = 0;
  items.forEach(i => {
    const amt = Math.max(0, parseFloat(i.amount) || 0);
    if (i.group === 'labor') labor += amt;
    else if (i.group === 'material') material += amt;
    else if (i.group === 'special') material += amt;
    else operation += amt;
  });
  return { labor, material, operation };
}

function renderLineItems() {
  const list = document.getElementById('lineItemsList');
  if (!list) return;
  list.innerHTML = '';

  if (!lineItems.length) {
    list.innerHTML = '<p class="hint-text">Henüz kalem yok. Hizmet seçin veya kalem ekleyin.</p>';
    return;
  }

  lineItems.forEach((item, index) => {
    const row = document.createElement('div');
    row.className = 'line-item-row';
    row.dataset.id = item.id;

    const labelInput = document.createElement('input');
    labelInput.type = 'text';
    labelInput.className = 'li-label';
    labelInput.value = item.label;
    labelInput.placeholder = 'Kalem açıklaması';
    labelInput.addEventListener('input', () => { collectLineItemsFromDom(); calcDebounced(); });

    const groupSel = document.createElement('select');
    groupSel.className = 'li-group';
    Object.entries(CATALOG.GROUP_LABELS).forEach(([val, text]) => {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = text;
      if (item.group === val) opt.selected = true;
      groupSel.appendChild(opt);
    });
    groupSel.addEventListener('change', () => { collectLineItemsFromDom(); calc(); });

    const amountInput = document.createElement('input');
    amountInput.type = 'number';
    amountInput.className = 'li-amount';
    amountInput.min = '0';
    amountInput.value = item.amount;
    amountInput.addEventListener('input', () => { collectLineItemsFromDom(); calcDebounced(); });

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'li-del';
    delBtn.textContent = '×';
    delBtn.title = 'Kalemi sil';
    delBtn.addEventListener('click', () => {
      lineItems = lineItems.filter((_, i) => i !== index);
      renderLineItems();
      calc();
    });

    row.appendChild(labelInput);
    row.appendChild(groupSel);
    row.appendChild(amountInput);
    row.appendChild(delBtn);
    list.appendChild(row);
  });
}

function addLineItem() {
  collectLineItemsFromDom();
  lineItems.push({
    id: newLineItemId(),
    label: '',
    amount: 0,
    group: 'operation',
  });
  renderLineItems();
  calc();
}

function reloadServiceLineItems(askConfirm) {
  collectLineItemsFromDom();
  if (askConfirm && lineItems.length && !confirm('Mevcut kalemler silinip seçili hizmete göre yeniden doldurulacak. Devam?')) {
    return;
  }
  const service = document.getElementById('serviceType').value;
  const staff = parseInt(document.getElementById('staffCount').value, 10) || 2;
  lineItems = CATALOG.buildLineItems(service, {
    staff,
    periodic: engagementType === 'periodic',
  });
  renderLineItems();
  if (askConfirm) showToast('🔄 Hizmet kalemleri yüklendi');
  calc();
}

function redistributeLineItems() {
  collectLineItemsFromDom();
  const target = parseFloat(document.getElementById('redistributeTarget').value);
  if (!target || target <= 0) { showToast('❌ Geçerli bir hedef tutar girin'); return; }
  if (!lineItems.length) { showToast('❌ Önce kalem ekleyin veya hizmet yükleyin'); return; }
  lineItems = CATALOG.redistributeToTarget(lineItems, target);
  renderLineItems();
  calc();
  showToast('✅ Toplam kalemlere dağıtıldı');
}

function renderPdfLineRows(tbodyId, items) {
  const tbody = document.getElementById(tbodyId);
  if (!tbody) return;
  tbody.innerHTML = '';

  const groups = {};
  items.forEach(item => {
    const g = item.group || 'operation';
    if (!groups[g]) groups[g] = [];
    groups[g].push(item);
  });

  const order = ['labor', 'material', 'special', 'operation'];
  order.forEach(g => {
    const list = groups[g];
    if (!list || !list.length) return;
    const header = document.createElement('tr');
    header.className = 'pdf-group-row';
    header.innerHTML = `<td colspan="2">${escapeHtml(CATALOG.GROUP_LABELS[g] || g)}</td>`;
    tbody.appendChild(header);
    list.forEach(item => {
      if (!item.label && !item.amount) return;
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${escapeHtml(item.label || 'Kalem')}</td><td>${fmt(item.amount)}</td>`;
      tbody.appendChild(tr);
    });
  });
}

function clearTemplateForm() {
  editingTemplateId = null;
  const nameEl = document.getElementById('tplName');
  const serviceEl = document.getElementById('tplService');
  const staffEl = document.getElementById('tplStaff');
  const targetEl = document.getElementById('tplTarget');
  const preview = document.getElementById('tplItemsPreview');
  const title = document.getElementById('tplFormTitle');
  const hint = document.getElementById('tplFormHint');
  const saveBtn = document.getElementById('tplSaveBtn');
  const cancelBtn = document.getElementById('tplCancelEdit');
  if (nameEl) nameEl.value = '';
  if (serviceEl) serviceEl.value = '';
  if (staffEl) staffEl.value = '2';
  if (targetEl) targetEl.value = '0';
  if (preview) {
    preview.className = 'tpl-items-preview muted-cell';
    preview.textContent = 'Hizmet seçince kalemler burada listelenir.';
  }
  if (title) title.textContent = 'Yeni Şablon';
  if (hint) hint.textContent = 'Hizmet seçince kalemler katalogdan otomatik dolar.';
  if (saveBtn) saveBtn.textContent = 'Şablon Kaydet';
  if (cancelBtn) cancelBtn.style.display = 'none';
  refreshTplFormPreviewMeta([], '');
  renderTemplateList();
}

function cancelTemplateEdit() { clearTemplateForm(); }

function editTemplate(id) {
  const t = normalizeTemplate(priceTemplates.find(x => x.id === id));
  if (!t) return;
  editingTemplateId = id;
  populateTplServiceSelect();
  document.getElementById('tplName').value = t.name || '';
  document.getElementById('tplService').value = t.service || '';
  document.getElementById('tplStaff').value = t.staff || 2;
  document.getElementById('tplTarget').value = Math.round(templateTotal(t));
  document.getElementById('tplFormTitle').textContent = `Düzenle · ${t.name}`;
  const hint = document.getElementById('tplFormHint');
  if (hint) hint.textContent = 'Değişiklikleri kaydetmeden önce kalem önizlemesini kontrol et.';
  document.getElementById('tplSaveBtn').textContent = 'Güncelle';
  document.getElementById('tplCancelEdit').style.display = '';
  onTplServiceChange();
  renderTemplateList();
  showSettingsSection('templates', document.querySelector('[data-set="templates"]'));
}

async function duplicateTemplate(id) {
  const t = normalizeTemplate(priceTemplates.find(x => x.id === id));
  if (!t) return;
  const copy = {
    ...JSON.parse(JSON.stringify(t)),
    id: 'tpl-' + Date.now(),
    name: t.name + ' (Kopya)',
  };
  priceTemplates.unshift(copy);
  await invoke('save-templates', priceTemplates);
  renderTemplateSelect();
  renderTemplateList();
  showToast('📋 Şablon kopyalandı');
}

async function saveTemplateForm() {
  const name = document.getElementById('tplName').value.trim();
  const service = document.getElementById('tplService').value.trim();
  if (!name || !service) { showToast('❌ Şablon adı ve hizmet türü gerekli'); return; }
  const staff = parseInt(document.getElementById('tplStaff').value, 10) || 2;
  const target = parseFloat(document.getElementById('tplTarget').value) || 0;
  const lineItemsTpl = CATALOG.buildLineItems(service, {
    target: target || undefined,
    staff,
    periodic: false,
  });
  const legacy = legacyTotalsFromItems(lineItemsTpl);
  const tpl = {
    id: editingTemplateId || ('tpl-' + Date.now()),
    name,
    service,
    staff,
    target: target || templateTotal({ lineItems: lineItemsTpl }),
    lineItems: lineItemsTpl,
    labor: legacy.labor,
    material: legacy.material,
    operation: legacy.operation,
  };
  if (editingTemplateId) {
    const idx = priceTemplates.findIndex(t => t.id === editingTemplateId);
    if (idx >= 0) priceTemplates[idx] = tpl;
    else priceTemplates.unshift(tpl);
  } else priceTemplates.unshift(tpl);
  await invoke('save-templates', priceTemplates);
  clearTemplateForm();
  renderTemplateSelect();
  renderTemplateList();
  showToast(editingTemplateId ? '✅ Şablon güncellendi' : '✅ Şablon eklendi');
}

async function addTemplate() { return saveTemplateForm(); }

async function migrateLegacyTemplates() {
  let n = 0;
  priceTemplates = priceTemplates.map(t => {
    if (Array.isArray(t.lineItems) && t.lineItems.length) return t;
    n++;
    return normalizeTemplate(t);
  });
  await invoke('save-templates', priceTemplates);
  renderTemplateSelect();
  renderTemplateList();
  showToast(n ? `✅ ${n} şablon lineItems’a dönüştürüldü` : 'ℹ️ Dönüştürülecek eski şablon yok');
}

async function deleteTemplate(id) {
  if (!confirm('Bu şablonu silmek istiyor musunuz?')) return;
  priceTemplates = priceTemplates.filter(t => t.id !== id);
  await invoke('save-templates', priceTemplates);
  if (editingTemplateId === id) clearTemplateForm();
  renderTemplateSelect();
  renderTemplateList();
  showToast('🗑 Şablon silindi');
}

let editingCustomerId = null;
let customerView = localStorage.getItem('zv_cust_view') || 'table';
let customerPage = 1;
let customerPageSize = 25;
let customerSelectedIds = new Set();
let customerAlphaLetter = '';

const CUST_SEGMENT_LABEL = { vip: 'VIP', periodic: 'Periyodik', once: 'Tek Seferlik', new: 'Yeni' };

function customerTags(c) {
  if (Array.isArray(c.tags)) return c.tags.filter(Boolean);
  if (typeof c.tags === 'string' && c.tags.trim()) return c.tags.split(',').map(t => t.trim()).filter(Boolean);
  return [];
}

function normName(s) {
  return String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function customerMatchesName(c, name) {
  return normName(c.name) === normName(name);
}

function getCustomerQuotes(c) {
  const n = normName(c.name);
  if (!n) return [];
  if (quotesByClientName) return quotesByClientName.get(n) || [];
  return allQuotes.filter(q => !q.archived && normName(q.clientName) === n);
}

function getCustomerInvoices() {
  return [];
}

function getCustomerStats(c) {
  const cacheKey = String(c?.id || c?.name || '');
  if (cacheKey && customerStatsCache?.has(cacheKey)) return customerStatsCache.get(cacheKey);
  const quotes = getCustomerQuotes(c);
  const approved = quotes.filter(q => q.status === 'Onaylandı').length;
  const revenue = quotes.filter(q => REVENUE_STATUSES.includes(q.status || '')).reduce((s, q) => s + parseMoney(q.total), 0);
  const periodic = quotes.some(q => (q.engagementType || 'once') === 'periodic');
  const dates = [
    ...quotes.map(q => parseTurkishDate(q.date)),
    parseTurkishDate(c.lastContact),
    parseTurkishDate(c.updatedAt),
    parseTurkishDate(c.createdAt),
  ].filter(Boolean);
  const lastActivity = dates.length ? new Date(Math.max(...dates.map(d => d.getTime()))) : null;
  const stats = {
    quoteCount: quotes.length,
    approved,
    approvalRate: quotes.length ? (approved / quotes.length) * 100 : 0,
    revenue,
    balance: 0,
    invoiceCount: 0,
    periodic,
    lastActivity,
    quotes,
    invoices: [],
  };
  if (cacheKey && customerStatsCache) customerStatsCache.set(cacheKey, stats);
  return stats;
}

function inferCustomerSegment(c, stats) {
  if (c.segment) return c.segment;
  if (c.favorite) return 'vip';
  if (stats.periodic) return 'periodic';
  if (stats.quoteCount <= 1) return 'new';
  return 'once';
}

function isCustomerInactive(c, days = 90) {
  const stats = getCustomerStats(c);
  if (!stats.lastActivity) return true;
  const limit = startOfDay(new Date());
  limit.setDate(limit.getDate() - days);
  return stats.lastActivity < limit;
}

async function loadCustomers(opts = {}) {
  allCustomers = await invoke('load-customers') || [];
  customerStatsCache = new Map();
  if (!opts.skipPicker) renderCustomerPicker();
  if (!opts.skipCrm && document.getElementById('tab-customers')?.classList.contains('active')) renderCustomerCrm();
}

function renderCustomerPicker() {
  const sel = document.getElementById('customerPicker');
  if (!sel) return;
  const current = sel.value;
  const list = [...allCustomers].filter(c => !c.archived).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'tr'));
  sel.innerHTML = '<option value="">— Müşteri seçin (opsiyonel) —</option>';
  const frag = document.createDocumentFragment();
  list.forEach(c => {
    const opt = document.createElement('option');
    opt.value = c.id;
    const bits = [c.name];
    if (c.phone && c.phone !== '—') bits.push(c.phone);
    if (c.favorite) bits.push('★');
    const tags = customerTags(c);
    if (tags[0]) bits.push('#' + tags[0]);
    opt.textContent = bits.join(' · ');
    frag.appendChild(opt);
  });
  sel.appendChild(frag);
  if (current) sel.value = current;
}

function applyCustomer() {
  const id = document.getElementById('customerPicker').value;
  if (!id) return;
  const c = allCustomers.find(x => String(x.id) === String(id));
  if (!c) return;
  document.getElementById('clientName').value = c.name || '';
  document.getElementById('clientPhone').value = (c.phone === '—' ? '' : c.phone) || '';
  document.getElementById('clientAddress').value = (c.address === '—' ? '' : c.address) || '';
  calc();
}

function buildCustomerFromForm(existing) {
  const name = document.getElementById('newCustName').value.trim();
  const tags = (document.getElementById('newCustTags')?.value || '').split(',').map(t => t.trim()).filter(Boolean);
  const lastContactInput = document.getElementById('newCustLastContact')?.value;
  return {
    id: existing?.id || editingCustomerId || Date.now(),
    name,
    contactPerson: document.getElementById('newCustContact')?.value.trim() || '',
    phone: document.getElementById('newCustPhone').value.trim() || '—',
    phone2: document.getElementById('newCustPhone2')?.value.trim() || '',
    email: document.getElementById('newCustEmail')?.value.trim() || '',
    address: document.getElementById('newCustAddress').value.trim() || '—',
    taxOffice: document.getElementById('newCustTaxOffice')?.value.trim() || '',
    taxNo: document.getElementById('newCustTaxNo')?.value.trim() || '',
    segment: document.getElementById('newCustSegment')?.value || '',
    tags,
    notes: document.getElementById('newCustNotes').value.trim(),
    lastContact: lastContactInput
      ? new Date(lastContactInput).toLocaleDateString('tr-TR')
      : (existing?.lastContact || ''),
    lastCallAt: existing?.lastCallAt || null,
    favorite: !!existing?.favorite,
    archived: !!existing?.archived,
    createdAt: existing?.createdAt || new Date().toLocaleDateString('tr-TR'),
    updatedAt: new Date().toLocaleDateString('tr-TR'),
  };
}

function fillCustomerForm(c) {
  document.getElementById('newCustName').value = c?.name || '';
  document.getElementById('newCustContact').value = c?.contactPerson || '';
  document.getElementById('newCustPhone').value = (c?.phone === '—' ? '' : c?.phone) || '';
  document.getElementById('newCustPhone2').value = c?.phone2 || '';
  document.getElementById('newCustEmail').value = c?.email || '';
  document.getElementById('newCustAddress').value = (c?.address === '—' ? '' : c?.address) || '';
  document.getElementById('newCustTaxOffice').value = c?.taxOffice || '';
  document.getElementById('newCustTaxNo').value = c?.taxNo || '';
  document.getElementById('newCustSegment').value = c?.segment || '';
  document.getElementById('newCustTags').value = customerTags(c || {}).join(', ');
  document.getElementById('newCustNotes').value = c?.notes || '';
  const lc = parseTurkishDate(c?.lastContact);
  document.getElementById('newCustLastContact').value = lc
    ? `${lc.getFullYear()}-${String(lc.getMonth() + 1).padStart(2, '0')}-${String(lc.getDate()).padStart(2, '0')}`
    : '';
}

function clearCustomerFormFields() {
  fillCustomerForm(null);
}

function startNewCustomer() {
  editingCustomerId = null;
  clearCustomerFormFields();
  document.getElementById('customerFormTitle').textContent = 'Yeni Müşteri';
  document.getElementById('custSaveBtn').textContent = 'Müşteri Kaydet';
  document.getElementById('custCancelEdit').style.display = 'none';
  document.getElementById('customerFormSection')?.scrollIntoView({ behavior: 'smooth' });
  document.getElementById('newCustName')?.focus();
}

function cancelCustomerEdit() {
  editingCustomerId = null;
  clearCustomerFormFields();
  document.getElementById('customerFormTitle').textContent = 'Yeni Müşteri';
  document.getElementById('custSaveBtn').textContent = 'Müşteri Kaydet';
  document.getElementById('custCancelEdit').style.display = 'none';
}

async function saveCustomerForm() {
  const name = document.getElementById('newCustName').value.trim();
  if (!name) { showToast('❌ Müşteri adı gerekli'); return; }
  const existing = editingCustomerId
    ? allCustomers.find(c => String(c.id) === String(editingCustomerId))
    : allCustomers.find(c => customerMatchesName(c, name));
  const customer = buildCustomerFromForm(existing);
  if (editingCustomerId) customer.id = editingCustomerId;
  await invoke('save-customer', customer);
  editingCustomerId = null;
  cancelCustomerEdit();
  await loadCustomers();
  renderCustomerCrm();
  showToast(existing && String(existing.id) === String(customer.id) ? '✅ Müşteri güncellendi' : '✅ Müşteri eklendi');
}

async function addCustomer() { return saveCustomerForm(); }

async function saveCurrentCustomer() {
  const name = document.getElementById('clientName').value.trim();
  if (!name) { showToast('❌ Müşteri adı gerekli'); return; }
  const phone = document.getElementById('clientPhone').value.trim();
  const existing = allCustomers.find(c =>
    customerMatchesName(c, name) && (phone ? (c.phone === phone || c.phone2 === phone) : true)
  );
  const customer = {
    id: existing?.id || Date.now(),
    name,
    contactPerson: existing?.contactPerson || '',
    phone: phone || existing?.phone || '—',
    phone2: existing?.phone2 || '',
    email: existing?.email || '',
    address: document.getElementById('clientAddress').value.trim() || existing?.address || '—',
    taxOffice: existing?.taxOffice || '',
    taxNo: existing?.taxNo || '',
    segment: existing?.segment || '',
    tags: customerTags(existing || {}),
    notes: existing?.notes || '',
    lastContact: new Date().toLocaleDateString('tr-TR'),
    favorite: !!existing?.favorite,
    archived: !!existing?.archived,
    createdAt: existing?.createdAt || new Date().toLocaleDateString('tr-TR'),
    updatedAt: new Date().toLocaleDateString('tr-TR'),
  };
  await invoke('save-customer', customer);
  await loadCustomers();
  document.getElementById('customerPicker').value = customer.id;
  showToast(existing ? '✅ Müşteri güncellendi' : '✅ Müşteri rehbere eklendi');
}

function renderCustomers() { renderCustomerCrm(); }

function updateCustomerTagFilter() {
  const sel = document.getElementById('custTagFilter');
  if (!sel) return;
  const current = sel.value;
  const tags = [...new Set(allCustomers.flatMap(customerTags))].sort((a, b) => a.localeCompare(b, 'tr'));
  sel.innerHTML = '<option value="">Tüm Etiketler</option>';
  tags.forEach(t => {
    const opt = document.createElement('option');
    opt.value = t;
    opt.textContent = t;
    sel.appendChild(opt);
  });
  if (tags.includes(current)) sel.value = current;
}

function getFilteredCustomers() {
  const search = (document.getElementById('customerSearch')?.value || '').trim().toLowerCase();
  const segment = document.getElementById('custSegmentFilter')?.value || '';
  const extra = document.getElementById('custExtraFilter')?.value || '';
  const tag = document.getElementById('custTagFilter')?.value || '';
  const showArchived = extra === 'archived';

  let list = allCustomers.filter(c => {
    if (showArchived ? !c.archived : c.archived) return false;
    const stats = getCustomerStats(c);
    const tags = customerTags(c);
    const seg = inferCustomerSegment(c, stats);
    const hay = [c.name, c.phone, c.phone2, c.email, c.address, c.notes, c.contactPerson, tags.join(' '), c.taxNo].join(' ').toLowerCase();
    if (search && !hay.includes(search)) return false;
    if (segment && seg !== segment) return false;
    if (tag && !tags.includes(tag)) return false;
    if (extra === 'fav' && !c.favorite) return false;
    if (extra === 'inactive' && !isCustomerInactive(c)) return false;
    if (extra === 'tag' && !tags.length) return false;
    if (customerAlphaLetter) {
      const first = String(c.name || '').trim().charAt(0).toLocaleUpperCase('tr-TR');
      if (first !== customerAlphaLetter) return false;
    }
    return true;
  });

  return sortCustomerList(list);
}

function sortCustomerList(list) {
  const sortVal = document.getElementById('custSort')?.value || 'name-asc';
  const [key, dir] = sortVal.split('-');
  const mul = dir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    const sa = getCustomerStats(a);
    const sb = getCustomerStats(b);
    let cmp = 0;
    if (key === 'name') cmp = String(a.name || '').localeCompare(String(b.name || ''), 'tr');
    else if (key === 'activity') cmp = (sa.lastActivity?.getTime() || 0) - (sb.lastActivity?.getTime() || 0);
    else if (key === 'revenue') cmp = sa.revenue - sb.revenue;
    else if (key === 'quotes') cmp = sa.quoteCount - sb.quoteCount;
    if (a.favorite && !b.favorite) return -1;
    if (!a.favorite && b.favorite) return 1;
    return cmp * mul;
  });
}

function sortCustomersBy(key) {
  const sel = document.getElementById('custSort');
  if (!sel) return;
  const map = {
    name: ['name-asc', 'name-desc'],
    quotes: ['quotes-asc', 'quotes-desc'],
    revenue: ['revenue-asc', 'revenue-desc'],
    activity: ['activity-asc', 'activity-desc'],
  };
  const opts = map[key];
  if (!opts) return;
  opts.forEach(val => {
    if (![...sel.options].some(o => o.value === val)) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.hidden = true;
      sel.appendChild(opt);
    }
  });
  sel.value = sel.value === opts[1] ? opts[0] : opts[1];
  customerPage = 1;
  renderCustomerCrm();
}

function onCustomerFilterChange() { customerPage = 1; renderCustomerCrm(); }

function onCustomerPageSizeChange() {
  customerPageSize = parseInt(document.getElementById('custPageSize')?.value || '25', 10);
  customerPage = 1;
  renderCustomerCrm();
}

function customerPageChange(delta) {
  customerPage = Math.max(1, customerPage + delta);
  renderCustomerCrm();
}

function clearCustomerFilters() {
  document.getElementById('customerSearch').value = '';
  document.getElementById('custSegmentFilter').value = '';
  document.getElementById('custExtraFilter').value = '';
  document.getElementById('custTagFilter').value = '';
  document.getElementById('custSort').value = 'name-asc';
  customerAlphaLetter = '';
  customerPage = 1;
  renderCustomerCrm();
}

function setCustomerView(mode) {
  customerView = mode === 'card' ? 'card' : 'table';
  persistUiPrefsToLocal();
  persistUiPrefs();
  renderCustomerCrm();
}

function setCustomerAlpha(letter) {
  customerAlphaLetter = customerAlphaLetter === letter ? '' : letter;
  customerPage = 1;
  renderCustomerCrm();
}

function renderCustomerAlpha(filtered) {
  const el = document.getElementById('custAlpha');
  if (!el) return;
  const letters = [...new Set(allCustomers.filter(c => !c.archived).map(c => String(c.name || '').trim().charAt(0).toLocaleUpperCase('tr-TR')).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, 'tr'));
  el.innerHTML = letters.map(l =>
    `<button type="button" class="alpha-btn ${customerAlphaLetter === l ? 'active' : ''}" onclick="setCustomerAlpha('${l}')">${l}</button>`
  ).join('') + (customerAlphaLetter
    ? `<button type="button" class="alpha-btn" onclick="setCustomerAlpha('')">Tümü</button>` : '');
}

function updateCustomerSummary(filtered) {
  const activeAll = allCustomers.filter(c => !c.archived);
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const neu = activeAll.filter(c => {
    const d = parseTurkishDate(c.createdAt);
    return d && d >= monthStart;
  }).length;
  const quoted = activeAll.filter(c => getCustomerStats(c).quoteCount > 0).length;
  const vip = activeAll.filter(c => c.favorite || c.segment === 'vip').length;
  const inactive = activeAll.filter(c => isCustomerInactive(c)).length;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('custSumTotal', String(filtered.length));
  set('custSumNew', String(neu));
  set('custSumQuoted', String(quoted));
  set('custSumVip', String(vip));
  set('custTipCount', String(activeAll.length));
  set('custTipInactive', String(inactive));
  const countEl = document.getElementById('customerCount');
  if (countEl) countEl.textContent = `${filtered.length} / ${allCustomers.length} müşteri`;

  const band = document.getElementById('custAlertBand');
  if (band) {
    if (inactive > 0) {
      band.style.display = 'flex';
      band.innerHTML = `
        <span>⏳ <b>${inactive}</b> müşteri 90+ gündür pasif</span>
        <button type="button" class="filter-clear-btn" onclick="document.getElementById('custExtraFilter').value='inactive';onCustomerFilterChange()">Listele</button>
      `;
    } else band.style.display = 'none';
  }
}

function getCustomerPageItems(filtered) {
  const pages = Math.max(1, Math.ceil(filtered.length / customerPageSize));
  if (customerPage > pages) customerPage = pages;
  const start = (customerPage - 1) * customerPageSize;
  return filtered.slice(start, start + customerPageSize);
}

function updateCustomerPager(filtered) {
  const pager = document.getElementById('custPager');
  if (!pager) return;
  pager.style.display = 'flex';
  const pages = Math.max(1, Math.ceil(filtered.length / customerPageSize));
  const info = document.getElementById('custPageInfo');
  if (info) info.textContent = `Sayfa ${customerPage} / ${pages} · ${filtered.length} kayıt`;
  const prev = document.getElementById('custPrev');
  const next = document.getElementById('custNext');
  if (prev) prev.disabled = customerPage <= 1;
  if (next) next.disabled = customerPage >= pages;
}

function updateCustomerBulkBar() {
  const bar = document.getElementById('custBulkBar');
  if (!bar) return;
  const n = customerSelectedIds.size;
  bar.style.display = n ? 'flex' : 'none';
  const c = document.getElementById('custBulkCount');
  if (c) c.textContent = `${n} seçili`;
}

function toggleSelectAllCustomers(checked) {
  getCustomerPageItems(getFilteredCustomers()).forEach(c => {
    if (checked) customerSelectedIds.add(String(c.id));
    else customerSelectedIds.delete(String(c.id));
  });
  renderCustomerCrm();
}

function clearCustomerSelection() {
  customerSelectedIds.clear();
  renderCustomerCrm();
}

function createCustomerActions(c) {
  const wrap = document.createElement('div');
  wrap.className = 'actions history-actions';
  const mk = (label, cls, fn) => {
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    b.addEventListener('click', e => { e.stopPropagation(); fn(); });
    return b;
  };
  wrap.appendChild(mk('Detay', '', () => openCustomerDetail(c.id)));
  wrap.appendChild(mk('Teklif', '', () => useCustomerForQuote(c.id)));
  wrap.appendChild(mk('Düzenle', '', () => editCustomer(c.id)));
  if (c.phone && c.phone !== '—') {
    wrap.appendChild(mk('Ara', '', () => { window.open(`tel:${c.phone.replace(/\s/g, '')}`); }));
    wrap.appendChild(mk('WA', '', () => openWhatsApp(c.phone)));
  }
  wrap.appendChild(mk('PDF', 'pdf-btn', () => exportCustomerCard(c.id)));
  wrap.appendChild(mk(c.archived ? 'Arşivden' : 'Arşiv', '', () => toggleCustomerArchive(c.id)));
  wrap.appendChild(mk('Sil', 'del', () => deleteCustomer(c.id)));
  return wrap;
}

function openWhatsApp(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return;
  let n = digits;
  if (n.startsWith('0')) n = '90' + n.slice(1);
  if (!n.startsWith('90')) n = '90' + n;
  window.open(`https://wa.me/${n}`, '_blank');
}

function useCustomerForQuote(customerId) {
  const c = allCustomers.find(x => String(x.id) === String(customerId));
  if (!c) return;
  closeCustomerDetail();
  document.getElementById('clientName').value = c.name === '—' ? '' : c.name;
  document.getElementById('clientPhone').value = c.phone === '—' ? '' : (c.phone || '');
  document.getElementById('clientAddress').value = c.address === '—' ? '' : (c.address || '');
  document.getElementById('customerPicker').value = c.id;
  showTab('create', { target: document.querySelector('[data-tab="create"]') });
  calc();
  showToast(`👤 ${c.name} teklif formuna aktarıldı`);
}

function useCustomerForInvoice() {
  showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın');
}

function renderCustomerCrm() {
  updateCustomerTagFilter();
  document.getElementById('custViewTable')?.classList.toggle('active', customerView === 'table');
  document.getElementById('custViewCard')?.classList.toggle('active', customerView === 'card');

  const filtered = getFilteredCustomers();
  updateCustomerSummary(filtered);
  updateCustomerPager(filtered);
  updateCustomerBulkBar();
  renderCustomerAlpha(filtered);

  const emptyEl = document.getElementById('custEmpty');
  const tableWrap = document.getElementById('custTableWrap');
  const cards = document.getElementById('custCards');
  const tbody = document.getElementById('customerTableBody');

  if (!filtered.length) {
    if (tbody) tbody.innerHTML = '';
    if (cards) { cards.innerHTML = ''; cards.style.display = 'none'; }
    if (tableWrap) tableWrap.style.display = 'none';
    if (emptyEl) {
      emptyEl.style.display = 'block';
      const text = document.getElementById('custEmptyText');
      if (text) text.textContent = allCustomers.length ? 'Filtreye uygun müşteri yok.' : 'Henüz müşteri yok. Ekleyin veya tekliflerden aktarın.';
    }
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';

  const pageItems = getCustomerPageItems(filtered);
  if (customerView === 'card') {
    if (tableWrap) tableWrap.style.display = 'none';
    if (cards) {
      cards.style.display = 'grid';
      renderCustomerCards(cards, pageItems);
    }
  } else {
    if (cards) { cards.style.display = 'none'; cards.innerHTML = ''; }
    if (tableWrap) tableWrap.style.display = '';
    renderCustomerTableBody(tbody, pageItems);
  }

  const selectAll = document.getElementById('custSelectAll');
  if (selectAll) {
    const ids = pageItems.map(c => String(c.id));
    selectAll.checked = ids.length > 0 && ids.every(id => customerSelectedIds.has(id));
    selectAll.indeterminate = ids.some(id => customerSelectedIds.has(id)) && !selectAll.checked;
  }
}

function renderCustomerTableBody(tbody, pageItems) {
  if (!tbody) return;
  tbody.innerHTML = '';
  pageItems.forEach(c => {
    const stats = getCustomerStats(c);
    const seg = inferCustomerSegment(c, stats);
    const row = document.createElement('tr');
    row.className = 'history-row';
    row.dataset.id = c.id;
    if (customerSelectedIds.has(String(c.id))) row.classList.add('selected');
    if (c.favorite) row.classList.add('is-fav');
    if (stats.balance > 0) row.classList.add('is-expired');

    const checkTd = document.createElement('td');
    checkTd.className = 'col-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = customerSelectedIds.has(String(c.id));
    cb.addEventListener('click', e => e.stopPropagation());
    cb.addEventListener('change', () => {
      if (cb.checked) customerSelectedIds.add(String(c.id));
      else customerSelectedIds.delete(String(c.id));
      updateCustomerBulkBar();
      row.classList.toggle('selected', cb.checked);
    });
    checkTd.appendChild(cb);
    row.appendChild(checkTd);

    const favTd = document.createElement('td');
    favTd.className = 'col-fav';
    const favBtn = document.createElement('button');
    favBtn.className = 'fav-btn' + (c.favorite ? ' on' : '');
    favBtn.textContent = c.favorite ? '★' : '☆';
    favBtn.addEventListener('click', e => { e.stopPropagation(); toggleCustomerFavorite(c.id); });
    favTd.appendChild(favBtn);
    row.appendChild(favTd);

    const nameTd = document.createElement('td');
    nameTd.innerHTML = `<strong>${escapeHtml(c.name || '—')}</strong>`;
    if (c.contactPerson) {
      const sub = document.createElement('div');
      sub.className = 'muted-cell';
      sub.textContent = c.contactPerson;
      nameTd.appendChild(sub);
    }
    const tags = customerTags(c);
    if (tags.length || c.notes) {
      const meta = document.createElement('div');
      meta.className = 'cell-meta';
      tags.forEach(t => {
        const chip = document.createElement('span');
        chip.className = 'tag-chip';
        chip.textContent = t;
        meta.appendChild(chip);
      });
      nameTd.appendChild(meta);
    }
    row.appendChild(nameTd);

    const contactTd = document.createElement('td');
    contactTd.className = 'muted-cell';
    contactTd.innerHTML = `${escapeHtml(c.phone || '—')}${c.email ? '<br>' + escapeHtml(c.email) : ''}`;
    row.appendChild(contactTd);

    const segTd = document.createElement('td');
    segTd.innerHTML = `<span class="type-chip">${escapeHtml(CUST_SEGMENT_LABEL[seg] || seg || '—')}</span>`;
    row.appendChild(segTd);

    const qTd = document.createElement('td');
    qTd.textContent = String(stats.quoteCount);
    row.appendChild(qTd);

    const revTd = document.createElement('td');
    revTd.className = 'total-cell';
    revTd.textContent = formatMoneyShort(stats.revenue);
    row.appendChild(revTd);

    const actTd = document.createElement('td');
    actTd.className = 'muted-cell';
    actTd.textContent = stats.lastActivity ? stats.lastActivity.toLocaleDateString('tr-TR') : '—';
    if (isCustomerInactive(c)) actTd.innerHTML += ' <span class="due-soon">pasif</span>';
    row.appendChild(actTd);

    const actionsTd = document.createElement('td');
    actionsTd.appendChild(createCustomerActions(c));
    row.appendChild(actionsTd);

    row.addEventListener('click', e => {
      if (e.target.closest('button, select, input, a')) return;
      openCustomerDetail(c.id);
    });
    tbody.appendChild(row);
  });
}

function renderCustomerCards(container, pageItems) {
  container.innerHTML = '';
  pageItems.forEach(c => {
    const stats = getCustomerStats(c);
    const seg = inferCustomerSegment(c, stats);
    const card = document.createElement('div');
    card.className = 'history-quote-card';
    if (c.favorite) card.classList.add('is-fav');
    if (customerSelectedIds.has(String(c.id))) card.classList.add('selected');
    card.innerHTML = `
      <div class="hqc-top">
        <label class="hqc-check"><input type="checkbox" ${customerSelectedIds.has(String(c.id)) ? 'checked' : ''} data-id="${c.id}"></label>
        <button type="button" class="fav-btn ${c.favorite ? 'on' : ''}" data-fav="${c.id}">${c.favorite ? '★' : '☆'}</button>
        <strong>${escapeHtml(c.name || '—')}</strong>
        <span class="type-chip">${escapeHtml(CUST_SEGMENT_LABEL[seg] || '—')}</span>
      </div>
      <div class="hqc-meta">${escapeHtml(c.phone || '—')}${c.email ? ' · ' + escapeHtml(c.email) : ''}</div>
      <div class="hqc-total">${formatMoneyShort(stats.revenue)}</div>
      <div class="hqc-badges">
        <span class="invoice-badge yes">${stats.quoteCount} teklif</span>
        ${isCustomerInactive(c) ? '<span class="due-soon">Pasif</span>' : ''}
      </div>
    `;
    card.appendChild(createCustomerActions(c));
    card.querySelector('[data-fav]')?.addEventListener('click', e => { e.stopPropagation(); toggleCustomerFavorite(c.id); });
    card.querySelector('input[type=checkbox]')?.addEventListener('change', e => {
      e.stopPropagation();
      if (e.target.checked) customerSelectedIds.add(String(c.id));
      else customerSelectedIds.delete(String(c.id));
      updateCustomerBulkBar();
    });
    card.addEventListener('click', e => {
      if (e.target.closest('button, select, input, a, .actions')) return;
      openCustomerDetail(c.id);
    });
    container.appendChild(card);
  });
}

function openCustomerDetail(customerId) {
  const c = allCustomers.find(x => String(x.id) === String(customerId));
  if (!c) return;
  const stats = getCustomerStats(c);
  const seg = inferCustomerSegment(c, stats);
  const modal = document.getElementById('customerDetailModal');
  const body = document.getElementById('custDetailBody');
  const actions = document.getElementById('custDetailActions');
  const title = document.getElementById('custDetailTitle');
  title.textContent = c.name;
  const tags = customerTags(c);
  let lastCallLabel = '—';
  if (c.lastCallAt) {
    try {
      lastCallLabel = new Date(c.lastCallAt).toLocaleString('tr-TR', {
        day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
      });
    } catch (_) {
      lastCallLabel = String(c.lastCallAt);
    }
  } else if (c.lastContact) {
    lastCallLabel = c.lastContact;
  }
  const phoneHref = (c.phone && c.phone !== '—')
    ? String(c.phone).replace(/[^\d+]/g, '')
    : '';
  body.innerHTML = `
    <div class="qp-grid">
      <div><span class="qp-label">Yetkili</span><strong>${escapeHtml(c.contactPerson || '—')}</strong></div>
      <div><span class="qp-label">Segment</span><strong>${escapeHtml(CUST_SEGMENT_LABEL[seg] || '—')}</strong></div>
      <div><span class="qp-label">Telefon</span><strong>${escapeHtml(c.phone || '—')}${c.phone2 ? ' / ' + escapeHtml(c.phone2) : ''}</strong></div>
      <div><span class="qp-label">E-posta</span><strong>${escapeHtml(c.email || '—')}</strong></div>
      <div class="qp-full"><span class="qp-label">Adres</span><strong>${escapeHtml(c.address || '—')}</strong></div>
      <div><span class="qp-label">Vergi</span><strong>${escapeHtml([c.taxOffice, c.taxNo].filter(Boolean).join(' · ') || '—')}</strong></div>
      <div><span class="qp-label">Son işlem</span><strong>${stats.lastActivity ? stats.lastActivity.toLocaleDateString('tr-TR') : '—'}</strong></div>
      <div><span class="qp-label">Son arama</span><strong id="custLastCallLabel">${escapeHtml(lastCallLabel)}</strong></div>
      <div><span class="qp-label">Teklif / Onay</span><strong>${stats.quoteCount} · %${stats.approvalRate.toFixed(0)}</strong></div>
      <div><span class="qp-label">Ciro</span><strong class="qp-total">${formatMoneyShort(stats.revenue)}</strong></div>
      <div class="qp-full"><span class="qp-label">Etiketler</span><strong>${tags.length ? tags.map(t => `<span class="tag-chip">${escapeHtml(t)}</span>`).join(' ') : '—'}</strong></div>
      <div class="qp-full zv-crm-notes">
        <span class="qp-label">CRM notları</span>
        <textarea id="custDetailNotes" rows="3" placeholder="Görüşme notu, tercih, uyarı…">${escapeHtml(c.notes || '')}</textarea>
        <div class="zv-crm-note-actions">
          <button type="button" class="mini-btn" id="custSaveNotesBtn">Notu kaydet</button>
          <button type="button" class="mini-btn accent-mini" id="custMarkCallBtn">Son aramayı işaretle</button>
          ${phoneHref ? `<a class="mini-btn" id="custDialBtn" href="tel:${escapeHtml(phoneHref)}">Ara</a>` : ''}
        </div>
      </div>
    </div>
    <div class="qp-items">
      <h4>Teklifler (${stats.quotes.length})</h4>
      ${stats.quotes.length ? `<ul>${stats.quotes.slice(0, 12).map(q =>
        `<li><button type="button" class="linkish" data-q="${q.id}">${escapeHtml(q.quoteNo)}</button> · ${escapeHtml(q.status || '')} · ${escapeHtml(q.total || '')} · ${escapeHtml(q.date || '')}</li>`
      ).join('')}</ul>` : '<p class="muted-cell">Teklif yok</p>'}
    </div>
  `;
  body.querySelectorAll('[data-q]').forEach(btn => btn.addEventListener('click', () => { closeCustomerDetail(); loadQuote(btn.dataset.q); }));
  body.querySelector('#custSaveNotesBtn')?.addEventListener('click', () => saveCustomerDetailNotes(c.id));
  body.querySelector('#custMarkCallBtn')?.addEventListener('click', () => markCustomerCalled(c.id));
  body.querySelector('#custDialBtn')?.addEventListener('click', () => {
    setTimeout(() => markCustomerCalled(c.id, { silent: true }), 400);
  });
  actions.innerHTML = '';
  actions.appendChild(createCustomerActions(c));
  modal.style.display = 'flex';
}

async function saveCustomerDetailNotes(customerId) {
  const c = allCustomers.find((x) => String(x.id) === String(customerId));
  if (!c) return;
  const ta = document.getElementById('custDetailNotes');
  c.notes = (ta?.value || '').trim();
  c.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-customer', c);
  window.ZVEnhance?.markSynced?.();
  showToast('✅ CRM notu kaydedildi');
  await loadCustomers();
  renderCustomerCrm();
}

async function markCustomerCalled(customerId, opts = {}) {
  const c = allCustomers.find((x) => String(x.id) === String(customerId));
  if (!c) return;
  const now = new Date();
  c.lastCallAt = now.toISOString();
  c.lastContact = now.toLocaleDateString('tr-TR');
  c.updatedAt = now.toLocaleDateString('tr-TR');
  await invoke('save-customer', c);
  const label = document.getElementById('custLastCallLabel');
  if (label) {
    label.textContent = now.toLocaleString('tr-TR', {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    });
  }
  const lc = document.getElementById('newCustLastContact');
  if (lc && String(editingCustomerId) === String(customerId)) {
    lc.value = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  window.ZVEnhance?.markSynced?.();
  if (!opts.silent) {
    window.zvHaptic?.('LIGHT');
    showToast('Son arama güncellendi', { haptic: false });
  }
  await loadCustomers();
  renderCustomerCrm();
}

function closeCustomerDetail() {
  const modal = document.getElementById('customerDetailModal');
  if (modal) modal.style.display = 'none';
}

function editCustomer(customerId) {
  const c = allCustomers.find(x => String(x.id) === String(customerId));
  if (!c) return;
  closeCustomerDetail();
  editingCustomerId = c.id;
  fillCustomerForm(c);
  document.getElementById('customerFormTitle').textContent = `Düzenle · ${c.name}`;
  document.getElementById('custSaveBtn').textContent = 'Güncelle';
  document.getElementById('custCancelEdit').style.display = '';
  document.getElementById('customerFormSection')?.scrollIntoView({ behavior: 'smooth' });
}

async function toggleCustomerFavorite(customerId) {
  const c = allCustomers.find(x => String(x.id) === String(customerId));
  if (!c) return;
  c.favorite = !c.favorite;
  c.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-customer', c);
  renderCustomerPicker();
  renderCustomerCrm();
  showToast(c.favorite ? '★ Favori' : '☆ Favoriden çıktı');
}

async function toggleCustomerArchive(customerId) {
  const c = allCustomers.find(x => String(x.id) === String(customerId));
  if (!c) return;
  c.archived = !c.archived;
  c.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-customer', c);
  customerSelectedIds.delete(String(customerId));
  renderCustomerPicker();
  renderCustomerCrm();
  showToast(c.archived ? '📦 Arşivlendi' : '📂 Arşivden çıkarıldı');
}

async function deleteCustomer(id) {
  if (!confirm('Bu müşteriyi silmek istiyor musunuz?')) return;
  await invoke('delete-customer', id);
  customerSelectedIds.delete(String(id));
  if (String(editingCustomerId) === String(id)) cancelCustomerEdit();
  closeCustomerDetail();
  await loadCustomers();
  renderCustomerCrm();
  showToast('🗑 Müşteri silindi');
}

async function bulkCustomerTag() {
  const tag = document.getElementById('custBulkTag')?.value.trim();
  if (!tag) { showToast('❌ Etiket yazın'); return; }
  const ids = [...customerSelectedIds];
  for (const id of ids) {
    const c = allCustomers.find(x => String(x.id) === id);
    if (!c) continue;
    const tags = customerTags(c);
    if (!tags.includes(tag)) tags.push(tag);
    c.tags = tags;
    c.updatedAt = new Date().toLocaleDateString('tr-TR');
    await invoke('save-customer', c);
  }
  document.getElementById('custBulkTag').value = '';
  await loadCustomers();
  renderCustomerCrm();
  showToast(`🏷 ${ids.length} müşteriye etiket eklendi`);
}

async function bulkCustomerArchive(archive) {
  const ids = [...customerSelectedIds];
  for (const id of ids) {
    const c = allCustomers.find(x => String(x.id) === id);
    if (!c) continue;
    c.archived = !!archive;
    c.updatedAt = new Date().toLocaleDateString('tr-TR');
    await invoke('save-customer', c);
  }
  customerSelectedIds.clear();
  await loadCustomers();
  renderCustomerCrm();
  showToast(archive ? `📦 ${ids.length} arşivlendi` : `📂 ${ids.length} çıkarıldı`);
}

async function bulkCustomerDelete() {
  const ids = [...customerSelectedIds];
  if (!ids.length) return;
  if (!confirm(`${ids.length} müşteri silinecek. Emin misiniz?`)) return;
  for (const id of ids) await invoke('delete-customer', id);
  customerSelectedIds.clear();
  await loadCustomers();
  renderCustomerCrm();
  showToast(`🗑 ${ids.length} müşteri silindi`);
}

async function exportCustomersCsv(selectedOnly = false) {
  const list = selectedOnly
    ? allCustomers.filter(c => customerSelectedIds.has(String(c.id)))
    : getFilteredCustomers();
  if (!list.length) { showToast('❌ Kayıt yok'); return; }
  const headers = ['Ad', 'Yetkili', 'Telefon', 'Telefon2', 'E-posta', 'Adres', 'Vergi Dairesi', 'Vergi No', 'Segment', 'Etiketler', 'Not', 'Teklif', 'Ciro', 'Son İşlem', 'Favori', 'Arşiv'];
  const rows = list.map(c => {
    const s = getCustomerStats(c);
    return [
      c.name, c.contactPerson, c.phone, c.phone2, c.email, c.address, c.taxOffice, c.taxNo,
      CUST_SEGMENT_LABEL[inferCustomerSegment(c, s)] || '', customerTags(c).join(', '), c.notes || '',
      s.quoteCount, formatMoneyShort(s.revenue),
      s.lastActivity ? s.lastActivity.toLocaleDateString('tr-TR') : '',
      c.favorite ? 'Evet' : 'Hayır', c.archived ? 'Evet' : 'Hayır',
    ];
  });
  const content = buildBrandCsv({
    title: selectedOnly ? 'Seçili Müşteri Listesi' : 'Müşteri Listesi',
    meta: [['Kayıt', list.length]],
    headers,
    rows,
  });
  await saveBrandCsv(content, `ZV_Musteriler_${getExportFileDate()}.csv`);
}

async function exportCustomersPdf(selectedOnly = false) {
  const list = selectedOnly
    ? allCustomers.filter(c => customerSelectedIds.has(String(c.id)))
    : getFilteredCustomers();
  if (!list.length) { showToast('❌ Kayıt yok'); return; }
  const revenue = list.reduce((s, c) => s + getCustomerStats(c).revenue, 0);
  fillBrandReport({
    docLabel: 'Müşteri Raporu',
    ribbon: 'CRM',
    title: selectedOnly ? 'Seçili Müşteriler' : 'Müşteri Listesi',
    subtitle: `${list.length} kayıt · ${new Date().toLocaleDateString('tr-TR')}`,
    kpis: [
      { label: 'Müşteri', value: String(list.length) },
      { label: 'Toplam ciro', value: formatMoneyShort(revenue), tone: 'accent' },
      { label: 'Favori', value: String(list.filter(c => c.favorite).length) },
      { label: 'Arşiv', value: String(list.filter(c => c.archived).length), tone: 'warn' },
    ],
    sections: [{
      title: 'Müşteriler',
      headers: ['Ad', 'Telefon', 'Segment', 'Teklif', 'Ciro'],
      rows: list.slice(0, 45).map(c => {
        const s = getCustomerStats(c);
        return [
          c.name || '—', c.phone || '—',
          CUST_SEGMENT_LABEL[inferCustomerSegment(c, s)] || '—',
          String(s.quoteCount), formatMoneyShort(s.revenue),
        ];
      }),
      alignEnd: true,
    }],
  });
  await exportBrandReportPdf('ZV_Musteriler');
}

async function importCustomersCsv(event) {
  const file = event.target?.files?.[0];
  if (!file) return;
  const text = await file.text();
  event.target.value = '';
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) { showToast('❌ CSV boş'); return; }
  const split = (line) => {
    const out = [];
    let cur = '', inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if ((ch === ';' || ch === ',') && !inQ) { out.push(cur); cur = ''; }
      else cur += ch;
    }
    out.push(cur);
    return out.map(s => s.trim());
  };
  let headerIdx = lines.findIndex((line) => {
    const cols = split(line);
    const first = String(cols[0] || '').replace(/^"|"$/g, '').trim().toLowerCase();
    return first === 'ad';
  });
  if (headerIdx < 0) headerIdx = 0;
  let added = 0;
  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = split(lines[i]);
    const name = String(cols[0] || '').replace(/^"|"$/g, '').trim();
    if (!name || name.toLowerCase() === 'ad') continue;
    if (cols.length < 3) continue;
    if (/^(müşteri listesi|seçili müşteri|oluşturma|kayıt|zümrüt)/i.test(name)) continue;
    const existing = allCustomers.find(c => customerMatchesName(c, name));
    const customer = {
      id: existing?.id || Date.now() + i,
      name,
      contactPerson: cols[1] || existing?.contactPerson || '',
      phone: cols[2] || existing?.phone || '—',
      phone2: cols[3] || existing?.phone2 || '',
      email: cols[4] || existing?.email || '',
      address: cols[5] || existing?.address || '—',
      taxOffice: cols[6] || existing?.taxOffice || '',
      taxNo: cols[7] || existing?.taxNo || '',
      segment: existing?.segment || '',
      tags: (cols[9] || '').split(',').map(t => t.trim()).filter(Boolean),
      notes: cols[10] || existing?.notes || '',
      favorite: !!existing?.favorite,
      archived: !!existing?.archived,
      createdAt: existing?.createdAt || new Date().toLocaleDateString('tr-TR'),
      updatedAt: new Date().toLocaleDateString('tr-TR'),
      lastContact: existing?.lastContact || '',
    };
    await invoke('save-customer', customer);
    added++;
  }
  await loadCustomers();
  renderCustomerCrm();
  showToast(`✅ ${added} müşteri içe aktarıldı`);
}

async function importCustomersFromQuotes() {
  const names = new Map();
  allQuotes.forEach(q => {
    const n = (q.clientName || '').trim();
    if (!n || n === '—') return;
    if (!names.has(normName(n))) names.set(normName(n), q);
  });
  let added = 0;
  for (const q of names.values()) {
    if (allCustomers.some(c => customerMatchesName(c, q.clientName))) continue;
    const customer = {
      id: Date.now() + added,
      name: q.clientName,
      phone: q.clientPhone || '—',
      phone2: '',
      email: '',
      address: q.clientAddress || '—',
      contactPerson: '',
      taxOffice: '',
      taxNo: '',
      segment: (q.engagementType === 'periodic') ? 'periodic' : 'once',
      tags: [],
      notes: '',
      favorite: false,
      archived: false,
      createdAt: q.date || new Date().toLocaleDateString('tr-TR'),
      updatedAt: new Date().toLocaleDateString('tr-TR'),
      lastContact: q.date || '',
    };
    await invoke('save-customer', customer);
    added++;
  }
  await loadCustomers();
  renderCustomerCrm();
  showToast(added ? `✅ ${added} müşteri tekliflerden aktarıldı` : 'ℹ️ Aktarılacak yeni müşteri yok');
}

function findDuplicateCustomers() {
  const groups = {};
  allCustomers.filter(c => !c.archived).forEach(c => {
    const key = normName(c.name);
    if (!key) return;
    if (!groups[key]) groups[key] = [];
    groups[key].push(c);
  });
  const dups = Object.values(groups).filter(g => g.length > 1);
  const body = document.getElementById('customerMergeBody');
  const modal = document.getElementById('customerMergeModal');
  if (!dups.length) {
    showToast('✅ Yinelenen müşteri yok');
    return;
  }
  body.innerHTML = dups.map((g, gi) => `
    <div class="merge-group">
      <strong>${escapeHtml(g[0].name)}</strong> · ${g.length} kayıt
      <div class="merge-options">
        ${g.map((c, ci) => `
          <label class="merge-opt">
            <input type="radio" name="mergeKeep${gi}" value="${c.id}" ${ci === 0 ? 'checked' : ''}>
            Koru: ${escapeHtml(c.phone || '—')} · ${escapeHtml(c.address || '—')} · id ${c.id}
          </label>
        `).join('')}
      </div>
      <button type="button" class="save-btn" data-merge="${gi}">Birleştir</button>
    </div>
  `).join('');
  body.querySelectorAll('[data-merge]').forEach(btn => {
    btn.addEventListener('click', async () => {
      const gi = parseInt(btn.dataset.merge, 10);
      const group = dups[gi];
      const keepId = body.querySelector(`input[name="mergeKeep${gi}"]:checked`)?.value;
      await mergeCustomerGroup(group, keepId);
      findDuplicateCustomers();
    });
  });
  modal.style.display = 'flex';
}

function closeCustomerMerge() {
  const modal = document.getElementById('customerMergeModal');
  if (modal) modal.style.display = 'none';
}

async function mergeCustomerGroup(group, keepId) {
  const keep = group.find(c => String(c.id) === String(keepId)) || group[0];
  const others = group.filter(c => String(c.id) !== String(keep.id));
  others.forEach(o => {
    if ((!keep.phone || keep.phone === '—') && o.phone && o.phone !== '—') keep.phone = o.phone;
    if (!keep.phone2 && o.phone2) keep.phone2 = o.phone2;
    if (!keep.email && o.email) keep.email = o.email;
    if ((!keep.address || keep.address === '—') && o.address && o.address !== '—') keep.address = o.address;
    if (!keep.contactPerson && o.contactPerson) keep.contactPerson = o.contactPerson;
    if (!keep.taxOffice && o.taxOffice) keep.taxOffice = o.taxOffice;
    if (!keep.taxNo && o.taxNo) keep.taxNo = o.taxNo;
    if (!keep.notes && o.notes) keep.notes = o.notes;
    keep.tags = [...new Set([...customerTags(keep), ...customerTags(o)])];
    if (o.favorite) keep.favorite = true;
  });
  keep.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-customer', keep);
  for (const o of others) await invoke('delete-customer', o.id);
  await loadCustomers();
  renderCustomerCrm();
  showToast(`✅ Birleştirildi → ${keep.name}`);
}

async function exportCustomerCard(customerId) {
  const c = allCustomers.find(x => String(x.id) === String(customerId));
  if (!c) return;
  const s = getCustomerStats(c);
  const seg = inferCustomerSegment(c, s);
  const safeName = (c.name || 'kart').replace(/\s+/g, '_');
  const content = buildBrandCsv({
    title: 'Müşteri Kartı',
    meta: [
      ['Ad', c.name || ''],
      ['Yetkili', c.contactPerson || ''],
      ['Telefon', c.phone || ''],
      ['E-posta', c.email || ''],
      ['Adres', c.address || ''],
      ['Segment', CUST_SEGMENT_LABEL[seg] || ''],
      ['Teklif', s.quoteCount],
      ['Ciro', formatMoneyShort(s.revenue)],
      ['Not', c.notes || ''],
    ],
    headers: ['Teklif No', 'Durum', 'Tutar', 'Tarih'],
    rows: (s.quotes || []).slice(0, 40).map(q => [q.quoteNo, q.status, q.total, q.date]),
  });
  await saveBrandCsv(content, `ZV_Musteri_${safeName}_${getExportFileDate()}.csv`);

  fillBrandReport({
    docLabel: 'Müşteri Kartı',
    ribbon: 'CRM',
    title: c.name || 'Müşteri',
    subtitle: `${CUST_SEGMENT_LABEL[seg] || 'Segment yok'} · ${c.phone || '—'}`,
    kpis: [
      { label: 'Teklif', value: String(s.quoteCount) },
      { label: 'Ciro', value: formatMoneyShort(s.revenue), tone: 'accent' },
      { label: 'Onay', value: String(s.approved) },
      { label: 'E-posta', value: c.email || '—' },
    ],
    sections: [
      {
        type: 'kv',
        title: 'İletişim',
        rows: [
          ['Yetkili', c.contactPerson || '—'],
          ['Adres', c.address || '—'],
          ['Not', c.notes || '—'],
        ],
      },
      {
        title: 'Son teklifler',
        headers: ['Teklif No', 'Durum', 'Tutar', 'Tarih'],
        rows: (s.quotes || []).slice(0, 20).map(q => [q.quoteNo, q.status || '—', q.total, q.date || '—']),
        alignEnd: true,
      },
    ],
  });
  await exportBrandReportPdf(`ZV_Musteri_${safeName}`);
}

function getFormSnapshot() {
  collectLineItemsFromDom();
  return {
    editingQuoteId, editingQuoteNo, editingQuoteDate, discountType, kdvMode, engagementType,
    lineItems: JSON.parse(JSON.stringify(lineItems)),
    clientName: document.getElementById('clientName').value,
    clientPhone: document.getElementById('clientPhone').value,
    clientAddress: document.getElementById('clientAddress').value,
    template: document.getElementById('template').value,
    serviceType: document.getElementById('serviceType').value,
    staffCount: document.getElementById('staffCount').value,
    duration: document.getElementById('duration').value,
    serviceNotes: document.getElementById('serviceNotes').value,
    periodType: document.getElementById('periodType')?.value,
    contractMonths: document.getElementById('contractMonths')?.value,
    pricingMode: document.getElementById('pricingMode')?.value,
    discountVal: document.getElementById('discountVal').value,
    campaignCode: document.getElementById('campaignCode').value,
    depositPct: document.getElementById('depositPct').value,
    paymentMethod: document.getElementById('paymentMethod').value,
    validity: document.getElementById('validity').value,
    quoteStatus: document.getElementById('quoteStatus').value,
    depositPaid: !!document.getElementById('depositPaidToggle')?.checked,
    balancePaid: !!document.getElementById('balancePaidToggle')?.checked,
    customerPicker: document.getElementById('customerPicker').value,
  };
}

function restoreFormSnapshot(snapshot) {
  suppressServiceAutofill = true;
  editingQuoteId = snapshot.editingQuoteId;
  editingQuoteNo = snapshot.editingQuoteNo;
  editingQuoteDate = snapshot.editingQuoteDate;
  document.getElementById('clientName').value = snapshot.clientName;
  document.getElementById('clientPhone').value = snapshot.clientPhone;
  document.getElementById('clientAddress').value = snapshot.clientAddress;
  document.getElementById('template').value = snapshot.template;
  document.getElementById('serviceType').value = snapshot.serviceType;
  document.getElementById('staffCount').value = snapshot.staffCount;
  document.getElementById('duration').value = snapshot.duration;
  document.getElementById('serviceNotes').value = snapshot.serviceNotes;
  if (snapshot.periodType) document.getElementById('periodType').value = snapshot.periodType;
  if (snapshot.contractMonths) document.getElementById('contractMonths').value = snapshot.contractMonths;
  if (snapshot.pricingMode) document.getElementById('pricingMode').value = snapshot.pricingMode;
  document.getElementById('discountVal').value = snapshot.discountVal;
  document.getElementById('campaignCode').value = snapshot.campaignCode;
  document.getElementById('depositPct').value = snapshot.depositPct;
  document.getElementById('paymentMethod').value = snapshot.paymentMethod;
  document.getElementById('validity').value = snapshot.validity;
  document.getElementById('quoteStatus').value = snapshot.quoteStatus || 'PDF Hazır';
  const depEl = document.getElementById('depositPaidToggle');
  const balEl = document.getElementById('balancePaidToggle');
  if (depEl) depEl.checked = !!snapshot.depositPaid;
  if (balEl) balEl.checked = !!snapshot.balancePaid;
  document.getElementById('customerPicker').value = snapshot.customerPicker || '';
  lineItems = Array.isArray(snapshot.lineItems) ? snapshot.lineItems : [];
  renderLineItems();
  setEngagementType(snapshot.engagementType || 'once');
  setDiscountType(snapshot.discountType);
  setKdvMode(snapshot.kdvMode);
  suppressServiceAutofill = false;
  updateEditingBanner();
  calc();
}

function populateFormFromQuote(quote) {
  suppressServiceAutofill = true;
  editingQuoteId = quote.id;
  editingQuoteNo = quote.quoteNo;
  editingQuoteDate = quote.date;
  document.getElementById('clientName').value = quote.clientName === '—' ? '' : quote.clientName;
  document.getElementById('clientPhone').value = quote.clientPhone === '—' ? '' : quote.clientPhone;
  document.getElementById('clientAddress').value = quote.clientAddress === '—' ? '' : quote.clientAddress;
  const matchedCustomer = allCustomers.find(c => customerMatchesName(c, quote.clientName));
  const picker = document.getElementById('customerPicker');
  if (picker) picker.value = matchedCustomer ? String(matchedCustomer.id) : '';
  document.getElementById('serviceType').value = quote.serviceType;
  document.getElementById('staffCount').value = quote.staffCount;
  document.getElementById('duration').value = quote.duration;
  document.getElementById('discountVal').value = quote.discountVal;
  document.getElementById('campaignCode').value = quote.campaignCode || '';
  document.getElementById('depositPct').value = quote.depositPct;
  document.getElementById('paymentMethod').value = quote.paymentMethod;
  document.getElementById('validity').value = quote.validity;
  document.getElementById('serviceNotes').value = quote.serviceNotes || '';
  document.getElementById('quoteStatus').value = quote.status || 'PDF Hazır';
  const depEl = document.getElementById('depositPaidToggle');
  const balEl = document.getElementById('balancePaidToggle');
  if (depEl) depEl.checked = !!quote.depositPaid;
  if (balEl) balEl.checked = !!quote.balancePaid;
  if (quote.periodType) document.getElementById('periodType').value = quote.periodType;
  if (quote.contractMonths) document.getElementById('contractMonths').value = quote.contractMonths;
  if (quote.pricingMode) document.getElementById('pricingMode').value = quote.pricingMode;

  lineItems = getActiveLineItems(quote);
  renderLineItems();
  setEngagementType(quote.engagementType || 'once');
  setDiscountType(quote.discountType || 'percent');
  setKdvMode(quote.kdvMode || 'haric');
  suppressServiceAutofill = false;
  calc();
}

function getDefaults() {
  return companySettings?.defaults || {};
}

function refreshTitlebarSub() {
  const el = document.getElementById('titlebarVersion');
  if (!el) return;
  const slogan = (companySettings?.slogan || '').trim();
  const ver = window.__zvAppVersion ? `v${window.__zvAppVersion}` : '';
  if (slogan && ver) el.textContent = `${slogan} · ${ver}`;
  else if (slogan) el.textContent = slogan;
  else if (ver) el.textContent = `Teklif Sihirbazı · ${ver}`;
  else el.textContent = 'Teklif Sihirbazı';
}

function applyDefaultsToForm(silent = false) {
  const d = getDefaults();
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  setVal('depositPct', d.depositPct ?? '30');
  setVal('paymentMethod', d.paymentMethod || 'Havale / EFT');
  setVal('validity', d.validity ?? '7');
  setVal('quoteStatus', d.quoteStatus || 'Taslak');
  setKdvMode(d.kdvMode || 'haric');
  if (!silent) {
    showToast('⚙️ Varsayılanlar forma uygulandı');
    calc();
  }
}

function applyDefaultsToNewQuote() {
  applyDefaultsToForm(false);
}

function newQuote() {
  suppressServiceAutofill = true;
  editingQuoteId = null;
  editingQuoteNo = null;
  editingQuoteDate = null;
  const d = getDefaults();
  document.getElementById('clientName').value = '';
  document.getElementById('clientPhone').value = '';
  document.getElementById('clientAddress').value = '';
  document.getElementById('customerPicker').value = '';
  document.getElementById('template').value = '';
  document.getElementById('serviceType').value = '2+1 Detaylı Ev Temizliği';
  document.getElementById('staffCount').value = '2';
  document.getElementById('duration').value = '4-6 saat';
  document.getElementById('serviceNotes').value = '';
  document.getElementById('discountVal').value = '0';
  document.getElementById('campaignCode').value = '';
  document.getElementById('depositPct').value = d.depositPct ?? '30';
  document.getElementById('paymentMethod').value = d.paymentMethod || 'Havale / EFT';
  document.getElementById('validity').value = d.validity ?? '7';
  document.getElementById('quoteStatus').value = d.quoteStatus || 'Taslak';
  const depEl = document.getElementById('depositPaidToggle');
  const balEl = document.getElementById('balancePaidToggle');
  if (depEl) depEl.checked = false;
  if (balEl) balEl.checked = false;
  document.getElementById('periodType').value = 'monthly';
  document.getElementById('contractMonths').value = '6';
  document.getElementById('pricingMode').value = 'per-visit';
  setDiscountType('percent');
  setKdvMode(d.kdvMode || 'haric');
  setEngagementType('once');
  suppressServiceAutofill = false;
  reloadServiceLineItems(false);
  updateEditingBanner();
  calc();
  showToast('📝 Yeni teklif formu hazır', { haptic: false });
}

function fmt(n) { return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₺'; }
function fmtShort(n) { return '₺' + Math.round(n).toLocaleString('tr-TR'); }

function syncQuoteCounter(quotes) {
  let maxNum = 0;
  quotes.forEach(q => {
    const match = /ZV-\d{4}-(\d+)$/.exec(q.quoteNo || '');
    if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
  });
  quoteCounter = maxNum + 1;
}

function syncInvoiceCounter(invoices) {
  let maxNum = 0;
  invoices.forEach(i => {
    const match = /FV-\d{4}-(\d+)$/.exec(i.invoiceNo || '');
    if (match) maxNum = Math.max(maxNum, parseInt(match[1], 10));
  });
  invoiceCounter = maxNum + 1;
}

function computeFinancials(data) {
  const kdvRate = getKdvRate();
  const items = getActiveLineItems(data);
  const subtotal = items.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
  const legacy = legacyTotalsFromItems(items);
  const discVal = Math.max(0, parseFloat(data.discountVal) || 0);
  const discType = data.discountType || 'percent';
  let discountAmount = discType === 'percent' ? subtotal * discVal / 100 : discVal;
  discountAmount = Math.min(Math.max(0, discountAmount), subtotal);
  const afterDiscount = subtotal - discountAmount;
  const mode = data.kdvMode || 'haric';
  let kdvAmount, grandTotal;
  if (mode === 'haric') {
    kdvAmount = afterDiscount * kdvRate;
    grandTotal = afterDiscount + kdvAmount;
  } else {
    grandTotal = afterDiscount;
    kdvAmount = afterDiscount - (afterDiscount / (1 + kdvRate));
  }
  const depositPct = Math.min(100, Math.max(0, parseFloat(data.depositPct) || 0));
  const depositAmount = grandTotal * depositPct / 100;
  return {
    lineItems: items,
    labor: legacy.labor,
    material: legacy.material,
    operation: legacy.operation,
    subtotal,
    discountAmount,
    afterDiscount,
    kdvAmount,
    grandTotal,
    depositPct,
    depositAmount,
    remaining: grandTotal - depositAmount,
    kdvPct: getKdvRatePercent(),
    kdvMode: mode,
  };
}

function buildScopeHtml(clientAddress, serviceType, staffCount, duration) {
  let html = `İşbu teklif, <b>${escapeHtml(clientAddress)}</b> adresinde gerçekleştirilecek <b>${escapeHtml(serviceType)}</b> kapsamında hazırlanmıştır.<br>`;

  if (engagementType === 'periodic') {
    const periodMap = { weekly: 'haftalık', biweekly: 'iki haftada bir', monthly: 'aylık' };
    const period = periodMap[document.getElementById('periodType')?.value] || 'periyodik';
    const months = document.getElementById('contractMonths')?.value || '6';
    const pricing = document.getElementById('pricingMode')?.value === 'monthly-package' ? 'aylık paket' : 'ziyaret başına';
    html += `${months} aylık <b>${period}</b> periyodik bakım anlaşması kapsamında, her ziyarette <b>${staffCount} kişilik</b> profesyonel ekibimiz görevlendirilecektir. Fiyatlandırma: <b>${pricing}</b>. Tahmini ziyaret süresi: <b>${escapeHtml(duration)}</b>.`;
  } else {
    html += `Hizmet, alanında uzman <b>${staffCount} kişilik</b> profesyonel ekibimiz tarafından, tahmini <b>${escapeHtml(duration)}</b> içerisinde tamamlanacaktır.`;
  }
  return html;
}

function calc() {
  collectLineItemsFromDom();

  const fin = computeFinancials({
    lineItems,
    discountVal: document.getElementById('discountVal').value,
    discountType,
    kdvMode,
    depositPct: document.getElementById('depositPct').value,
  });

  const kdvLabelHaric = `KDV (%${fin.kdvPct})`;
  const kdvLabelDahil = `KDV (Dahil, %${fin.kdvPct})`;
  const campaign = document.getElementById('campaignCode').value.trim();
  const staffCount = parseInt(document.getElementById('staffCount').value, 10) || 1;
  const duration = document.getElementById('duration').value;
  const serviceType = document.getElementById('serviceType').value;
  const notes = document.getElementById('serviceNotes').value.trim();
  const clientName = document.getElementById('clientName').value.trim() || 'Müşteri';
  const clientPhone = document.getElementById('clientPhone').value.trim();
  const clientAddress = document.getElementById('clientAddress').value.trim() || '—';
  const validity = document.getElementById('validity').value;

  document.getElementById('s-subtotal').textContent = fmtShort(fin.subtotal);
  document.getElementById('s-discount-label').textContent = campaign ? `İndirim (${campaign})` : 'İndirim';
  document.getElementById('s-discount').textContent = '−' + fmtShort(fin.discountAmount);
  document.getElementById('s-kdv-label').textContent = kdvMode === 'haric' ? kdvLabelHaric : kdvLabelDahil;
  document.getElementById('s-kdv').textContent = (kdvMode === 'haric' ? '+' : '') + fmtShort(fin.kdvAmount);
  document.getElementById('grandTotal').textContent = fmtShort(fin.grandTotal);
  document.getElementById('depositPctLabel').textContent = fin.depositPct;
  document.getElementById('depositAmount').textContent = fmtShort(fin.depositAmount);
  document.getElementById('remainingAmount').textContent = fmtShort(fin.remaining);
  updateQuoteFloorBanner(fin);

  const subEl = document.getElementById('lineItemsSubtotal');
  if (subEl) subEl.textContent = fmtShort(fin.subtotal);

  updateKdvButtonLabels();
  // Ağır PDF DOM güncellemesini yazarken ertele
  updatePdfPreviewDebounced(fin, {
    campaign, staffCount, duration, serviceType, notes,
    clientName, clientPhone, clientAddress, validity,
    kdvLabelHaric, kdvLabelDahil,
  });
}

function updatePdfPreviewFromCalc(fin, ctx = {}) {
  const {
    campaign = '', staffCount = 1, duration = '', serviceType = '', notes = '',
    clientName = 'Müşteri', clientPhone = '', clientAddress = '—', validity = '7',
    kdvLabelHaric = 'KDV', kdvLabelDahil = 'KDV',
  } = ctx;

  renderPdfLineRows('pdf-lines-body', fin.lineItems);

  const discRow = document.getElementById('pdf-discount-row');
  if (discRow) {
    if (fin.discountAmount > 0) {
      discRow.style.display = '';
      const dl = document.getElementById('pdf-discount-label');
      const dv = document.getElementById('pdf-discount');
      if (dl) dl.textContent = campaign ? `İndirim (Kampanya: ${campaign})` : 'İndirim';
      if (dv) dv.textContent = '−' + fmt(fin.discountAmount);
    } else discRow.style.display = 'none';
  }

  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('pdf-kdv-label', kdvMode === 'haric' ? kdvLabelHaric : kdvLabelDahil);
  setTxt('pdf-kdv', fmt(fin.kdvAmount));
  setTxt('pdf-subtotal', fmt(fin.subtotal));
  setTxt('pdf-total', fmt(fin.grandTotal));
  setTxt('pdf-payment-method', document.getElementById('paymentMethod')?.value || '');
  setTxt('pdf-deposit-pct', fin.depositPct);
  setTxt('pdf-deposit', fmt(fin.depositAmount));
  setTxt('pdf-remaining', fmt(fin.remaining));

  const validityDays = parseInt(validity, 10) || 0;
  setTxt('pdf-validity-inline', validityDays + ' gün');
  const untilEl = document.getElementById('pdf-validity-until');
  if (untilEl) {
    const until = new Date();
    until.setDate(until.getDate() + validityDays);
    untilEl.textContent = until.toLocaleDateString('tr-TR');
  }

  const customFooter = companySettings?.pdfTexts?.quoteFooter?.trim();
  setTxt('pdf-footer', customFooter
    ? customFooter.replace(/\{validity\}/gi, validity).replace(/\{company\}/gi, companySettings?.companyName || 'Zümrüt Vadi Temizlik')
    : `Bu teklif düzenleme tarihinden itibaren ${validity} gün geçerlidir. ${companySettings?.companyName || 'Zümrüt Vadi Temizlik'} olarak, sunduğumuz her hizmette radikal fiyat şeffaflığı ve üst düzey operasyonel kalite taahhüdümüzü koruyoruz.`);

  setTxt('pdf-client', clientName);
  setTxt('pdf-address', clientAddress);
  setTxt('pdf-sig-client', clientName);

  const phoneRow = document.getElementById('pdf-phone-row');
  if (phoneRow) {
    if (clientPhone) {
      phoneRow.style.display = '';
      setTxt('pdf-phone', clientPhone);
    } else phoneRow.style.display = 'none';
  }

  const scope = document.getElementById('pdf-scope');
  if (scope) scope.innerHTML = buildScopeHtml(clientAddress, serviceType, staffCount, duration);
  updatePdfPeriodicBlock();

  const notesSection = document.getElementById('pdf-notes-section');
  if (notesSection) {
    if (notes) {
      notesSection.style.display = '';
      setTxt('pdf-notes', notes);
    } else {
      notesSection.style.display = 'none';
      setTxt('pdf-notes', '');
    }
  }

  setTxt('pdf-quote-no', getDisplayQuoteNo());
  applyPdfBrandTexts();
}

function updatePdfPeriodicBlock() {
  const box = document.getElementById('pdf-periodic');
  if (!box) return;
  if (engagementType !== 'periodic') {
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }
  const periodMap = { weekly: 'Haftalık', biweekly: 'İki haftada bir', monthly: 'Aylık' };
  const period = periodMap[document.getElementById('periodType')?.value] || 'Periyodik';
  const months = document.getElementById('contractMonths')?.value || '6';
  const pricing = document.getElementById('pricingMode')?.value === 'monthly-package' ? 'Aylık paket' : 'Ziyaret başına';
  box.style.display = 'flex';
  box.innerHTML = `
    <span class="pdf-chip">${escapeHtml(period)}</span>
    <span class="pdf-chip">${escapeHtml(months)} ay anlaşma</span>
    <span class="pdf-chip">${escapeHtml(pricing)}</span>
  `;
}

function applyPdfBrandTexts() {
  const slogan = companySettings?.slogan || document.getElementById('setSlogan')?.value || 'Şeffaf Operasyonel Fiyatlandırma Sistemi';
  const ribbon = companySettings?.pdfTexts?.ribbon || document.getElementById('setPdfRibbon')?.value || 'Premium Hizmet';
  const sloganEl = document.getElementById('pdfBannerSlogan');
  if (sloganEl) sloganEl.textContent = slogan;
  const ribbonEl = document.getElementById('pdfRibbon');
  if (ribbonEl) ribbonEl.textContent = ribbon;
  const invSlogan = document.getElementById('invBannerSlogan');
  if (invSlogan) invSlogan.textContent = slogan || 'Resmi Fatura Belgesi';
}

function findPdfSliceEnd(canvas, idealEnd, searchWindow = 80) {
  if (idealEnd >= canvas.height) return canvas.height;
  try {
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const start = Math.max(0, idealEnd - searchWindow);
    let best = idealEnd;
    let bestScore = -1;
    for (let y = idealEnd; y >= start; y -= 2) {
      const row = ctx.getImageData(0, y, canvas.width, 1).data;
      let white = 0;
      for (let i = 0; i < row.length; i += 16) {
        if (row[i] > 245 && row[i + 1] > 245 && row[i + 2] > 245) white++;
      }
      if (white > bestScore) {
        bestScore = white;
        best = y;
      }
    }
    return Math.max(idealEnd - searchWindow, Math.min(canvas.height, best + 1));
  } catch (_) {
    return idealEnd;
  }
}

function buildMultiPagePdf(canvas, pdf) {
  const pdfWidth = pdf.internal.pageSize.getWidth();
  const pdfHeight = pdf.internal.pageSize.getHeight();
  const marginBottom = 10;
  const usableHeight = pdfHeight - marginBottom;
  const imgWidth = canvas.width;
  const imgHeight = canvas.height;
  const pageHeightPx = Math.floor((imgWidth * usableHeight) / pdfWidth);
  let position = 0;
  let pageIndex = 0;
  const slices = [];

  while (position < imgHeight) {
    const idealEnd = Math.min(position + pageHeightPx, imgHeight);
    const end = idealEnd < imgHeight ? findPdfSliceEnd(canvas, idealEnd) : idealEnd;
    const sliceHeight = Math.max(1, end - position);
    slices.push({ position, sliceHeight });
    position = end;
    pageIndex++;
    if (pageIndex > 40) break;
  }

  const totalPages = slices.length;
  slices.forEach((slice, idx) => {
    if (idx > 0) pdf.addPage();
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = imgWidth;
    sliceCanvas.height = slice.sliceHeight;
    const ctx = sliceCanvas.getContext('2d');
    ctx.fillStyle = '#fbfaf6';
    ctx.fillRect(0, 0, imgWidth, slice.sliceHeight);
    ctx.drawImage(canvas, 0, slice.position, imgWidth, slice.sliceHeight, 0, 0, imgWidth, slice.sliceHeight);
    // JPEG: WhatsApp / iOS paylaşım için daha küçük dosya (PNG şişirir)
    const imgData = sliceCanvas.toDataURL('image/jpeg', 0.92);
    const drawH = (slice.sliceHeight * pdfWidth) / imgWidth;
    pdf.addImage(imgData, 'JPEG', 0, 0, pdfWidth, drawH);
    pdf.setFontSize(8);
    pdf.setTextColor(140);
    pdf.text(`Sayfa ${idx + 1} / ${totalPages}`, pdfWidth / 2, pdfHeight - 5, { align: 'center' });
  });
}

function withPdfCaptureLayout(elementId, run) {
  const el = document.getElementById(elementId);
  if (!el) throw new Error('PDF önizleme bulunamadı');
  const section = document.getElementById('quotePdfSection');
  const restores = [];
  const forceStyle = (node, styles) => {
    if (!node) return;
    const prev = {};
    Object.keys(styles).forEach((key) => {
      prev[key] = node.style[key];
      node.style[key] = styles[key];
    });
    restores.push(() => {
      Object.keys(prev).forEach((key) => {
        node.style[key] = prev[key];
      });
    });
  };

  document.body.classList.add('pdf-capturing');
  // Mobil CSS A4’ü bozmasın: sabit 794px genişlikte, ekran dışında yakala
  forceStyle(section, {
    display: 'block',
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '794px',
    maxWidth: '794px',
    margin: '0',
    padding: '0',
    overflow: 'visible',
    zIndex: '-1',
    opacity: '1',
    pointerEvents: 'none',
    visibility: 'visible',
  });
  forceStyle(el, {
    width: '794px',
    maxWidth: '794px',
    minWidth: '794px',
    transform: 'none',
    margin: '0',
    boxShadow: 'none',
  });

  return Promise.resolve()
    .then(run)
    .finally(() => {
      while (restores.length) restores.pop()();
      document.body.classList.remove('pdf-capturing');
    });
}

async function canvasFromElement(elementId) {
  await ensurePdfLibs();
  return withPdfCaptureLayout(elementId, async () => {
    // Layout settle
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const el = document.getElementById(elementId);
    const canvas = await html2canvas(el, {
      scale: 2,
      useCORS: true,
      backgroundColor: '#fbfaf6',
      logging: false,
      allowTaint: true,
      width: 794,
      windowWidth: 794,
      onclone: (clonedDoc) => {
        clonedDoc.body?.classList?.add('pdf-capturing');
        const clonedSection = clonedDoc.getElementById('quotePdfSection');
        if (clonedSection) {
          clonedSection.style.display = 'block';
          clonedSection.style.position = 'static';
          clonedSection.style.left = 'auto';
          clonedSection.style.width = '794px';
          clonedSection.style.maxWidth = '794px';
          clonedSection.style.opacity = '1';
          clonedSection.style.visibility = 'visible';
          clonedSection.style.overflow = 'visible';
        }
        const cloned = clonedDoc.getElementById(elementId);
        if (cloned) {
          cloned.style.color = '#161616';
          cloned.classList.remove('inv-live-preview');
          cloned.style.transform = 'none';
          cloned.style.marginBottom = '0';
          cloned.style.width = '794px';
          cloned.style.maxWidth = '794px';
          cloned.style.minWidth = '794px';
        }
        // Mobil `table { display:block }` PDF kalemlerini bozmasın
        clonedDoc.querySelectorAll('.pdf-table').forEach((table) => {
          table.style.display = 'table';
          table.style.width = '100%';
          table.style.tableLayout = 'fixed';
          table.style.borderCollapse = 'collapse';
        });
        clonedDoc.querySelectorAll('.pdf-table thead').forEach((el) => {
          el.style.display = 'table-header-group';
        });
        clonedDoc.querySelectorAll('.pdf-table tbody').forEach((el) => {
          el.style.display = 'table-row-group';
        });
        clonedDoc.querySelectorAll('.pdf-table tr').forEach((el) => {
          el.style.display = 'table-row';
        });
        clonedDoc.querySelectorAll('.pdf-table th, .pdf-table td').forEach((el) => {
          el.style.display = 'table-cell';
          el.style.float = 'none';
        });
        clonedDoc.querySelectorAll('.pdf-table th:first-child, .pdf-table td:first-child').forEach((el) => {
          el.style.width = '72%';
          el.style.textAlign = 'left';
          el.style.whiteSpace = 'normal';
        });
        clonedDoc.querySelectorAll('.pdf-table th:last-child, .pdf-table td:last-child').forEach((el) => {
          el.style.width = '28%';
          el.style.textAlign = 'right';
          el.style.whiteSpace = 'nowrap';
        });
      },
    });
    return canvas;
  });
}

async function renderPdfToFile(options = {}) {
  const { elementId = 'pdfPreview', saveToHistory = true, filenamePrefix = 'Teklif', filenameParts = {} } = options;
  await ensurePdfLibs();
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF) throw new Error('jsPDF yüklenemedi');

  try {
    // PDF üretmeden önce bekleyen önizleme flush
    if (typeof updatePdfPreviewDebounced.flush === 'function') updatePdfPreviewDebounced.flush();

    const canvas = await canvasFromElement(elementId);
    if (!canvas || canvas.width < 100 || canvas.height < 100) {
      throw new Error('PDF önizleme boş yakalandı');
    }
    const pdf = new jsPDF('p', 'mm', 'a4');
    buildMultiPagePdf(canvas, pdf);

    const clientName = filenameParts.clientName || document.getElementById('clientName')?.value.trim() || 'teklif';
    const docNo = filenameParts.docNo || getDisplayQuoteNo();
    const filename = `${filenamePrefix}_${docNo}_${clientName}_${new Date().toLocaleDateString('tr-TR').replace(/\./g, '-')}.pdf`;
    const base64Data = arrayBufferToBase64(pdf.output('arraybuffer'));
    const result = await invoke('save-pdf', base64Data, filename);

    if (result.success && saveToHistory) {
      return { ...result, saveResult: await saveQuoteToHistory() };
    }
    return result;
  } catch (err) {
    throw err;
  }
}

function setPdfBusy(busy) {
  const buttons = [
    document.querySelector('#tab-create .generate-btn'),
    document.getElementById('mobilePdfBtn'),
  ].filter(Boolean);
  buttons.forEach((btn) => {
    if (!btn.dataset.idleLabel) {
      btn.dataset.idleLabel = (btn.textContent || '').trim() || '⚡ PDF Oluştur & Paylaş';
    }
    btn.disabled = !!busy;
    btn.textContent = busy ? '⏳ PDF hazırlanıyor...' : btn.dataset.idleLabel;
    btn.classList.toggle('is-busy', !!busy);
  });
}

async function markQuoteAsSent(quoteId) {
  const q = allQuotes.find((x) => String(x.id) === String(quoteId));
  if (!q) return false;
  const locked = ['Onaylandı', 'Reddedildi'].includes(String(q.status || ''));
  if (!locked) {
    q.status = 'Gönderildi';
    if (String(editingQuoteId) === String(quoteId)) {
      const statusEl = document.getElementById('quoteStatus');
      if (statusEl) statusEl.value = 'Gönderildi';
    }
  }
  q.sentAt = new Date().toISOString();
  q.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-quote', {
    ...q,
    status: q.status,
    sentAt: q.sentAt,
    updatedAt: q.updatedAt,
  });
  window.ZVNotifications?.scheduleSyncSoon?.(400);
  return true;
}

async function generatePDF() {
  setPdfBusy(true);
  try {
    document.getElementById('quoteStatus').value = 'PDF Hazır';
    const result = await renderPdfToFile({ saveToHistory: true });
    if (result.success) {
      const savedMsg = result.saveResult?.updated
        ? 'PDF kaydedildi, teklif güncellendi'
        : 'PDF kaydedildi, teklif oluşturuldu';
      if (result.cancelled) {
        showToast(`✅ ${savedMsg}. Paylaşım iptal edildi.`);
      } else if (result.shared) {
        if (editingQuoteId) await markQuoteAsSent(editingQuoteId);
        showToast(`✅ ${savedMsg} · Gönderildi`);
      } else if (result.downloaded) {
        showToast(`✅ ${savedMsg} · PDF indirildi`);
      } else {
        showToast(`✅ ${savedMsg}`);
      }
      await saveCurrentCustomerSilent();
      calc();
      updateEditingBanner();
      await loadQuotes();
      renderDashboard();
      window.ZVEnhance?.markSynced?.();
      window.ZVEnhance?.renderCollectionsCard?.();
    } else {
      showToast('❌ PDF kaydedilemedi' + (result.error ? `: ${result.error}` : ''));
    }
  } catch (error) {
    showToast('❌ PDF oluşturulamadı: ' + error.message);
  }
  setPdfBusy(false);
}

async function shareLastPdf() {
  const result = await invoke('share-last-pdf');
  if (result.success) {
    if (result.cancelled) showToast('Paylaşım iptal edildi');
    else if (result.shared) showToast('✅ Paylaşım açıldı');
    else if (result.downloaded) showToast('✅ PDF indirildi');
    else showToast('✅ PDF hazır');
  } else {
    showToast('❌ ' + (result.error || 'PDF paylaşılamadı'));
  }
  return result;
}

async function saveCurrentCustomerSilent() {
  const name = document.getElementById('clientName').value.trim();
  if (!name) return;
  const phone = document.getElementById('clientPhone').value.trim();
  const existing = allCustomers.find(c =>
    customerMatchesName(c, name) && (!phone || c.phone === phone || c.phone2 === phone)
  );
  const customer = {
    id: existing?.id || Date.now(),
    name,
    contactPerson: existing?.contactPerson || '',
    phone: phone || existing?.phone || '—',
    phone2: existing?.phone2 || '',
    email: existing?.email || '',
    address: document.getElementById('clientAddress').value.trim() || existing?.address || '—',
    taxOffice: existing?.taxOffice || '',
    taxNo: existing?.taxNo || '',
    segment: existing?.segment || '',
    tags: customerTags(existing || {}),
    notes: existing?.notes || '',
    lastContact: new Date().toLocaleDateString('tr-TR'),
    lastCallAt: existing?.lastCallAt || null,
    favorite: !!existing?.favorite,
    archived: !!existing?.archived,
    createdAt: existing?.createdAt || new Date().toLocaleDateString('tr-TR'),
    updatedAt: new Date().toLocaleDateString('tr-TR'),
  };
  await invoke('save-customer', customer);
  await loadCustomers();
}

async function exportQuotePdf(quoteId) {
  const quote = allQuotes.find(q => String(q.id) === String(quoteId));
  if (!quote) return;
  const snapshot = getFormSnapshot();
  let sharedOk = false;
  try {
    populateFormFromQuote(quote);
    updateEditingBanner();
    const result = await renderPdfToFile({ saveToHistory: false });
    if (!result.success) {
      showToast('❌ PDF kaydedilemedi' + (result.error ? `: ${result.error}` : ''));
    } else if (result.cancelled) {
      showToast(`✅ ${quote.quoteNo} PDF hazır · paylaşım iptal`);
    } else if (result.shared) {
      await markQuoteAsSent(quote.id);
      sharedOk = true;
      showToast(`✅ ${quote.quoteNo} · Gönderildi`);
      await loadQuotes();
      renderHistory();
      renderDashboard();
    } else if (result.downloaded) {
      showToast(`✅ ${quote.quoteNo} PDF indirildi`);
    } else {
      showToast(`✅ ${quote.quoteNo} PDF hazır`);
    }
  } catch (error) {
    showToast('❌ PDF oluşturulamadı: ' + error.message);
  } finally {
    if (sharedOk && String(snapshot.editingQuoteId) === String(quoteId)) {
      const fresh = allQuotes.find((x) => String(x.id) === String(quoteId));
      if (fresh?.status) snapshot.quoteStatus = fresh.status;
    }
    restoreFormSnapshot(snapshot);
  }
}

async function saveQuoteToHistory() {
  const isUpdate = editingQuoteId !== null;
  const quoteNo = isUpdate ? editingQuoteNo : getDisplayQuoteNo();
  const quoteId = isUpdate ? editingQuoteId : Date.now();
  collectLineItemsFromDom();
  const legacy = legacyTotalsFromItems(lineItems);
  const prev = isUpdate ? allQuotes.find(q => String(q.id) === String(quoteId)) : null;

  const quoteData = {
    id: quoteId,
    quoteNo,
    clientName: document.getElementById('clientName').value.trim() || '—',
    clientPhone: document.getElementById('clientPhone').value.trim() || '—',
    clientAddress: document.getElementById('clientAddress').value.trim() || '—',
    serviceType: document.getElementById('serviceType').value,
    staffCount: document.getElementById('staffCount').value,
    duration: document.getElementById('duration').value,
    engagementType,
    periodType: document.getElementById('periodType')?.value || 'monthly',
    contractMonths: document.getElementById('contractMonths')?.value || '6',
    pricingMode: document.getElementById('pricingMode')?.value || 'per-visit',
    lineItems: JSON.parse(JSON.stringify(lineItems)),
    labor: legacy.labor,
    material: legacy.material,
    operation: legacy.operation,
    discountType,
    discountVal: document.getElementById('discountVal').value,
    campaignCode: document.getElementById('campaignCode').value,
    kdvMode,
    depositPct: document.getElementById('depositPct').value,
    paymentMethod: document.getElementById('paymentMethod').value,
    validity: document.getElementById('validity').value,
    serviceNotes: document.getElementById('serviceNotes').value,
    total: document.getElementById('grandTotal').textContent,
    date: isUpdate ? (editingQuoteDate || new Date().toLocaleDateString('tr-TR')) : new Date().toLocaleDateString('tr-TR'),
    updatedAt: new Date().toLocaleDateString('tr-TR'),
    status: document.getElementById('quoteStatus').value || 'PDF Hazır',
    depositPaid: !!document.getElementById('depositPaidToggle')?.checked,
    balancePaid: !!document.getElementById('balancePaidToggle')?.checked,
    depositPaidAt: document.getElementById('depositPaidToggle')?.checked
      ? (prev?.depositPaid ? prev.depositPaidAt : new Date().toISOString())
      : null,
    balancePaidAt: document.getElementById('balancePaidToggle')?.checked
      ? (prev?.balancePaid ? prev.balancePaidAt : new Date().toISOString())
      : null,
    sentAt: prev?.sentAt || null,
    approvedAt: prev?.approvedAt || null,
    favorite: !!prev?.favorite,
    tags: Array.isArray(prev?.tags) ? prev.tags : (prev?.tags ? [prev.tags] : []),
    historyNote: prev?.historyNote || '',
    archived: !!prev?.archived,
  };

  if (quoteData.status === 'Onaylandı' && prev?.status !== 'Onaylandı' && !quoteData.approvedAt) {
    quoteData.approvedAt = new Date().toISOString();
  }
  if (quoteData.status === 'Gönderildi' && !quoteData.sentAt) {
    quoteData.sentAt = new Date().toISOString();
  }

  const result = await invoke('save-quote', quoteData);
  if (!isUpdate) {
    editingQuoteId = quoteId;
    editingQuoteNo = quoteNo;
    editingQuoteDate = quoteData.date;
    quoteCounter++;
  }
  try {
    const idx = allQuotes.findIndex((q) => String(q.id) === String(quoteId));
    if (idx >= 0) allQuotes[idx] = { ...allQuotes[idx], ...quoteData };
    else allQuotes.unshift(quoteData);
    window.ZVNotifications?.scheduleSyncSoon?.(500);
    window.ZVEnhance?.markSynced?.();
    window.ZVEnhance?.renderCollectionsCard?.();
  } catch (_) {
    /* ignore */
  }
  return result;
}

/* —— Fatura modülü kaldırıldı (stub) —— */
const INVOICE_STATUSES = [];
const INVOICE_STATUS_LABEL = {};
let invoiceManualMode = false;
let editingInvoiceId = null;
let invoiceView = 'table';
let invoiceGroupByCustomer = false;
let invoicePage = 1;
let invoicePageSize = 25;
let invoiceSelectedIds = new Set();

function invoiceTags() { return []; }
function invoicePayments() { return []; }
function getInvoiceTotal() { return 0; }
function getInvoicePaid() { return 0; }
function getInvoiceBalance() { return 0; }
function getInvoiceDueDate() { return null; }
function isInvoiceOverdue() { return false; }
function isInvoiceDueSoon() { return false; }
function deriveInvoiceStatus() { return 'Bekliyor'; }
function syncInvoiceDerived() {}
function invoiceStatusSlug() { return 'bekliyor'; }
function populateInvoiceQuoteSelect() {}
function updateInvoiceServiceFilter() {}
function buildManualQuoteSource() { return null; }
function getInvoiceFormSource() { return null; }
function onInvoiceFilterChange() {}
function onInvoiceFormChange() {}
function previewManualInvoice() {}
function previewInvoiceFromQuote() {}
function refreshInvoiceSummaryAndPreview() {}
function updateInvoicePreview() {}
function scrollToInvoiceCreate() {}
function invoiceUiRemoved() { return true; }
function startManualInvoice() { showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın'); }
function toggleManualMode() {}
function cancelInvoiceEdit() {}
function goToInvoiceQuote() {}
function goToInvoiceCustomer() {}
async function generateInvoicePDF() { showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın'); }
async function exportInvoicePdf() { showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın'); }
async function loadInvoices() { allInvoices = []; }
function getInvoicePeriodRange() { return null; }
function getFilteredInvoices() { return []; }
function sortInvoiceList(list) { return list; }
function sortInvoicesBy() {}
function onInvoicePeriodChange() {}
function onInvoicePageSizeChange() {}
function invoicePageChange() {}
function clearInvoiceFilters() {}
function setInvoiceView() {}
function toggleInvoiceGroup() {}
function updateInvoiceSummary() {}
function updateInvoiceBulkBar() {}
function getInvoicePageQuotes() { return []; }
function updateInvoicePager() {}
function toggleSelectAllInvoices() {}
function clearInvoiceSelection() {}
function createInvoiceStatusCell() { return document.createElement('div'); }
function createInvoiceActions() { return document.createElement('div'); }
function renderInvoiceList() {}
function renderInvoiceTable() {}
function renderInvoiceTableBody() {}
function renderInvoiceCards() {}
function openInvoiceDetail() { showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın'); }
function closeInvoiceDetail() {}
function openPaymentModal() { showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın'); }
function closePaymentModal() {}
async function savePayment() {}
async function deletePayment() {}
function editInvoice() { showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın'); }
async function updateInvoiceStatus() {}
async function toggleInvoiceFavorite() {}
async function toggleInvoiceArchive() {}
async function deleteInvoice() {}
async function bulkInvoiceStatus() {}
async function bulkInvoiceArchive() {}
async function bulkInvoiceDelete() {}
async function exportInvoiceCsv() { showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın'); }
async function exportInvoiceListPdf() { showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın'); }
async function exportMonthlyCollection() { showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın'); }


const REVENUE_STATUSES = ['Onaylandı'];
const POTENTIAL_STATUSES = ['PDF Hazır', 'Gönderildi'];

const DEFAULT_DASHBOARD = {
  modules: {
    comparison: true,
    kpis: true,
    alerts: true,
    status: true,
    services: true,
    schedule: true,
    profit: true,
    monthly: true,
    customers: true,
    recent: true,
  },
  kpis: {
    periodQuotes: true,
    periodRevenue: true,
    periodExpenses: true,
    periodNetProfit: true,
    avgMargin: true,
    approvalRate: true,
    avgQuote: true,
    activeCustomers: true,
    rejected: true,
    periodic: true,
  },
};

let lastDashSnapshot = null;

function getDashboardPrefs() {
  const base = JSON.parse(JSON.stringify(DEFAULT_DASHBOARD));
  const saved = companySettings?.dashboard;
  if (!saved) return base;
  return {
    modules: { ...base.modules, ...(saved.modules || {}) },
    kpis: { ...base.kpis, ...(saved.kpis || {}) },
  };
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function endOfDay(d) {
  const x = new Date(d);
  x.setHours(23, 59, 59, 999);
  return x;
}

function getPeriodRanges(key) {
  const now = new Date();
  const today = startOfDay(now);
  let from, to, prevFrom, prevTo;

  if (key === 'today') {
    from = today; to = endOfDay(now);
    prevFrom = startOfDay(new Date(today.getTime() - 86400000));
    prevTo = endOfDay(new Date(today.getTime() - 86400000));
  } else if (key === 'week') {
    const day = today.getDay() || 7;
    from = new Date(today); from.setDate(today.getDate() - day + 1);
    to = endOfDay(now);
    prevTo = endOfDay(new Date(from.getTime() - 86400000));
    prevFrom = startOfDay(new Date(prevTo)); prevFrom.setDate(prevFrom.getDate() - 6);
  } else if (key === 'month') {
    from = new Date(now.getFullYear(), now.getMonth(), 1);
    to = endOfDay(now);
    prevFrom = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    prevTo = endOfDay(new Date(now.getFullYear(), now.getMonth(), 0));
  } else if (key === 'lastMonth') {
    from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    to = endOfDay(new Date(now.getFullYear(), now.getMonth(), 0));
    prevFrom = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    prevTo = endOfDay(new Date(now.getFullYear(), now.getMonth() - 1, 0));
  } else if (key === 'last3') {
    from = new Date(now.getFullYear(), now.getMonth() - 2, 1);
    to = endOfDay(now);
    prevFrom = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    prevTo = endOfDay(new Date(now.getFullYear(), now.getMonth() - 2, 0));
  } else if (key === 'last6') {
    from = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    to = endOfDay(now);
    prevFrom = new Date(now.getFullYear(), now.getMonth() - 11, 1);
    prevTo = endOfDay(new Date(now.getFullYear(), now.getMonth() - 5, 0));
  } else if (key === 'year') {
    from = new Date(now.getFullYear(), 0, 1);
    to = endOfDay(now);
    prevFrom = new Date(now.getFullYear() - 1, 0, 1);
    prevTo = endOfDay(new Date(now.getFullYear() - 1, 11, 31));
  } else if (key === 'custom') {
    const f = document.getElementById('dashFrom')?.value;
    const t = document.getElementById('dashTo')?.value;
    from = f ? startOfDay(new Date(f)) : new Date(now.getFullYear(), now.getMonth(), 1);
    to = t ? endOfDay(new Date(t)) : endOfDay(now);
    const span = to - from;
    prevTo = endOfDay(new Date(from.getTime() - 86400000));
    prevFrom = startOfDay(new Date(prevTo.getTime() - span));
  } else {
    from = new Date(now.getFullYear(), now.getMonth(), 1);
    to = endOfDay(now);
    prevFrom = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    prevTo = endOfDay(new Date(now.getFullYear(), now.getMonth(), 0));
  }
  return { from, to, prevFrom, prevTo };
}

function onDashPeriodChange() {
  const isCustom = document.getElementById('dashPeriod').value === 'custom';
  document.getElementById('dashCustomDates').style.display = isCustom ? '' : 'none';
  renderDashboard();
}

function quoteInRange(q, from, to) {
  const d = parseTurkishDate(q.date);
  if (!d) return false;
  return d >= from && d <= to;
}

function invoiceInRange(inv, from, to) {
  const d = parseTurkishDate(inv.date);
  if (!d) return false;
  return d >= from && d <= to;
}

function filterDashQuotes(from, to) {
  const service = document.getElementById('dashServiceFilter')?.value || '';
  const status = document.getElementById('dashStatusFilter')?.value || '';
  return allQuotes.filter(q => {
    if (q.archived) return false;
    if (!quoteInRange(q, from, to)) return false;
    if (service && q.serviceType !== service) return false;
    if (status && (q.status || 'PDF Hazır') !== status) return false;
    return true;
  });
}

function calcQuoteMetrics(quotes) {
  const total = quotes.length;
  const approved = quotes.filter(q => q.status === 'Onaylandı').length;
  const rejected = quotes.filter(q => q.status === 'Reddedildi').length;
  const revenueQuotes = quotes.filter(q => REVENUE_STATUSES.includes(q.status || ''));
  const revenue = revenueQuotes.reduce((s, q) => s + parseMoney(q.total), 0);
  const approvalRate = total ? (approved / total) * 100 : 0;
  const avgQuote = total ? quotes.reduce((s, q) => s + parseMoney(q.total), 0) / total : 0;
  const periodic = quotes.filter(q => q.engagementType === 'periodic').length;
  const activeCustomers = new Set(quotes.map(q => (q.clientName || '').trim().toLowerCase()).filter(Boolean)).size;
  const balanceCustomers = allCustomers.filter(c => !c.archived && getCustomerStats(c).balance > 0).length;
  return { total, approved, rejected, revenue, approvalRate, avgQuote, periodic, activeCustomers, balanceCustomers, revenueQuotes };
}

function pctChange(current, previous) {
  if (previous === 0) return current === 0 ? 0 : 100;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function formatDelta(value, suffix = '') {
  const sign = value > 0 ? '+' : '';
  const cls = value > 0 ? 'delta-up' : value < 0 ? 'delta-down' : 'delta-flat';
  return { text: `${sign}${value.toFixed(0)}${suffix}`, cls };
}

function applyDashVisibility(prefs) {
  const map = {
    comparison: 'dashComparisonModule',
    alerts: 'dashAlertsModule',
    status: 'dashStatusModule',
    services: 'dashServiceModule',
    schedule: 'dashScheduleModule',
    profit: 'dashProfitModule',
    monthly: 'dashMonthlyModule',
    customers: 'dashCustomerModule',
    recent: 'dashRecentModule',
  };
  Object.entries(map).forEach(([key, id]) => {
    const el = document.getElementById(id);
    if (el) el.style.display = prefs.modules[key] ? '' : 'none';
  });
  const kpiGrid = document.getElementById('statsGrid');
  if (kpiGrid) kpiGrid.style.display = prefs.modules.kpis ? '' : 'none';
}

function renderDashKpis(metrics, invoiceMetrics, prefs, profitMetrics) {
  const grid = document.getElementById('statsGrid');
  if (!grid) return;
  grid.innerHTML = '';
  const pm = profitMetrics || { expense: 0, net: metrics.revenue, margin: null };

  const cards = [
    { key: 'periodQuotes', label: 'Dönem Teklif', value: String(metrics.total), cls: '' },
    { key: 'periodRevenue', label: 'Dönem Ciro', value: fmtShort(metrics.revenue), cls: 'accent' },
    { key: 'periodExpenses', label: 'Dönem Gider', value: fmtShort(pm.expense), cls: '' },
    { key: 'periodNetProfit', label: 'Net Kâr', value: fmtShort(pm.net), cls: pm.net >= 0 ? 'accent' : '' },
    { key: 'avgMargin', label: 'Ort. Marj', value: pm.margin == null ? '—' : `%${pm.margin.toFixed(0)}`, cls: 'gold' },
    { key: 'approvalRate', label: 'Onay Oranı', value: `%${metrics.approvalRate.toFixed(0)}`, cls: 'gold' },
    { key: 'avgQuote', label: 'Ort. Teklif', value: fmtShort(metrics.avgQuote), cls: '' },
    { key: 'activeCustomers', label: 'Aktif Müşteri', value: String(metrics.activeCustomers), cls: '' },
    { key: 'rejected', label: 'Reddedilen', value: String(metrics.rejected), cls: '' },
    { key: 'periodic', label: 'Periyodik Anlaşma', value: String(metrics.periodic), cls: '' },
  ];

  cards.filter(c => prefs.kpis[c.key] !== false).forEach(c => {
    const div = document.createElement('div');
    div.className = 'stat-card' + (c.cls ? ' ' + c.cls : '');
    div.innerHTML = `<div class="stat-label">${c.label}</div><div class="stat-value">${c.value}</div>`;
    grid.appendChild(div);
  });
}

function renderDashComparison(current, previous, range) {
  const q = formatDelta(pctChange(current.total, previous.total), '%');
  const r = formatDelta(pctChange(current.revenue, previous.revenue), '%');
  const a = formatDelta(pctChange(current.approvalRate, previous.approvalRate), ' puan');

  const elQ = document.getElementById('cmpQuotes');
  const elR = document.getElementById('cmpRevenue');
  const elA = document.getElementById('cmpApproval');
  elQ.textContent = q.text; elQ.className = q.cls;
  elR.textContent = r.text; elR.className = r.cls;
  elA.textContent = a.text; elA.className = a.cls;
  document.getElementById('dashRangeLabel').textContent =
    `${range.from.toLocaleDateString('tr-TR')} – ${range.to.toLocaleDateString('tr-TR')}`;
}

function renderDashAlerts(periodQuotes) {
  const box = document.getElementById('dashAlerts');
  if (!box) return;
  const alerts = [];

  const stuck = allQuotes.filter(q => q.status === 'Gönderildi').slice(0, 5);
  stuck.forEach(q => alerts.push({
    type: 'warn',
    text: `${q.quoteNo} · ${q.clientName} hâlâ “Gönderildi” durumunda`,
    action: () => openHistoryFiltered(q.status, ''),
  }));

  box.innerHTML = '';
  if (!alerts.length) {
    box.innerHTML = '<p class="chart-empty">Şu an dikkat gerektiren kayıt yok.</p>';
    return;
  }
  alerts.forEach(a => {
    const row = document.createElement('div');
    row.className = 'alert-row alert-' + a.type;
    const span = document.createElement('span');
    span.textContent = a.text;
    const btn = document.createElement('button');
    btn.className = 'mini-btn';
    btn.textContent = 'Aç';
    btn.addEventListener('click', a.action);
    row.appendChild(span);
    row.appendChild(btn);
    box.appendChild(row);
  });
}

function openHistoryFiltered(status, service) {
  document.getElementById('historyStatusFilter').value = status || '';
  document.getElementById('historyServiceFilter').value = service || '';
  document.getElementById('historySearch').value = '';
  const periodEl = document.getElementById('historyPeriod');
  if (periodEl) periodEl.value = 'all';
  const typeEl = document.getElementById('historyTypeFilter');
  if (typeEl) typeEl.value = '';
  const invEl = document.getElementById('historyInvoiceFilter');
  if (invEl) invEl.value = '';
  const extraEl = document.getElementById('historyExtraFilter');
  if (extraEl) extraEl.value = '';
  historyPage = 1;
  showTab('history', { target: document.querySelector('[data-tab="history"]') });
}

function renderBarChart(containerId, items, options = {}) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = '';
  if (!items.length) { container.innerHTML = '<p class="chart-empty">Veri yok</p>'; return; }
  const max = Math.max(...items.map(i => i.value), 1);

  items.forEach(item => {
    const row = document.createElement('div');
    row.className = 'chart-row' + (item.clickable ? ' chart-clickable' : '');
    const pct = Math.round((item.value / max) * 100);
    const extra = item.extra ? `<span class="chart-extra">${escapeHtml(item.extra)}</span>` : '';
    row.innerHTML = `
      <span class="chart-label">${escapeHtml(item.label)}</span>
      <div class="chart-bar-wrap"><div class="chart-bar" style="width:${pct}%"></div></div>
      <span class="chart-val">${item.display ?? item.value}</span>${extra}`;
    if (item.onClick) row.addEventListener('click', item.onClick);
    container.appendChild(row);
  });
}

function renderMonthlyChart(data) {
  const container = document.getElementById('monthlyChart');
  if (!container) return;
  container.innerHTML = '';
  const maxRev = Math.max(...data.map(d => d.revenue), 1);

  data.forEach(d => {
    const col = document.createElement('div');
    col.className = 'month-col';
    const revPct = Math.round((d.revenue / maxRev) * 100);
    col.innerHTML = `
      <div class="month-bar" style="height:${Math.max(revPct, 4)}%"></div>
      <div class="month-rev">${fmtShort(d.revenue)}</div>
      <div class="month-count">${d.quotes} teklif</div>
      <div class="month-label">${d.label}</div>`;
    container.appendChild(col);
  });
}

function renderDashCustomers(quotes) {
  const tbody = document.getElementById('dashCustomerBody');
  if (!tbody) return;
  const map = {};
  quotes.forEach(q => {
    const name = q.clientName || '—';
    if (!map[name]) map[name] = { name, count: 0, revenue: 0 };
    map[name].count += 1;
    if (REVENUE_STATUSES.includes(q.status || '')) map[name].revenue += parseMoney(q.total);
  });
  const rows = Object.values(map).sort((a, b) => b.revenue - a.revenue || b.count - a.count).slice(0, 8);
  tbody.innerHTML = '';
  if (!rows.length) {
    tbody.innerHTML = '<tr><td colspan="4" class="chart-empty">Veri yok</td></tr>';
    return;
  }
  rows.forEach(r => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td></td><td>${r.count}</td><td>${fmtShort(r.revenue)}</td>`;
    tr.children[0].textContent = r.name;
    const td = document.createElement('td');
    td.className = 'actions';
    const btn = document.createElement('button');
    btn.textContent = 'Teklif';
    btn.addEventListener('click', () => {
      document.getElementById('clientName').value = r.name === '—' ? '' : r.name;
      showTab('create', { target: document.querySelector('[data-tab="create"]') });
      calc();
    });
    td.appendChild(btn);
    tr.appendChild(td);
    tbody.appendChild(tr);
  });
}

function renderDashRecent() {
  const box = document.getElementById('dashRecent');
  if (!box) return;
  const events = [];
  allQuotes.slice(0, 12).forEach(q => {
    events.push({
      date: parseTurkishDate(q.date) || new Date(0),
      text: `Teklif ${q.quoteNo} · ${q.clientName} · ${q.total} · ${q.status || 'PDF Hazır'}`,
      kind: 'quote',
      open: () => loadQuote(q.id),
    });
  });
  events.sort((a, b) => b.date - a.date);
  box.innerHTML = '';
  events.slice(0, 10).forEach(e => {
    const row = document.createElement('div');
    row.className = 'recent-row recent-' + e.kind;
    const span = document.createElement('span');
    span.textContent = e.text;
    const btn = document.createElement('button');
    btn.className = 'mini-btn';
    btn.textContent = 'Aç';
    btn.addEventListener('click', e.open);
    row.appendChild(span);
    row.appendChild(btn);
    box.appendChild(row);
  });
  if (!events.length) box.innerHTML = '<p class="chart-empty">Henüz hareket yok</p>';
}

function updateDashServiceFilter() {
  const select = document.getElementById('dashServiceFilter');
  if (!select) return;
  const current = select.value;
  const services = [...new Set(allQuotes.map(q => q.serviceType).filter(Boolean))].sort();
  select.innerHTML = '<option value="">Tüm Hizmetler</option>';
  services.forEach(service => {
    const opt = document.createElement('option');
    opt.value = service;
    opt.textContent = service;
    select.appendChild(opt);
  });
  if (services.includes(current)) select.value = current;
}

function toggleDashCustomize() {
  const panel = document.getElementById('dashCustomize');
  const showing = panel.style.display !== 'none';
  panel.style.display = showing ? 'none' : 'block';
  if (!showing) renderDashCustomizeForm();
}

function renderDashCustomizeForm() {
  const prefs = getDashboardPrefs();
  const modBox = document.getElementById('dashModuleToggles');
  const kpiBox = document.getElementById('dashKpiToggles');
  const moduleLabels = {
    comparison: 'Dönem karşılaştırması',
    kpis: 'KPI kartları',
    alerts: 'Dikkat gerektirenler',
    status: 'Durum dağılımı',
    services: 'Hizmet analizi',
    schedule: 'Bu hafta işler',
    profit: 'Kârlılık özeti',
    monthly: 'Aylık trend',
    customers: 'Müşteri liderlik',
    recent: 'Son hareketler',
  };
  const kpiLabels = {
    periodQuotes: 'Dönem teklif',
    periodRevenue: 'Dönem ciro',
    periodExpenses: 'Dönem gider',
    periodNetProfit: 'Net kâr',
    avgMargin: 'Ort. marj',
    approvalRate: 'Onay oranı',
    avgQuote: 'Ort. teklif',
    activeCustomers: 'Aktif müşteri',
    rejected: 'Reddedilen',
    periodic: 'Periyodik',
  };

  modBox.innerHTML = '';
  Object.entries(moduleLabels).forEach(([key, label]) => {
    const id = 'mod-' + key;
    const wrap = document.createElement('label');
    wrap.className = 'dash-check';
    wrap.innerHTML = `<input type="checkbox" id="${id}" ${prefs.modules[key] ? 'checked' : ''}> ${label}`;
    modBox.appendChild(wrap);
  });

  kpiBox.innerHTML = '';
  Object.entries(kpiLabels).forEach(([key, label]) => {
    const id = 'kpi-' + key;
    const wrap = document.createElement('label');
    wrap.className = 'dash-check';
    wrap.innerHTML = `<input type="checkbox" id="${id}" ${prefs.kpis[key] !== false ? 'checked' : ''}> ${label}`;
    kpiBox.appendChild(wrap);
  });
}

async function saveDashPreferences() {
  const modules = {};
  const kpis = {};
  Object.keys(DEFAULT_DASHBOARD.modules).forEach(key => {
    const el = document.getElementById('mod-' + key);
    modules[key] = el ? el.checked : true;
  });
  Object.keys(DEFAULT_DASHBOARD.kpis).forEach(key => {
    const el = document.getElementById('kpi-' + key);
    kpis[key] = el ? el.checked : true;
  });

  companySettings = {
    ...(companySettings || {}),
    companyName: document.getElementById('setCompanyName').value || companySettings?.companyName || 'ZÜMRÜT VADİ TEMİZLİK',
    phone: document.getElementById('setPhone').value || companySettings?.phone || '',
    address: document.getElementById('setAddress').value || companySettings?.address || '',
    taxOffice: document.getElementById('setTaxOffice').value || companySettings?.taxOffice || '',
    taxNo: document.getElementById('setTaxNo').value || companySettings?.taxNo || '',
    email: document.getElementById('setEmail').value || companySettings?.email || '',
    iban: document.getElementById('setIban').value || companySettings?.iban || '',
    kdvRate: document.getElementById('setKdvRate').value || companySettings?.kdvRate || 20,
    dashboard: { modules, kpis },
  };
  await invoke('save-settings', companySettings);
  document.getElementById('dashCustomize').style.display = 'none';
  renderDashboard();
  showToast('✅ Panel görünümü kaydedildi');
}

function renderDashboard() {
  updateDashServiceFilter();
  const prefs = getDashboardPrefs();
  applyDashVisibility(prefs);

  const periodKey = document.getElementById('dashPeriod')?.value || 'month';
  const range = getPeriodRanges(periodKey);
  const periodQuotes = filterDashQuotes(range.from, range.to);
  const prevQuotes = filterDashQuotes(range.prevFrom, range.prevTo);
  const metrics = calcQuoteMetrics(periodQuotes);
  const prevMetrics = calcQuoteMetrics(prevQuotes);

  const invoiceMetrics = { pendingAmount: 0, paidAmount: 0, pendingCount: 0, paidCount: 0, conversion: 0 };

  lastDashSnapshot = {
    range, periodKey, metrics, prevMetrics, invoiceMetrics, periodQuotes,
    serviceFilter: document.getElementById('dashServiceFilter')?.value || '',
    statusFilter: document.getElementById('dashStatusFilter')?.value || '',
  };

  const confirmedQuotes = periodQuotes.filter(q => isQuoteConfirmed(q));
  const periodIds = new Set(confirmedQuotes.map(q => String(q.id)));
  const periodQuoteIdsAll = new Set(periodQuotes.map(q => String(q.id)));
  const periodExpenseTotal = allExpenses
    .filter(e => {
      const d = parseIsoDateLocal(e.date) || parseTurkishDate(e.date);
      if (d && !isNaN(d.getTime())) return d >= range.from && d <= range.to;
      return periodQuoteIdsAll.has(String(e.quoteId)) || periodIds.has(String(e.quoteId));
    })
    .reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
  const overheadTotal = getOverheadTotalForRange(range.from, range.to);
  const periodNet = metrics.revenue - periodExpenseTotal - overheadTotal;
  let marginSum = 0;
  let marginN = 0;
  confirmedQuotes.forEach(q => {
    const p = getQuoteProfit(q);
    if (p.revenue > 0) { marginSum += p.pct; marginN += 1; }
  });
  const potentialTotal = periodQuotes
    .filter(q => isQuotePotential(q))
    .reduce((s, q) => s + parseMoney(q.total), 0);
  const profitMetrics = {
    expense: periodExpenseTotal,
    overhead: overheadTotal,
    net: periodNet,
    potential: potentialTotal,
    margin: marginN ? marginSum / marginN : null,
    jobsWithExp: confirmedQuotes.filter(q => getExpensesForQuote(q.id).length > 0).length,
  };

  renderDashComparison(metrics, prevMetrics, range);
  renderDashKpis(metrics, invoiceMetrics, prefs, profitMetrics);
  renderDashAlerts(periodQuotes);

  renderBarChart('statusChart', QUOTE_STATUSES.map(s => {
    const value = periodQuotes.filter(q => (q.status || 'PDF Hazır') === s).length;
    return {
      label: s,
      value,
      display: `${value} (${metrics.total ? Math.round(value / metrics.total * 100) : 0}%)`,
      clickable: true,
      onClick: () => openHistoryFiltered(s, document.getElementById('dashServiceFilter').value),
    };
  }));

  const serviceMap = {};
  periodQuotes.forEach(q => {
    const key = q.serviceType || '—';
    if (!serviceMap[key]) serviceMap[key] = { count: 0, revenue: 0 };
    serviceMap[key].count += 1;
    if (REVENUE_STATUSES.includes(q.status || '')) serviceMap[key].revenue += parseMoney(q.total);
  });
  const topServices = Object.entries(serviceMap)
    .sort((a, b) => b[1].revenue - a[1].revenue || b[1].count - a[1].count)
    .slice(0, 6)
    .map(([label, v]) => ({
      label,
      value: v.count,
      display: String(v.count),
      extra: fmtShort(v.revenue),
      clickable: true,
      onClick: () => openHistoryFiltered(document.getElementById('dashStatusFilter').value, label),
    }));
  renderBarChart('serviceChart', topServices);

  const profitBox = document.getElementById('dashProfitSummary');
  if (profitBox) {
    profitBox.innerHTML = `
      <div class="inv-sum-row"><span>Onaylı gelir</span><b>${fmtShort(metrics.revenue)}</b></div>
      <div class="inv-sum-row"><span>Potansiyel</span><b>${fmtShort(profitMetrics.potential || 0)}</b></div>
      <div class="inv-sum-row"><span>İş giderleri</span><b>${fmtShort(profitMetrics.expense)}</b></div>
      <div class="inv-sum-row"><span>Sabit giderler</span><b>${fmtShort(profitMetrics.overhead || 0)}</b></div>
      <div class="inv-sum-row"><span>Ay / dönem net</span><b class="${profitMetrics.net >= 0 ? 'paid-amt' : 'expiry-warn'}">${fmtShort(profitMetrics.net)}</b></div>
      <div class="inv-sum-row"><span>Ort. marj (onaylı)</span><b>${profitMetrics.margin == null ? '—' : '%' + profitMetrics.margin.toFixed(0)}</b></div>`;
  }
  renderDashProfitInsights(periodQuotes, periodIds);
  renderDashScheduleInsights();
  try {
    window.ZVEnhance?.renderCollectionsCard?.();
    window.ZVEnhance?.renderTodayStrip?.();
  } catch (_) {
    /* ignore */
  }

  const now = new Date();
  const monthlyData = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const m = d.getMonth();
    const y = d.getFullYear();
    const label = d.toLocaleDateString('tr-TR', { month: 'short', year: '2-digit' });
    const quotes = allQuotes.filter(q => {
      const qd = parseTurkishDate(q.date);
      return qd && qd.getMonth() === m && qd.getFullYear() === y;
    });
    const revenue = quotes.filter(q => REVENUE_STATUSES.includes(q.status || '')).reduce((s, q) => s + parseMoney(q.total), 0);
    monthlyData.push({ label, quotes: quotes.length, revenue });
  }
  renderMonthlyChart(monthlyData);
  renderDashCustomers(periodQuotes);
  renderDashRecent();
}

async function exportDashboardCsv() {
  if (!lastDashSnapshot) renderDashboard();
  const s = lastDashSnapshot;
  const period = `${s.range.from.toLocaleDateString('tr-TR')} — ${s.range.to.toLocaleDateString('tr-TR')}`;
  const content = buildBrandCsv({
    title: 'Panel Özet Raporu',
    meta: [
      ['Dönem', period],
      ['Teklif sayısı', s.metrics.total],
      ['Ciro', formatMoneyShort(s.metrics.revenue)],
      ['Onay oranı %', s.metrics.approvalRate.toFixed(1)],
      ['Ort. teklif', formatMoneyShort(s.metrics.avgQuote)],
    ],
    headers: ['Teklif No', 'Müşteri', 'Hizmet', 'Durum', 'Tutar', 'Tarih'],
    rows: s.periodQuotes.map(q => [q.quoteNo, q.clientName, q.serviceType, q.status, q.total, q.date]),
  });
  await saveBrandCsv(content, `ZV_Panel_${getExportFileDate()}.csv`);
}

async function exportDashboardPdf() {
  if (!lastDashSnapshot) renderDashboard();
  const s = lastDashSnapshot;
  const period = `${s.range.from.toLocaleDateString('tr-TR')} — ${s.range.to.toLocaleDateString('tr-TR')}`;
  fillBrandReport({
    docLabel: 'Panel Özeti',
    ribbon: 'Yönetim',
    title: 'Panel Özet Raporu',
    subtitle: period,
    kpis: [
      { label: 'Teklif', value: String(s.metrics.total) },
      { label: 'Ciro', value: formatMoneyShort(s.metrics.revenue), tone: 'accent' },
      { label: 'Onay', value: `%${s.metrics.approvalRate.toFixed(0)}`, tone: 'accent' },
    ],
    sections: [
      {
        type: 'kv',
        title: 'Dönem özeti',
        rows: [
          ['Ortalama teklif', formatMoneyShort(s.metrics.avgQuote)],
          ['Aktif müşteri', String(s.metrics.activeCustomers)],
          ['Reddedilen', String(s.metrics.rejected)],
          ['Periyodik', String(s.metrics.periodic)],
        ],
      },
      {
        title: 'Dönem teklifleri',
        headers: ['Teklif', 'Müşteri', 'Hizmet', 'Durum', 'Tutar'],
        rows: s.periodQuotes.slice(0, 35).map(q => [
          q.quoteNo, q.clientName || '—', q.serviceType || '—', q.status || '—', q.total,
        ]),
        alignEnd: true,
      },
    ],
  });
  await exportBrandReportPdf('ZV_Panel');
}

let historyView = localStorage.getItem('zv_history_view') || 'table';
let historyGroupByCustomer = localStorage.getItem('zv_history_group') === '1';
let historyPage = 1;
let historyPageSize = 25;
let historySelectedIds = new Set();
let historyFocusIndex = -1;
let historyKeyboardBound = false;

function statusSlug(status) {
  return String(status || 'PDF Hazır')
    .toLocaleLowerCase('tr-TR')
    .replace(/\s+/g, '-')
    .replace(/ı/g, 'i')
    .replace(/ş/g, 's')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

function quoteTags(q) {
  if (Array.isArray(q.tags)) return q.tags.filter(Boolean);
  if (typeof q.tags === 'string' && q.tags.trim()) return q.tags.split(',').map(t => t.trim()).filter(Boolean);
  return [];
}

function quoteHasInvoice(q) {
  return allInvoices.some(i => String(i.quoteId) === String(q.id));
}

function findInvoiceForQuote(q) {
  return allInvoices.find(i => String(i.quoteId) === String(q.id)) || null;
}

function getQuoteExpiryDate(q) {
  const base = parseTurkishDate(q.date);
  if (!base) return null;
  const days = parseInt(q.validity, 10);
  if (!days || days < 0) return null;
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  return d;
}

function isQuoteExpired(q) {
  if (['Onaylandı', 'Reddedildi'].includes(q.status)) return false;
  const exp = getQuoteExpiryDate(q);
  if (!exp) return false;
  return exp < startOfDay(new Date());
}

function formatMoneyShort(n) {
  return '₺' + Math.round(n || 0).toLocaleString('tr-TR');
}
window.formatMoneyShort = formatMoneyShort;

function updateServiceFilterOptions(quotes) {
  const select = document.getElementById('historyServiceFilter');
  if (!select) return;
  const current = select.value;
  const services = [...new Set(quotes.map(q => q.serviceType).filter(Boolean))].sort();
  select.innerHTML = '<option value="">Tüm Hizmetler</option>';
  services.forEach(service => {
    const opt = document.createElement('option');
    opt.value = service;
    opt.textContent = service;
    select.appendChild(opt);
  });
  if (services.includes(current)) select.value = current;
}

function getHistoryPeriodRange() {
  const key = document.getElementById('historyPeriod')?.value || 'all';
  if (key === 'all') return null;
  if (key === 'custom') {
    const f = document.getElementById('historyFrom')?.value;
    const t = document.getElementById('historyTo')?.value;
    const from = f ? startOfDay(new Date(f)) : new Date(2000, 0, 1);
    const to = t ? endOfDay(new Date(t)) : endOfDay(new Date());
    return { from, to };
  }
  const { from, to } = getPeriodRanges(key);
  return { from, to };
}

function getFilteredQuotes() {
  const search = (document.getElementById('historySearch')?.value || '').trim().toLowerCase();
  const statusFilter = document.getElementById('historyStatusFilter')?.value || '';
  const serviceFilter = document.getElementById('historyServiceFilter')?.value || '';
  const typeFilter = document.getElementById('historyTypeFilter')?.value || '';
  const invoiceFilter = '';
  const extra = document.getElementById('historyExtraFilter')?.value || '';
  const range = getHistoryPeriodRange();
  const showArchived = extra === 'archived';

  let list = allQuotes.filter(quote => {
    const archived = !!quote.archived;
    if (showArchived ? !archived : archived) return false;

    const tags = quoteTags(quote);
    const haystack = [
      quote.quoteNo, quote.clientName, quote.serviceType, quote.clientAddress,
      quote.clientPhone, quote.historyNote, tags.join(' '), quote.serviceNotes
    ].join(' ').toLowerCase();
    if (search && !haystack.includes(search)) return false;
    if (statusFilter && (quote.status || 'PDF Hazır') !== statusFilter) return false;
    if (serviceFilter && quote.serviceType !== serviceFilter) return false;
    if (typeFilter && (quote.engagementType || 'once') !== typeFilter) return false;

    const hasInv = quoteHasInvoice(quote);
    if (invoiceFilter === 'yes' && !hasInv) return false;
    if (invoiceFilter === 'no' && hasInv) return false;

    if (extra === 'fav' && !quote.favorite) return false;
    if (extra === 'expired' && !isQuoteExpired(quote)) return false;
    if (extra === 'tag' && !tags.length) return false;

    if (range) {
      const d = parseTurkishDate(quote.date);
      if (!d || d < range.from || d > range.to) return false;
    }
    return true;
  });

  list = sortHistoryList(list);
  return list;
}

function sortHistoryList(list) {
  const sortVal = document.getElementById('historySort')?.value || 'date-desc';
  const [key, dir] = sortVal.split('-');
  const mul = dir === 'asc' ? 1 : -1;
  return [...list].sort((a, b) => {
    let cmp = 0;
    if (key === 'date') {
      const da = parseTurkishDate(a.date)?.getTime() || 0;
      const db = parseTurkishDate(b.date)?.getTime() || 0;
      cmp = da - db;
    } else if (key === 'total') {
      cmp = parseMoney(a.total) - parseMoney(b.total);
    } else if (key === 'client') {
      cmp = String(a.clientName || '').localeCompare(String(b.clientName || ''), 'tr');
    } else if (key === 'status') {
      cmp = String(a.status || '').localeCompare(String(b.status || ''), 'tr');
    } else if (key === 'quoteNo' || key === 'service') {
      const ka = key === 'quoteNo' ? a.quoteNo : a.serviceType;
      const kb = key === 'quoteNo' ? b.quoteNo : b.serviceType;
      cmp = String(ka || '').localeCompare(String(kb || ''), 'tr');
    }
    if (a.favorite && !b.favorite) return -1;
    if (!a.favorite && b.favorite) return 1;
    return cmp * mul;
  });
}

function sortHistoryBy(key) {
  const sel = document.getElementById('historySort');
  if (!sel) return;
  const opts = [`${key}-asc`, `${key}-desc`];
  opts.forEach(val => {
    if (![...sel.options].some(o => o.value === val)) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.hidden = true;
      sel.appendChild(opt);
    }
  });
  sel.value = sel.value === opts[1] ? opts[0] : opts[1];
  historyPage = 1;
  renderHistory();
}

function filterQuotes() { renderHistory(); }

function onHistoryFilterChange() {
  historyPage = 1;
  renderHistory();
}

function onHistoryPeriodChange() {
  const isCustom = document.getElementById('historyPeriod')?.value === 'custom';
  const wrap = document.getElementById('historyCustomDates');
  if (wrap) wrap.style.display = isCustom ? '' : 'none';
  onHistoryFilterChange();
}

function onHistoryPageSizeChange() {
  historyPageSize = parseInt(document.getElementById('historyPageSize')?.value || '25', 10);
  historyPage = 1;
  renderHistory();
}

function historyPageChange(delta) {
  historyPage = Math.max(1, historyPage + delta);
  renderHistory();
}

function clearHistoryFilters() {
  document.getElementById('historySearch').value = '';
  document.getElementById('historyStatusFilter').value = '';
  document.getElementById('historyServiceFilter').value = '';
  document.getElementById('historyPeriod').value = 'all';
  document.getElementById('historyTypeFilter').value = '';
  document.getElementById('historyExtraFilter').value = '';
  document.getElementById('historySort').value = 'date-desc';
  document.getElementById('historyCustomDates').style.display = 'none';
  historyPage = 1;
  renderHistory();
}

function setHistoryView(mode) {
  historyView = mode === 'card' ? 'card' : 'table';
  persistUiPrefsToLocal();
  persistUiPrefs();
  document.getElementById('historyViewTable')?.classList.toggle('active', historyView === 'table');
  document.getElementById('historyViewCard')?.classList.toggle('active', historyView === 'card');
  renderHistory();
}

function toggleHistoryGroup() {
  historyGroupByCustomer = !historyGroupByCustomer;
  persistUiPrefsToLocal();
  persistUiPrefs();
  historyPage = 1;
  renderHistory();
  showToast(historyGroupByCustomer ? '👥 Müşteriye göre gruplandı' : '📋 Düz liste');
}

function updateHistorySummary(quotes) {
  const approved = quotes.filter(q => q.status === 'Onaylandı').length;
  const expired = quotes.filter(isQuoteExpired).length;
  const fav = quotes.filter(q => q.favorite).length;
  const total = quotes.reduce((s, q) => s + parseMoney(q.total), 0);
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('histSumCount', String(quotes.length));
  set('histSumTotal', formatMoneyShort(total));
  set('histSumApproved', String(approved));
  set('histSumExpired', String(expired));
  set('histSumFav', String(fav));
  const countEl = document.getElementById('historyCount');
  if (countEl) countEl.textContent = `${quotes.length} / ${allQuotes.length} kayıt`;
}

function updateHistoryBulkBar() {
  const bar = document.getElementById('historyBulkBar');
  if (!bar) return;
  const n = historySelectedIds.size;
  bar.style.display = n ? 'flex' : 'none';
  const count = document.getElementById('historyBulkCount');
  if (count) count.textContent = `${n} seçili`;
}

function toggleSelectAllHistory(checked) {
  const pageQuotes = getHistoryPageQuotes(getFilteredQuotes());
  pageQuotes.forEach(q => {
    if (checked) historySelectedIds.add(String(q.id));
    else historySelectedIds.delete(String(q.id));
  });
  renderHistory();
}

function clearHistorySelection() {
  historySelectedIds.clear();
  renderHistory();
}

function getHistoryPageQuotes(filtered) {
  if (historyGroupByCustomer) return filtered;
  const size = historyPageSize;
  const pages = Math.max(1, Math.ceil(filtered.length / size));
  if (historyPage > pages) historyPage = pages;
  const start = (historyPage - 1) * size;
  return filtered.slice(start, start + size);
}

function updateHistoryPager(filtered) {
  const pager = document.getElementById('historyPager');
  if (!pager) return;
  if (historyGroupByCustomer) {
    pager.style.display = 'none';
    return;
  }
  pager.style.display = 'flex';
  const pages = Math.max(1, Math.ceil(filtered.length / historyPageSize));
  if (historyPage > pages) historyPage = pages;
  const info = document.getElementById('historyPageInfo');
  if (info) info.textContent = `Sayfa ${historyPage} / ${pages} · ${filtered.length} kayıt`;
  const prev = document.getElementById('histPrev');
  const next = document.getElementById('histNext');
  if (prev) prev.disabled = historyPage <= 1;
  if (next) next.disabled = historyPage >= pages;
}

function createStatusCell(quote) {
  const wrap = document.createElement('div');
  wrap.className = 'status-cell';
  const pill = document.createElement('span');
  pill.className = `status-pill status-${statusSlug(quote.status)}`;
  pill.textContent = quote.status || 'PDF Hazır';
  const statusSelect = document.createElement('select');
  statusSelect.className = 'status-select';
  QUOTE_STATUSES.forEach(status => {
    const opt = document.createElement('option');
    opt.value = status;
    opt.textContent = status;
    if ((quote.status || 'PDF Hazır') === status) opt.selected = true;
    statusSelect.appendChild(opt);
  });
  statusSelect.addEventListener('change', (e) => {
    e.stopPropagation();
    updateQuoteStatus(quote.id, statusSelect.value);
  });
  statusSelect.addEventListener('click', e => e.stopPropagation());
  wrap.appendChild(pill);
  wrap.appendChild(statusSelect);
  return wrap;
}

function createHistoryActions(quote) {
  const actionsTd = document.createElement('div');
  actionsTd.className = 'actions history-actions';

  const mk = (label, cls, fn, title) => {
    const b = document.createElement('button');
    b.textContent = label;
    if (cls) b.className = cls;
    if (title) b.title = title;
    b.addEventListener('click', (e) => { e.stopPropagation(); fn(); });
    return b;
  };

  actionsTd.appendChild(mk('Önizle', '', () => openQuotePreview(quote.id), 'Hızlı önizleme'));
  actionsTd.appendChild(mk('Aç', '', () => loadQuote(quote.id)));
  actionsTd.appendChild(mk('Kopya', '', () => duplicateQuote(quote.id), 'Yeni teklif olarak kopyala'));
  actionsTd.appendChild(mk('PDF', 'pdf-btn', () => exportQuotePdf(quote.id)));
  actionsTd.appendChild(mk('İş', 'accent-mini', () => createJobFromQuote(quote.id), 'Takvime iş oluştur'));
  if ((quote.engagementType || 'once') === 'periodic') {
    actionsTd.appendChild(mk('Periyot', '', () => generateRecurringJobsFromQuote(quote.id), 'Tekrarlayan işler oluştur'));
  }
  actionsTd.appendChild(mk(quote.depositPaid ? 'Kapora✓' : 'Kapora', '', () => toggleQuoteDeposit(quote.id, 'deposit'), 'Kapora alındı'));
  actionsTd.appendChild(mk(quote.balancePaid ? 'Bakiye✓' : 'Bakiye', '', () => toggleQuoteDeposit(quote.id, 'balance'), 'Bakiye alındı'));

  actionsTd.appendChild(mk('Etiket', '', () => editQuoteTags(quote.id)));
  actionsTd.appendChild(mk(quote.archived ? 'Arşivden' : 'Arşiv', '', () => toggleArchiveQuote(quote.id)));
  actionsTd.appendChild(mk('Sil', 'del', () => deleteQuote(quote.id)));
  return actionsTd;
}

async function toggleQuoteDeposit(quoteId, kind) {
  const q = allQuotes.find((x) => String(x.id) === String(quoteId));
  if (!q) return;
  if (kind === 'balance') {
    q.balancePaid = !q.balancePaid;
    q.balancePaidAt = q.balancePaid ? new Date().toISOString() : null;
  } else {
    q.depositPaid = !q.depositPaid;
    q.depositPaidAt = q.depositPaid ? new Date().toISOString() : null;
  }
  q.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-quote', q);
  if (String(editingQuoteId) === String(quoteId)) {
    const depEl = document.getElementById('depositPaidToggle');
    const balEl = document.getElementById('balancePaidToggle');
    if (depEl) depEl.checked = !!q.depositPaid;
    if (balEl) balEl.checked = !!q.balancePaid;
  }
  window.ZVNotifications?.scheduleSyncSoon?.(300);
  window.ZVEnhance?.renderCollectionsCard?.();
  await loadQuotes();
  renderHistory();
  renderDashboard();
  showToast(kind === 'balance'
    ? (q.balancePaid ? '✅ Bakiye alındı' : 'Bakiye işareti kaldırıldı')
    : (q.depositPaid ? '✅ Kapora alındı' : 'Kapora işareti kaldırıldı'));
}

async function createJobFromQuote(quoteId) {
  const quote = allQuotes.find((q) => String(q.id) === String(quoteId));
  if (!quote) {
    showToast('❌ Teklif bulunamadı');
    return;
  }
  const iso = toIsoDate(new Date());
  selectedScheduleDate = iso;
  const d = parseIsoDateLocal(iso);
  if (d) scheduleCursor = new Date(d);
  if (typeof showTab === 'function') {
    showTab('schedule', { target: document.querySelector('[data-tab="schedule"]') });
  }
  renderScheduleTab();
  startNewJob();
  populateJobQuoteSelect();
  const sel = document.getElementById('jobQuoteSelect');
  if (sel) {
    sel.value = String(quote.id);
    if (typeof onJobQuoteSelect === 'function') onJobQuoteSelect();
  }
  document.getElementById('jobClient').value = quote.clientName === '—' ? '' : (quote.clientName || '');
  document.getElementById('jobService').value = quote.serviceType || '';
  document.getElementById('jobAddress').value = quote.clientAddress === '—' ? '' : (quote.clientAddress || '');
  document.getElementById('jobStaff').value = quote.staffCount || 2;
  showToast('Takvimde iş formu açıldı — kaydedin');
  document.getElementById('jobFormCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function periodStepDays(periodType) {
  const p = String(periodType || 'monthly');
  if (p === 'weekly' || p === 'haftalik') return 7;
  if (p === 'biweekly' || p === 'ikihafta') return 14;
  if (p === 'quarterly' || p === 'ucay') return 90;
  return 30;
}

async function generateRecurringJobsFromQuote(quoteId, count) {
  const quote = allQuotes.find((q) => String(q.id) === String(quoteId));
  if (!quote) {
    showToast('❌ Teklif bulunamadı');
    return;
  }
  if ((quote.engagementType || 'once') !== 'periodic') {
    showToast('Bu teklif periyodik değil');
    return;
  }
  const n = Math.min(12, Math.max(1, parseInt(count, 10) || 4));
  const step = periodStepDays(quote.periodType);
  const start = new Date();
  start.setHours(12, 0, 0, 0);
  let created = 0;
  for (let i = 0; i < n; i++) {
    const d = new Date(start);
    d.setDate(d.getDate() + step * i);
    const iso = toIsoDate(d);
    const exists = allJobs.some(
      (j) => String(j.quoteId) === String(quote.id) && j.date === iso && j.status !== 'İptal'
    );
    if (exists) continue;
    const jobData = {
      id: 'job-' + Date.now() + '-' + i + '-' + Math.random().toString(36).slice(2, 6),
      date: iso,
      startTime: '09:00',
      endTime: '13:00',
      staffCount: parseInt(quote.staffCount, 10) || 2,
      status: 'Planlandı',
      clientName: quote.clientName === '—' ? '' : (quote.clientName || ''),
      serviceType: quote.serviceType || '',
      address: quote.clientAddress === '—' ? '' : (quote.clientAddress || ''),
      notes: `Periyodik · ${quote.quoteNo || ''}`.trim(),
      quoteId: quote.id,
      quoteNo: quote.quoteNo || null,
      recurring: true,
      photos: { before: [], after: [] },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    const result = await invoke('save-job', jobData);
    if (result?.success) created += 1;
  }
  await loadJobs();
  renderScheduleTab();
  renderDashboard();
  window.ZVNotifications?.scheduleSyncSoon?.(400);
  window.zvHaptic?.(created ? 'success' : 'warning');
  showToast(created ? `✅ ${created} tekrarlayan iş oluşturuldu` : 'Tüm tarihler zaten planlı');
}

function openInvoiceFromQuote() {
  showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın');
}

function goToInvoice() {
  showToast('Fatura sistemi kaldırıldı — resmi e-fatura kanalını kullanın');
}

function renderHistory() {
  ensureHistoryKeyboard();
  document.getElementById('historyViewTable')?.classList.toggle('active', historyView === 'table');
  document.getElementById('historyViewCard')?.classList.toggle('active', historyView === 'card');

  const filtered = getFilteredQuotes();
  updateHistorySummary(filtered);
  updateHistoryPager(filtered);
  updateHistoryBulkBar();

  const emptyEl = document.getElementById('historyEmpty');
  const tableWrap = document.getElementById('historyTableWrap');
  const cards = document.getElementById('historyCards');
  const tbody = document.getElementById('historyTableBody');

  if (!filtered.length) {
    if (tbody) tbody.innerHTML = '';
    if (cards) { cards.innerHTML = ''; cards.style.display = 'none'; }
    if (tableWrap) tableWrap.style.display = 'none';
    if (emptyEl) {
      emptyEl.style.display = 'block';
      const text = document.getElementById('historyEmptyText');
      if (text) {
        text.textContent = allQuotes.length
          ? 'Arama kriterlerinize uygun teklif bulunamadı.'
          : 'Henüz kayıtlı teklif yok. İlk teklifinizi oluşturun.';
      }
    }
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';

  const pageQuotes = getHistoryPageQuotes(filtered);

  if (historyView === 'card') {
    if (tableWrap) tableWrap.style.display = 'none';
    if (cards) {
      cards.style.display = 'grid';
      renderHistoryCards(cards, pageQuotes, filtered);
    }
  } else {
    if (cards) { cards.style.display = 'none'; cards.innerHTML = ''; }
    if (tableWrap) tableWrap.style.display = '';
    renderHistoryTable(tbody, pageQuotes, filtered);
  }

  const selectAll = document.getElementById('historySelectAll');
  if (selectAll) {
    const ids = pageQuotes.map(q => String(q.id));
    selectAll.checked = ids.length > 0 && ids.every(id => historySelectedIds.has(id));
    selectAll.indeterminate = ids.some(id => historySelectedIds.has(id)) && !selectAll.checked;
  }
}

function renderHistoryTable(tbody, pageQuotes, filtered) {
  if (!tbody) return;
  tbody.innerHTML = '';

  const appendRow = (quote, idx) => {
    const row = document.createElement('tr');
    row.className = 'history-row';
    row.tabIndex = 0;
    row.dataset.id = quote.id;
    row.dataset.index = String(idx);
    if (historySelectedIds.has(String(quote.id))) row.classList.add('selected');
    if (quote.favorite) row.classList.add('is-fav');
    if (isQuoteExpired(quote)) row.classList.add('is-expired');
    if (quote.archived) row.classList.add('is-archived');

    const checkTd = document.createElement('td');
    checkTd.className = 'col-check';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = historySelectedIds.has(String(quote.id));
    cb.addEventListener('click', e => e.stopPropagation());
    cb.addEventListener('change', () => {
      if (cb.checked) historySelectedIds.add(String(quote.id));
      else historySelectedIds.delete(String(quote.id));
      updateHistoryBulkBar();
      row.classList.toggle('selected', cb.checked);
    });
    checkTd.appendChild(cb);
    row.appendChild(checkTd);

    const favTd = document.createElement('td');
    favTd.className = 'col-fav';
    const favBtn = document.createElement('button');
    favBtn.className = 'fav-btn' + (quote.favorite ? ' on' : '');
    favBtn.textContent = quote.favorite ? '★' : '☆';
    favBtn.title = 'Favori';
    favBtn.addEventListener('click', e => { e.stopPropagation(); toggleFavorite(quote.id); });
    favTd.appendChild(favBtn);
    row.appendChild(favTd);

    const addText = (text, cls) => {
      const td = document.createElement('td');
      if (cls) td.className = cls;
      td.textContent = text ?? '—';
      row.appendChild(td);
      return td;
    };

    addText(quote.quoteNo);
    const clientTd = addText(quote.clientName);
    const tags = quoteTags(quote);
    if (tags.length || quote.historyNote) {
      const meta = document.createElement('div');
      meta.className = 'cell-meta';
      if (tags.length) {
        tags.forEach(t => {
          const chip = document.createElement('span');
          chip.className = 'tag-chip';
          chip.textContent = t;
          meta.appendChild(chip);
        });
      }
      if (quote.historyNote) {
        const note = document.createElement('span');
        note.className = 'note-hint';
        note.textContent = quote.historyNote;
        meta.appendChild(note);
      }
      clientTd.appendChild(meta);
    }

    addText(quote.clientPhone || '—', 'muted-cell');
    addText(quote.serviceType);
    const typeTd = document.createElement('td');
    typeTd.innerHTML = `<span class="type-chip">${(quote.engagementType || 'once') === 'periodic' ? 'Periyodik' : 'Tek'}</span>`;
    row.appendChild(typeTd);
    addText(quote.total, 'total-cell');
    addText(quote.date);

    const valTd = document.createElement('td');
    const exp = getQuoteExpiryDate(quote);
    if (isQuoteExpired(quote)) {
      valTd.innerHTML = `<span class="expiry-warn" title="Geçerlilik süresi doldu">${quote.validity || '—'}g · Doldu</span>`;
    } else if (exp) {
      valTd.textContent = `${quote.validity}g · ${exp.toLocaleDateString('tr-TR')}`;
    } else {
      valTd.textContent = quote.validity ? `${quote.validity} gün` : '—';
    }
    row.appendChild(valTd);

    const statusTd = document.createElement('td');
    statusTd.appendChild(createStatusCell(quote));
    row.appendChild(statusTd);

    const actionsTd = document.createElement('td');
    actionsTd.appendChild(createHistoryActions(quote));
    row.appendChild(actionsTd);

    row.addEventListener('click', (e) => {
      if (e.target.closest('button, select, input, a')) return;
      openQuotePreview(quote.id);
    });
    row.addEventListener('dblclick', (e) => {
      if (e.target.closest('button, select, input, a')) return;
      loadQuote(quote.id);
    });
    row.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); loadQuote(quote.id); }
    });

    tbody.appendChild(row);
  };

  if (historyGroupByCustomer) {
    const groups = {};
    filtered.forEach(q => {
      const key = q.clientName || '—';
      if (!groups[key]) groups[key] = [];
      groups[key].push(q);
    });
    Object.keys(groups).sort((a, b) => a.localeCompare(b, 'tr')).forEach(name => {
      const groupRow = document.createElement('tr');
      groupRow.className = 'history-group-row';
      const td = document.createElement('td');
      td.colSpan = 12;
      const sum = groups[name].reduce((s, q) => s + parseMoney(q.total), 0);
      td.innerHTML = `<strong>${escapeHtml(name)}</strong> · ${groups[name].length} teklif · ${formatMoneyShort(sum)}`;
      groupRow.appendChild(td);
      tbody.appendChild(groupRow);
      groups[name].forEach((q, i) => appendRow(q, i));
    });
  } else {
    pageQuotes.forEach((q, i) => appendRow(q, i));
  }
}

function renderHistoryCards(container, pageQuotes, filtered) {
  container.innerHTML = '';
  const list = historyGroupByCustomer ? filtered : pageQuotes;
  let lastClient = null;

  list.forEach(quote => {
    if (historyGroupByCustomer && quote.clientName !== lastClient) {
      lastClient = quote.clientName;
      const h = document.createElement('div');
      h.className = 'history-group-card-head';
      h.textContent = quote.clientName || '—';
      container.appendChild(h);
    }

    const card = document.createElement('div');
    card.className = 'history-quote-card';
    card.tabIndex = 0;
    card.dataset.id = quote.id;
    if (quote.favorite) card.classList.add('is-fav');
    if (isQuoteExpired(quote)) card.classList.add('is-expired');
    if (historySelectedIds.has(String(quote.id))) card.classList.add('selected');

    const tags = quoteTags(quote);
    card.innerHTML = `
      <div class="hqc-top">
        <label class="hqc-check"><input type="checkbox" ${historySelectedIds.has(String(quote.id)) ? 'checked' : ''} data-id="${quote.id}"></label>
        <button type="button" class="fav-btn ${quote.favorite ? 'on' : ''}" data-fav="${quote.id}">${quote.favorite ? '★' : '☆'}</button>
        <strong>${escapeHtml(quote.quoteNo)}</strong>
        <span class="status-pill status-${statusSlug(quote.status)}">${escapeHtml(quote.status || 'PDF Hazır')}</span>
      </div>
      <div class="hqc-client">${escapeHtml(quote.clientName || '—')}</div>
      <div class="hqc-meta">${escapeHtml(quote.serviceType || '—')} · ${(quote.engagementType || 'once') === 'periodic' ? 'Periyodik' : 'Tek'} · ${escapeHtml(quote.date || '—')}</div>
      <div class="hqc-total">${escapeHtml(quote.total || '₺0')}</div>
      <div class="hqc-badges">
        ${isQuoteExpired(quote) ? '<span class="expiry-warn">Süresi doldu</span>' : ''}
        ${tags.map(t => `<span class="tag-chip">${escapeHtml(t)}</span>`).join('')}
      </div>
    `;
    const actions = createHistoryActions(quote);
    card.appendChild(actions);

    card.querySelector('[data-fav]')?.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleFavorite(quote.id);
    });
    card.querySelector('input[type=checkbox]')?.addEventListener('change', (e) => {
      e.stopPropagation();
      if (e.target.checked) historySelectedIds.add(String(quote.id));
      else historySelectedIds.delete(String(quote.id));
      updateHistoryBulkBar();
      card.classList.toggle('selected', e.target.checked);
    });
    card.addEventListener('click', (e) => {
      if (e.target.closest('button, select, input, a, .actions')) return;
      openQuotePreview(quote.id);
    });
    container.appendChild(card);
  });
}

function openQuotePreview(quoteId) {
  const quote = allQuotes.find(q => String(q.id) === String(quoteId));
  if (!quote) return;
  const modal = document.getElementById('quotePreviewModal');
  const body = document.getElementById('qpBody');
  const actions = document.getElementById('qpActions');
  const title = document.getElementById('qpTitle');
  if (!modal || !body) return;

  title.textContent = `${quote.quoteNo} · Önizleme`;
  const tags = quoteTags(quote);
  const items = getActiveLineItems(quote);
  const exp = getQuoteExpiryDate(quote);

  body.innerHTML = `
    <div class="qp-grid">
      <div><span class="qp-label">Müşteri</span><strong>${escapeHtml(quote.clientName)}</strong></div>
      <div><span class="qp-label">Telefon</span><strong>${escapeHtml(quote.clientPhone || '—')}</strong></div>
      <div><span class="qp-label">Hizmet</span><strong>${escapeHtml(quote.serviceType || '—')}</strong></div>
      <div><span class="qp-label">Tür</span><strong>${(quote.engagementType || 'once') === 'periodic' ? 'Periyodik' : 'Tek Seferlik'}</strong></div>
      <div><span class="qp-label">Tarih</span><strong>${escapeHtml(quote.date || '—')}</strong></div>
      <div><span class="qp-label">Geçerlilik</span><strong class="${isQuoteExpired(quote) ? 'expiry-warn' : ''}">${quote.validity ? quote.validity + ' gün' : '—'}${exp ? ' · ' + exp.toLocaleDateString('tr-TR') : ''}${isQuoteExpired(quote) ? ' (doldu)' : ''}</strong></div>
      <div><span class="qp-label">Durum</span><strong><span class="status-pill status-${statusSlug(quote.status)}">${escapeHtml(quote.status || 'PDF Hazır')}</span></strong></div>
      <div><span class="qp-label">Toplam</span><strong class="qp-total">${escapeHtml(quote.total || '₺0')}</strong></div>
      <div class="qp-full"><span class="qp-label">Adres</span><strong>${escapeHtml(quote.clientAddress || '—')}</strong></div>
      <div class="qp-full"><span class="qp-label">Not</span><strong>${escapeHtml(quote.serviceNotes || '—')}</strong></div>
      <div class="qp-full"><span class="qp-label">Takip notu</span><strong>${escapeHtml(quote.historyNote || '—')}</strong></div>
      <div class="qp-full"><span class="qp-label">Etiketler</span><strong>${tags.length ? tags.map(t => `<span class="tag-chip">${escapeHtml(t)}</span>`).join(' ') : '—'}</strong></div>
    </div>
    <div class="qp-items">
      <h4>Kalemler</h4>
      ${items.length ? `<ul>${items.map(i => `<li>${escapeHtml(i.label || 'Kalem')} · ₺${Number(i.amount || 0).toLocaleString('tr-TR')}</li>`).join('')}</ul>` : '<p class="muted-cell">Kalem yok</p>'}
    </div>
  `;

  actions.innerHTML = '';
  const wrap = createHistoryActions(quote);
  actions.appendChild(wrap);
  const noteBtn = document.createElement('button');
  noteBtn.className = 'filter-clear-btn';
  noteBtn.textContent = 'Takip Notu';
  noteBtn.onclick = () => editHistoryNote(quote.id);
  actions.appendChild(noteBtn);

  modal.style.display = 'flex';
}

function closeQuotePreview() {
  const modal = document.getElementById('quotePreviewModal');
  if (modal) modal.style.display = 'none';
}

async function toggleFavorite(quoteId) {
  const quote = allQuotes.find(q => String(q.id) === String(quoteId));
  if (!quote) return;
  quote.favorite = !quote.favorite;
  quote.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-quote', quote);
  renderHistory();
  showToast(quote.favorite ? '★ Favorilere eklendi' : '☆ Favorilerden çıkarıldı');
}

async function toggleArchiveQuote(quoteId) {
  const quote = allQuotes.find(q => String(q.id) === String(quoteId));
  if (!quote) return;
  quote.archived = !quote.archived;
  quote.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-quote', quote);
  historySelectedIds.delete(String(quoteId));
  renderHistory();
  renderDashboard();
  showToast(quote.archived ? '📦 Arşivlendi' : '📂 Arşivden çıkarıldı');
}

async function editQuoteTags(quoteId) {
  const quote = allQuotes.find(q => String(q.id) === String(quoteId));
  if (!quote) return;
  const current = quoteTags(quote).join(', ');
  const input = prompt('Etiketler (virgülle ayırın):', current);
  if (input === null) return;
  quote.tags = input.split(',').map(t => t.trim()).filter(Boolean);
  quote.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-quote', quote);
  renderHistory();
  showToast('🏷 Etiketler güncellendi');
}

async function editHistoryNote(quoteId) {
  const quote = allQuotes.find(q => String(q.id) === String(quoteId));
  if (!quote) return;
  const input = prompt('Takip notu:', quote.historyNote || '');
  if (input === null) return;
  quote.historyNote = input.trim();
  quote.updatedAt = new Date().toLocaleDateString('tr-TR');
  await invoke('save-quote', quote);
  openQuotePreview(quoteId);
  renderHistory();
  showToast('📝 Takip notu kaydedildi');
}

async function duplicateQuote(quoteId) {
  const quote = allQuotes.find(q => String(q.id) === String(quoteId));
  if (!quote) return;
  populateFormFromQuote(quote);
  editingQuoteId = null;
  editingQuoteNo = null;
  editingQuoteDate = null;
  document.getElementById('quoteStatus').value = 'Taslak';
  updateEditingBanner();
    calc();
  updateDate();
  showTab('create', { target: document.querySelector('[data-tab="create"]') });
  showToast(`📋 ${quote.quoteNo} kopyalandı — yeni teklif olarak düzenleyin`);
}

async function bulkApplyStatus() {
  const status = document.getElementById('historyBulkStatus')?.value;
  if (!status) { showToast('❌ Önce durum seçin'); return; }
  const ids = [...historySelectedIds];
  if (!ids.length) return;
  for (const id of ids) {
    const q = allQuotes.find(x => String(x.id) === id);
    if (!q) continue;
    q.status = status;
    q.updatedAt = new Date().toLocaleDateString('tr-TR');
    await invoke('save-quote', q);
  }
  document.getElementById('historyBulkStatus').value = '';
  renderHistory();
  renderDashboard();
  showToast(`📌 ${ids.length} teklif → ${status}`);
}

async function bulkArchive(archive) {
  const ids = [...historySelectedIds];
  if (!ids.length) return;
  for (const id of ids) {
    const q = allQuotes.find(x => String(x.id) === id);
    if (!q) continue;
    q.archived = !!archive;
    q.updatedAt = new Date().toLocaleDateString('tr-TR');
    await invoke('save-quote', q);
  }
  historySelectedIds.clear();
  renderHistory();
  renderDashboard();
  showToast(archive ? `📦 ${ids.length} teklif arşivlendi` : `📂 ${ids.length} teklif arşivden çıkarıldı`);
}

async function bulkDelete() {
  const ids = [...historySelectedIds];
  if (!ids.length) return;
  if (!confirm(`${ids.length} teklif silinecek. Emin misiniz?`)) return;
  for (const id of ids) {
    await invoke('delete-quote', id);
    await invoke('delete-expenses-by-quote', id);
    await invoke('delete-jobs-by-quote', id);
    if (String(editingQuoteId) === id) {
      editingQuoteId = null;
      editingQuoteNo = null;
      editingQuoteDate = null;
      updateEditingBanner();
    }
    if (String(selectedProfitQuoteId) === id) {
      selectedProfitQuoteId = null;
      editingExpenseId = null;
    }
  }
  historySelectedIds.clear();
  await loadQuotes();
  await loadExpenses();
  await loadJobs();
  renderDashboard();
  showToast(`🗑 ${ids.length} teklif silindi`);
}

function mapHistoryExportRows(list) {
  return list.map(q => [
    q.quoteNo, q.clientName, q.clientPhone, q.serviceType,
    (q.engagementType || 'once') === 'periodic' ? 'Periyodik' : 'Tek',
    q.total, q.date, q.status || 'PDF Hazır', q.validity || '',
    q.favorite ? 'Evet' : 'Hayır',
    quoteTags(q).join(', '),
    q.historyNote || '',
    q.archived ? 'Evet' : 'Hayır',
  ]);
}

async function exportHistoryCsv(selectedOnly = false) {
  const list = selectedOnly
    ? allQuotes.filter(q => historySelectedIds.has(String(q.id)))
    : getFilteredQuotes();
  if (!list.length) { showToast('❌ Dışa aktarılacak kayıt yok'); return; }
  const headers = ['Teklif No', 'Müşteri', 'Telefon', 'Hizmet', 'Tür', 'Toplam', 'Tarih', 'Durum', 'Geçerlilik', 'Favori', 'Etiketler', 'Takip Notu', 'Arşiv'];
  const content = buildBrandCsv({
    title: selectedOnly ? 'Seçili Teklif Listesi' : 'Teklif Geçmişi',
    meta: [['Kayıt', list.length]],
    headers,
    rows: mapHistoryExportRows(list),
  });
  await saveBrandCsv(content, `ZV_Teklifler_${getExportFileDate()}.csv`);
}

async function exportHistoryPdf(selectedOnly = false) {
  const list = selectedOnly
    ? allQuotes.filter(q => historySelectedIds.has(String(q.id)))
    : getFilteredQuotes();
  if (!list.length) { showToast('❌ Dışa aktarılacak kayıt yok'); return; }
  const revenue = list.reduce((s, q) => s + parseMoney(q.total), 0);
  const confirmed = list.filter(q => isQuoteConfirmed(q)).length;
  fillBrandReport({
    docLabel: 'Teklif Raporu',
    ribbon: 'Geçmiş',
    title: selectedOnly ? 'Seçili Teklifler' : 'Teklif Geçmişi',
    subtitle: `${list.length} teklif · ${new Date().toLocaleDateString('tr-TR')}`,
    kpis: [
      { label: 'Teklif', value: String(list.length) },
      { label: 'Onaylı', value: String(confirmed), tone: 'accent' },
      { label: 'Toplam tutar', value: formatMoneyShort(revenue), tone: 'accent' },
      { label: 'Ort. teklif', value: formatMoneyShort(list.length ? revenue / list.length : 0) },
    ],
    sections: [{
      title: 'Teklifler',
      headers: ['Teklif', 'Müşteri', 'Hizmet', 'Durum', 'Tutar', 'Tarih'],
      rows: list.slice(0, 40).map(q => [
        q.quoteNo, q.clientName || '—', q.serviceType || '—',
        q.status || '—', q.total, q.date || '—',
      ]),
      alignEnd: true,
    }],
  });
  await exportBrandReportPdf('ZV_Teklifler');
}

function ensureHistoryKeyboard() {
  if (historyKeyboardBound) return;
  historyKeyboardBound = true;
  document.addEventListener('keydown', (e) => {
    const panel = document.getElementById('tab-history');
    if (!panel?.classList.contains('active')) return;
    if (document.getElementById('quotePreviewModal')?.style.display === 'flex') {
      if (e.key === 'Escape') closeQuotePreview();
      return;
    }
    if (e.target.matches('input, textarea, select')) return;
    const rows = [...document.querySelectorAll('#historyTableBody tr.history-row, .history-quote-card')];
    if (!rows.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      historyFocusIndex = Math.min(rows.length - 1, historyFocusIndex + 1);
      rows[historyFocusIndex]?.focus?.();
      rows[historyFocusIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      historyFocusIndex = Math.max(0, historyFocusIndex - 1);
      rows[historyFocusIndex]?.focus?.();
      rows[historyFocusIndex]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && historyFocusIndex >= 0) {
      const id = rows[historyFocusIndex]?.dataset?.id;
      if (id) loadQuote(id);
    }
  });
}

async function updateQuoteStatus(quoteId, newStatus) {
  const quote = allQuotes.find(q => String(q.id) === String(quoteId));
  if (!quote) return;
  const prev = String(quote.status || '');
  quote.status = newStatus;
  quote.updatedAt = new Date().toLocaleDateString('tr-TR');
  if (newStatus === 'Onaylandı' && prev !== 'Onaylandı') {
    quote.approvedAt = new Date().toISOString();
  }
  if (newStatus === 'Gönderildi' && !quote.sentAt) {
    quote.sentAt = new Date().toISOString();
  }
  await invoke('save-quote', quote);
  invalidateDataCaches();
  if (String(editingQuoteId) === String(quoteId)) document.getElementById('quoteStatus').value = newStatus;
  window.ZVNotifications?.scheduleSyncSoon?.(400);
  window.ZVEnhance?.renderCollectionsCard?.();
  renderHistory();
  renderDashboard();
  showToast(`📌 ${quote.quoteNo} → ${newStatus}`);
}

async function loadQuotes(opts = {}) {
  allQuotes = await invoke('load-quotes') || [];
  syncQuoteCounter(allQuotes);
  updateServiceFilterOptions(allQuotes);
  rebuildLookupIndexes();
  if (!opts.skipRender && document.getElementById('tab-history')?.classList.contains('active')) {
    renderHistory();
  }
}

async function loadQuote(quoteId) {
  const quote = allQuotes.find(q => String(q.id) === String(quoteId));
  if (quote) {
    closeQuotePreview();
    populateFormFromQuote(quote);
    showTab('create', { target: document.querySelector('[data-tab="create"]') });
    updateEditingBanner();
    showToast(`📂 ${quote.quoteNo} düzenleme modunda açıldı`);
  }
}

async function deleteQuote(quoteId) {
  if (!confirm('Bu teklifi silmek istediğinize emin misiniz?')) return;
  await invoke('delete-quote', quoteId);
  await invoke('delete-expenses-by-quote', quoteId);
  await invoke('delete-jobs-by-quote', quoteId);
  historySelectedIds.delete(String(quoteId));
  if (String(editingQuoteId) === String(quoteId)) {
    editingQuoteId = null;
    editingQuoteNo = null;
    editingQuoteDate = null;
    updateEditingBanner();
    calc();
  }
  if (String(selectedProfitQuoteId) === String(quoteId)) {
    selectedProfitQuoteId = null;
    editingExpenseId = null;
  }
  closeQuotePreview();
  await loadQuotes();
  await loadExpenses();
  await loadJobs();
  renderDashboard();
    showToast('🗑 Teklif silindi');
  }

async function exportBackup() {
  const result = await invoke('export-backup');
  if (result.success) {
    if (companySettings) {
      companySettings.lastBackupAt = new Date().toISOString();
      await invoke('save-settings', companySettings);
    }
    await refreshDataHealth();
    showToast(`✅ Yedek alındı (${result.quoteCount} teklif · ${result.expenseCount || 0} gider · ${result.jobCount || 0} iş · ${result.overheadCount || 0} sabit)`);
  } else showToast('❌ Yedek alınamadı' + (result.error ? ': ' + result.error : ''));
}

async function importBackup() {
  if (!confirm('Mevcut veriler yedek dosyasındaki verilerle değiştirilecek. Devam edilsin mi?')) return;
  const result = await invoke('import-backup');
  if (result.success) {
    await loadSettings();
    await loadLogo();
    await loadTemplates();
    await loadCustomers();
    await loadQuotes();
    await loadInvoices();
    await loadExpenses();
    await loadJobs();
    await loadOverheads();
    await loadWorkers();
    await loadWorkerVisits();
    calc();
    updateEditingBanner();
    renderDashboard();
    refreshDataHealth();
    showToast(`✅ Yedek geri yüklendi (${result.quoteCount} teklif · ${result.workerCount || 0} gündelikçi)`);
  } else showToast('❌ Geri yükleme başarısız: ' + (result.error || ''));
}

async function exportPartialBackup(kind) {
  let data, name;
  if (kind === 'quotes') { data = allQuotes; name = 'Teklifler'; }
  else if (kind === 'invoices') { showToast('Fatura modülü kaldırıldı'); return; }
  else if (kind === 'customers') { data = allCustomers; name = 'Musteriler'; }
  else if (kind === 'expenses') { data = allExpenses; name = 'Giderler'; }
  else if (kind === 'jobs') { data = allJobs; name = 'Isler'; }
  else if (kind === 'overheads') { data = allOverheads; name = 'SabitGiderler'; }
  else if (kind === 'workers') { data = allWorkers; name = 'Gundelikciler'; }
  else if (kind === 'workerVisits') { data = allWorkerVisits; name = 'GundelikciGorevler'; }
  else return;
  const payload = JSON.stringify({ version: 3, type: kind, exportedAt: new Date().toISOString(), items: data }, null, 2);
  const result = await invoke('save-text-file', payload, `${name}_${new Date().toISOString().slice(0, 10)}.json`, [
    { name: 'JSON', extensions: ['json'] },
  ]);
  showToast(result.success ? `✅ ${name} dışa aktarıldı` : '❌ Dışa aktarılamadı');
}

async function openDataFolder() {
  const result = await invoke('open-data-folder');
  showToast(result.success ? '📂 Veri klasörü açıldı' : '❌ Klasör açılamadı');
}

async function refreshDataHealth() {
  const stats = await invoke('get-data-stats');
  const box = document.getElementById('dataHealthBox');
  const summary = document.getElementById('backupSummary');
  const lastInfo = document.getElementById('lastBackupInfo');
  const sizeEl = document.getElementById('dataSizeLabel');
  const pathEl = document.getElementById('dataPathLabel');
  const badgeEl = document.getElementById('dataHealthBadge');
  const pulse = document.getElementById('dataPulseGrid');

  if (!stats?.success) {
    if (box) box.textContent = 'İstatistik alınamadı';
    if (badgeEl) {
      badgeEl.textContent = 'İstatistik alınamadı';
      badgeEl.className = 'sys-hero-badge warn';
    }
    return;
  }

  const c = stats.counts || {};
  const mb = (stats.totalBytes / (1024 * 1024)).toFixed(2);
  const lb = companySettings?.lastBackupAt || stats.lastBackupAt;
  const issues = stats.issues || [];

  if (summary) {
    summary.textContent = `Yedek: ${c.quotes} teklif · ${c.customers} müşteri · ${c.expenses || 0} gider · ${c.jobs || 0} iş · ${c.overheads || 0} sabit · ${c.workers || 0} gündelikçi · ~${mb} MB`;
  }
  if (sizeEl) sizeEl.textContent = `~${mb} MB`;
  if (lastInfo) {
    lastInfo.textContent = lb ? new Date(lb).toLocaleString('tr-TR') : 'henüz alınmadı';
  }
  if (pathEl) pathEl.textContent = stats.path || '—';

  if (badgeEl) {
    if (issues.length) {
      badgeEl.textContent = `${issues.length} uyarı · kontrol et`;
      badgeEl.className = 'sys-hero-badge warn';
    } else if (!lb) {
      badgeEl.textContent = 'Yedek önerilir';
      badgeEl.className = 'sys-hero-badge warn';
    } else {
      badgeEl.textContent = 'Veriler sağlıklı';
      badgeEl.className = 'sys-hero-badge ok';
    }
  }

  if (pulse) {
    const cells = [
      ['Teklif', c.quotes || 0],
      ['Müşteri', c.customers || 0],
      ['İş', c.jobs || 0],
      ['Gündelikçi', c.workers || 0],
      ['Görev', c.workerVisits || 0],
      ['Gider', c.expenses || 0],
      ['Sabit', c.overheads || 0],
    ];
    pulse.innerHTML = cells.map(([label, val]) =>
      `<div class="sys-pulse-item"><span>${escapeHtml(label)}</span><b>${val}</b></div>`
    ).join('');
  }

  if (box) {
    const issueHtml = issues.length
      ? `<div class="line"><span>Uyarılar</span><span class="expiry-warn">${issues.slice(0, 4).map(escapeHtml).join(' · ')}</span></div>`
      : `<div class="line"><span>Durum</span><span class="paid-amt">✓ Dosyalar sağlıklı</span></div>`;
    box.innerHTML = `
      <div class="line"><span>Toplam boyut</span><span>~${mb} MB</span></div>
      <div class="line"><span>Şablon</span><span>${c.templates || 0}</span></div>
      <div class="line"><span>Teklif / İş / Gündelikçi</span><span>${c.quotes || 0} / ${c.jobs || 0} / ${c.workers || 0}</span></div>
      ${issueHtml}
    `;
  }
}

async function resetAllLocalData() {
  if (!confirm('TÜM yerel veriler silinecek (teklif, müşteri, gider, iş, ayar, logo). Emin misiniz?')) return;
  if (!confirm('Bu işlem geri alınamaz. Son kez onaylıyor musunuz?')) return;
  const result = await invoke('reset-all-data');
  if (!result.success) { showToast('❌ Sıfırlama başarısız'); return; }
  allQuotes = [];
  allInvoices = [];
  allCustomers = [];
  allExpenses = [];
  allJobs = [];
  allOverheads = [];
  allWorkers = [];
  allWorkerVisits = [];
  selectedProfitQuoteId = null;
  editingExpenseId = null;
  editingOverheadId = null;
  editingWorkerId = null;
  editingWorkerVisitId = null;
  selectedWorkerId = null;
  selectedScheduleDate = null;
  editingJobId = null;
  companySettings = null;
  logoData = null;
  quoteCounter = 1;
  invoiceCounter = 1;
  await loadSettings();
  await loadLogo();
  await loadTemplates();
  await loadCustomers();
  await loadQuotes();
  await loadInvoices();
  await loadExpenses();
  await loadJobs();
  await loadOverheads();
  await loadWorkers();
  await loadWorkerVisits();
  updateLogoDisplay(null);
  calc();
  renderDashboard();
  refreshDataHealth();
  showToast('🗑 Tüm yerel veri sıfırlandı');
}

function applyTaxToPdf(taxOffice, taxNo) {
  const taxWrap = document.getElementById('pdf-bar-tax-wrap');
  if (taxOffice || taxNo) {
    taxWrap.style.display = '';
    document.getElementById('pdf-bar-tax-office').textContent = taxOffice || '—';
    document.getElementById('pdf-bar-tax-no').textContent = taxNo || '—';
  } else taxWrap.style.display = 'none';
}

function collectSettingsFromForm() {
  return {
    companyName: document.getElementById('setCompanyName')?.value || 'ZÜMRÜT VADİ TEMİZLİK',
    phone: document.getElementById('setPhone')?.value || '',
    address: document.getElementById('setAddress')?.value || '',
    taxOffice: document.getElementById('setTaxOffice')?.value || '',
    taxNo: document.getElementById('setTaxNo')?.value || '',
    email: document.getElementById('setEmail')?.value || '',
    iban: document.getElementById('setIban')?.value || '',
    slogan: document.getElementById('setSlogan')?.value || '',
    kdvRate: document.getElementById('setKdvRate')?.value ?? 20,
    defaults: {
      kdvMode: document.getElementById('setKdvMode')?.value || 'haric',
      validity: document.getElementById('setValidity')?.value || '7',
      depositPct: document.getElementById('setDepositPct')?.value || '30',
      paymentMethod: document.getElementById('setPaymentMethod')?.value || 'Havale / EFT',
      quoteStatus: document.getElementById('setQuoteStatus')?.value || 'Taslak',
      targetProfitPerJob: document.getElementById('setTargetProfit')?.value || String(MIN_TARGET_PROFIT_PER_JOB),
      monthlyJobsHint: document.getElementById('setMonthlyJobsHint')?.value || String(MIN_MONTHLY_JOBS),
      workerCommission: document.getElementById('setWorkerCommission')?.value || '500',
    },
    profitGoals: {
      targetJobs: parseInt(document.getElementById('setMonthGoalJobs')?.value || document.getElementById('pnlGoalJobs')?.value, 10) || 5,
      targetNet: parseFloat(document.getElementById('setMonthGoalNet')?.value || document.getElementById('pnlGoalNet')?.value) || 75000,
    },
    expenseTemplates: companySettings?.expenseTemplates || getDefaultExpenseTemplates(),
    pdfTexts: {
      quoteFooter: document.getElementById('setQuoteFooter')?.value || '',
      ribbon: document.getElementById('setPdfRibbon')?.value || '',
    },
    dashboard: companySettings?.dashboard || getDashboardPrefs(),
    ui: {
      historyView,
      customerView,
      historyGroup: historyGroupByCustomer,
    },
    lastBackupAt: companySettings?.lastBackupAt || null,
  };
}

async function saveSettings() {
  const settings = collectSettingsFromForm();
  await invoke('save-settings', settings);
  companySettings = settings;
  applySettings();
  persistUiPrefsToLocal();
  calc();
  updateNumeratorPreview();
  showToast('✅ Ayarlar kaydedildi');
}

async function persistUiPrefs() {
  if (!companySettings) companySettings = collectSettingsFromForm();
  companySettings.ui = {
    historyView,
    customerView,
    historyGroup: historyGroupByCustomer,
  };
  await invoke('save-settings', companySettings);
}

function persistUiPrefsToLocal() {
  localStorage.setItem('zv_history_view', historyView);
  localStorage.setItem('zv_inv_view', invoiceView);
  localStorage.setItem('zv_cust_view', customerView);
  localStorage.setItem('zv_history_group', historyGroupByCustomer ? '1' : '0');
  localStorage.setItem('zv_inv_group', invoiceGroupByCustomer ? '1' : '0');
}

function applyUiPrefsFromSettings() {
  const ui = companySettings?.ui;
  if (!ui) return;
  if (ui.historyView) historyView = ui.historyView;
  if (ui.customerView) customerView = ui.customerView;
  if (typeof ui.historyGroup === 'boolean') historyGroupByCustomer = ui.historyGroup;
  persistUiPrefsToLocal();
}

function fillSettingsForm(settings) {
  if (!settings) return;
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v ?? ''; };
  setVal('setCompanyName', settings.companyName || 'ZÜMRÜT VADİ TEMİZLİK');
  setVal('setPhone', settings.phone || '');
  setVal('setAddress', settings.address || '');
  setVal('setTaxOffice', settings.taxOffice || '');
  setVal('setTaxNo', settings.taxNo || '');
  setVal('setEmail', settings.email || '');
  setVal('setIban', settings.iban || '');
  setVal('setSlogan', settings.slogan || '');
  setVal('setKdvRate', settings.kdvRate ?? 20);
  const d = settings.defaults || {};
  setVal('setKdvMode', d.kdvMode || 'haric');
  setVal('setValidity', d.validity ?? '7');
  setVal('setDepositPct', d.depositPct ?? '30');
  setVal('setPaymentMethod', d.paymentMethod || 'Havale / EFT');
  setVal('setQuoteStatus', d.quoteStatus || 'Taslak');
  setVal('setTargetProfit', d.targetProfitPerJob ?? String(MIN_TARGET_PROFIT_PER_JOB));
  setVal('setMonthlyJobsHint', d.monthlyJobsHint ?? String(MIN_MONTHLY_JOBS));
  setVal('setWorkerCommission', d.workerCommission ?? '500');
  const goals = settings.profitGoals || {};
  setVal('setMonthGoalJobs', goals.targetJobs ?? 5);
  setVal('setMonthGoalNet', goals.targetNet ?? 75000);
  setVal('pnlGoalJobs', goals.targetJobs ?? 5);
  setVal('pnlGoalNet', goals.targetNet ?? 75000);
  if (!Array.isArray(settings.expenseTemplates) || !settings.expenseTemplates.length) {
    settings.expenseTemplates = getDefaultExpenseTemplates();
  }
  const p = settings.pdfTexts || {};
  setVal('setQuoteFooter', p.quoteFooter || '');
  setVal('setPdfRibbon', p.ribbon || '');
}

async function loadSettings() {
  const settings = await invoke('load-settings');
  if (settings) {
    companySettings = settings;
    if (!companySettings.profitGoals) {
      companySettings.profitGoals = { targetJobs: 5, targetNet: 75000 };
    }
    if (!Array.isArray(companySettings.expenseTemplates) || !companySettings.expenseTemplates.length) {
      companySettings.expenseTemplates = getDefaultExpenseTemplates();
    }
    fillSettingsForm(companySettings);
    applyUiPrefsFromSettings();
    applySettings();
  } else {
    companySettings = collectSettingsFromForm();
  }
  updateNumeratorPreview();
}

function updateNumeratorPreview() {
  const qNo = `ZV-${new Date().getFullYear()}-${String(quoteCounter).padStart(3, '0')}`;
  const qEl = document.getElementById('setNextQuoteNo');
  if (qEl) qEl.value = qNo;
  const qPill = document.getElementById('defNextQuotePill');
  if (qPill) qPill.textContent = `Teklif ${qNo}`;
}

function refreshDefaultsSummary() {
  const box = document.getElementById('defSummaryChips');
  if (!box) return;
  const kdv = document.getElementById('setKdvRate')?.value || '20';
  const mode = document.getElementById('setKdvMode')?.value === 'dahil' ? 'KDV dahil' : 'KDV hariç';
  const validity = document.getElementById('setValidity')?.value || '7';
  const deposit = document.getElementById('setDepositPct')?.value || '0';
  const commission = document.getElementById('setWorkerCommission')?.value || '500';
  const target = document.getElementById('setTargetProfit')?.value || '15000';
  const chips = [
    [`KDV %${kdv}`, mode],
    [`${validity} gün`, 'geçerlilik'],
    [`%${deposit}`, 'kapora'],
    [formatMoneyShort(parseFloat(commission) || 0), 'komisyon'],
    [formatMoneyShort(parseFloat(target) || 0), 'hedef / iş'],
  ];
  box.innerHTML = chips.map(([main, sub]) =>
    `<div class="def-chip"><b>${escapeHtml(main)}</b><span>${escapeHtml(sub)}</span></div>`
  ).join('');
  updateNumeratorPreview();
}

function applySettings() {
  if (!companySettings) return;
  const name = companySettings.companyName || 'ZÜMRÜT VADİ TEMİZLİK';
  const slogan = companySettings.slogan || 'Şeffaf Operasyonel Fiyatlandırma Sistemi';
  const headerName = document.getElementById('headerCompanyName');
  if (headerName) headerName.textContent = name;
  refreshTitlebarSub();
  document.getElementById('pdfCompanyName').textContent = name;
  document.getElementById('pdf-sig-company').textContent = name;
    document.getElementById('pdf-bar-address').textContent = companySettings.address || '—';
    document.getElementById('pdf-bar-phone').textContent = companySettings.phone || '—';
    document.getElementById('pdf-bar-email').textContent = companySettings.email || '—';
    document.getElementById('pdf-bar-iban').textContent = companySettings.iban || '—';
  applyTaxToPdf(companySettings.taxOffice, companySettings.taxNo);
  updateKdvButtonLabels();
  applyPdfBrandTexts();
  previewSettingsBrandCard();
}

function previewSettingsBrandCard() {
  const name = document.getElementById('setCompanyName')?.value || companySettings?.companyName || 'ZÜMRÜT VADİ TEMİZLİK';
  const slogan = document.getElementById('setSlogan')?.value || companySettings?.slogan || 'Şeffaf Operasyonel Fiyatlandırma Sistemi';
  const phone = document.getElementById('setPhone')?.value || companySettings?.phone || '';
  const email = document.getElementById('setEmail')?.value || companySettings?.email || '';
  const address = document.getElementById('setAddress')?.value || companySettings?.address || '';
  const iban = document.getElementById('setIban')?.value || companySettings?.iban || '';
  const taxOffice = document.getElementById('setTaxOffice')?.value || companySettings?.taxOffice || '';
  const taxNo = document.getElementById('setTaxNo')?.value || companySettings?.taxNo || '';
  const setText = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };

  setText('sbpName', name);
  setText('sbpSlogan', slogan || '—');
  setText('sbpPhone', phone || '—');
  setText('sbpEmail', email || '—');
  setText('sbpAddress', address || '—');
  setText('sbpIban', iban || '—');
  setText('sbpTax', [taxOffice, taxNo].filter(Boolean).join(' · ') || '—');
  setText('sbpMeta', [phone, email, address].filter(Boolean).join(' · ') || '—');

  const taxWrap = document.getElementById('sbpTaxWrap');
  if (taxWrap) taxWrap.style.display = (taxOffice || taxNo) ? '' : 'none';

  const sbpLogo = document.getElementById('sbpLogo');
  if (sbpLogo) {
    if (logoData) sbpLogo.innerHTML = `<img src="${logoData}" alt="Logo">`;
    else sbpLogo.textContent = '💎';
  }
}

function previewSettings() {
  const companyName = document.getElementById('setCompanyName')?.value;
  if (document.getElementById('pdfCompanyName')) {
  document.getElementById('pdfCompanyName').textContent = companyName || 'ZÜMRÜT VADİ TEMİZLİK';
  }
  if (document.getElementById('pdf-sig-company')) {
  document.getElementById('pdf-sig-company').textContent = companyName || 'Zümrüt Vadi Temizlik';
  }
  const addr = document.getElementById('setAddress')?.value;
  const phone = document.getElementById('setPhone')?.value;
  const email = document.getElementById('setEmail')?.value;
  const iban = document.getElementById('setIban')?.value;
  if (document.getElementById('pdf-bar-address')) document.getElementById('pdf-bar-address').textContent = addr || '—';
  if (document.getElementById('pdf-bar-phone')) document.getElementById('pdf-bar-phone').textContent = phone || '—';
  if (document.getElementById('pdf-bar-email')) document.getElementById('pdf-bar-email').textContent = email || '—';
  if (document.getElementById('pdf-bar-iban')) document.getElementById('pdf-bar-iban').textContent = iban || '—';
  applyTaxToPdf(document.getElementById('setTaxOffice')?.value, document.getElementById('setTaxNo')?.value);
  updateKdvButtonLabels();
  previewSettingsBrandCard();
  calc();
}

function compressLogoDataUrl(dataUrl, maxEdge = 512, quality = 0.82) {
  return new Promise((resolve) => {
    if (!dataUrl || typeof dataUrl !== 'string') return resolve(null);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxEdge / Math.max(img.width || 1, img.height || 1));
        const w = Math.max(1, Math.round((img.width || 1) * scale));
        const h = Math.max(1, Math.round((img.height || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        const out = canvas.toDataURL('image/jpeg', quality);
        // Eski veri daha küçükse onu koru
        if (dataUrl.length < out.length && dataUrl.length < 180000) resolve(dataUrl);
        else resolve(out);
      } catch (_) {
        resolve(dataUrl);
      }
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

function logoRawFromDataUrl(dataUrl) {
  if (!dataUrl) return '';
  const i = dataUrl.indexOf(',');
  return i >= 0 ? dataUrl.slice(i + 1) : dataUrl;
}

async function handleLogo(event) {
  const file = event.target.files[0];
  if (!file) return;
  if (file.size > 2.5 * 1024 * 1024) {
    showToast('❌ Logo çok büyük (max ~2MB)');
    event.target.value = '';
    return;
  }
  const reader = new FileReader();
  reader.onload = async (e) => {
    const compressed = await compressLogoDataUrl(e.target.result);
    const raw = logoRawFromDataUrl(compressed);
    await invoke('save-logo', raw);
    logoData = compressed;
    updateLogoDisplay(logoData);
    showToast('✅ Logo kaydedildi');
  };
  reader.readAsDataURL(file);
}

async function removeLogo() {
  if (!confirm('Logo kaldırılsın mı?')) return;
  await invoke('delete-logo');
  logoData = null;
  updateLogoDisplay(null);
  showToast('🗑 Logo kaldırıldı');
}

async function loadLogo() {
  const logoBase64 = await invoke('load-logo');
  if (!logoBase64) return;
  let dataUrl = logoBase64.startsWith('data:')
    ? logoBase64
    : ('data:image/png;base64,' + logoBase64);
  // Şişkin logoyu bir kez sıkıştırıp geri yaz
  if (logoBase64.length > 180000) {
    const compressed = await compressLogoDataUrl(dataUrl);
    if (compressed && logoRawFromDataUrl(compressed).length < logoBase64.length) {
      await invoke('save-logo', logoRawFromDataUrl(compressed));
      dataUrl = compressed;
    }
  }
  logoData = dataUrl;
  updateLogoDisplay(logoData);
}

function updateLogoDisplay(src) {
  if (src) {
  const img = `<img src="${src}" alt="Logo">`;
  document.getElementById('headerLogo').innerHTML = img;
  document.getElementById('pdfLogo').innerHTML = img;
    const logoPreview = document.getElementById('logoPreview');
    if (logoPreview) logoPreview.innerHTML = img;
    const invLogo = document.getElementById('invLogo');
    if (invLogo) invLogo.innerHTML = img;
    const sbpLogo = document.getElementById('sbpLogo');
    if (sbpLogo) sbpLogo.innerHTML = img;
  } else {
    document.getElementById('headerLogo').textContent = '💎';
    document.getElementById('pdfLogo').textContent = '💎';
    const logoPreview = document.getElementById('logoPreview');
    if (logoPreview) logoPreview.textContent = '💎';
    const invLogo = document.getElementById('invLogo');
    if (invLogo) invLogo.textContent = '💎';
    const sbpLogo = document.getElementById('sbpLogo');
    if (sbpLogo) sbpLogo.textContent = '💎';
  }
}

/* —— Kârlılık / Giderler —— */
const EXPENSE_CATEGORIES = ['Malzeme', 'İşçilik', 'Ulaşım', 'Ekipman', 'Diğer'];

function getDefaultExpenseTemplates() {
  return [
    {
      id: 'tpl-standart',
      name: 'Standart iş',
      items: [
        { category: 'Ulaşım', description: 'Mazot / ulaşım', amount: 800 },
        { category: 'Malzeme', description: 'Kimyasal / sarf', amount: 600 },
        { category: 'İşçilik', description: 'Yemek / destek', amount: 400 },
      ],
    },
    {
      id: 'tpl-genis',
      name: 'Villa / geniş',
      items: [
        { category: 'Ulaşım', description: 'Mazot', amount: 1200 },
        { category: 'Malzeme', description: 'Kimyasal set', amount: 1500 },
        { category: 'İşçilik', description: 'Ek personel yemek', amount: 800 },
        { category: 'Ekipman', description: 'Ekipman amortisman', amount: 500 },
      ],
    },
    {
      id: 'tpl-ofis',
      name: 'Ofis',
      items: [
        { category: 'Ulaşım', description: 'Ulaşım', amount: 500 },
        { category: 'Malzeme', description: 'Ofis temizlik malzemesi', amount: 700 },
      ],
    },
  ];
}

function getExpenseTemplates() {
  const list = companySettings?.expenseTemplates;
  if (Array.isArray(list) && list.length) return list;
  return getDefaultExpenseTemplates();
}

function getProfitGoals() {
  const g = companySettings?.profitGoals || {};
  const jobs = parseInt(g.targetJobs, 10);
  const net = parseFloat(g.targetNet);
  return {
    targetJobs: !isNaN(jobs) && jobs > 0 ? jobs : 5,
    targetNet: !isNaN(net) && net >= 0 ? net : 75000,
  };
}

async function saveProfitGoalsFromUi() {
  const jobs = Math.max(1, parseInt(document.getElementById('pnlGoalJobs')?.value, 10) || 5);
  const net = Math.max(0, parseFloat(document.getElementById('pnlGoalNet')?.value) || 0);
  if (!companySettings) companySettings = collectSettingsFromForm();
  companySettings.profitGoals = { targetJobs: jobs, targetNet: net };
  const setJobs = document.getElementById('setMonthGoalJobs');
  const setNet = document.getElementById('setMonthGoalNet');
  if (setJobs) setJobs.value = String(jobs);
  if (setNet) setNet.value = String(net);
  await invoke('save-settings', companySettings);
  renderMonthlyPnl();
  showToast('✅ Aylık hedefler kaydedildi');
}

function classifyJobMargin(quote, fixedShare) {
  const p = getQuoteProfit(quote);
  if (!p.isConfirmed) return { flag: null, fullNet: p.net, margin: null };
  const fullNet = p.net - (fixedShare || 0);
  const margin = p.revenue > 0 ? fullNet / p.revenue : null;
  const target = getTargetProfitPerJob();
  if (fullNet < 0) return { flag: 'loss', fullNet, margin };
  if ((margin != null && margin < 0.15) || fullNet < target * 0.35) {
    return { flag: 'thin', fullNet, margin };
  }
  return { flag: null, fullNet, margin };
}

function renderExpenseTemplateChips() {
  const box = document.getElementById('expTemplateChips');
  if (!box) return;
  const templates = getExpenseTemplates();
  box.innerHTML = templates.map(t => {
    const sum = (t.items || []).reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
    return `<button type="button" data-tpl="${escapeHtml(t.id)}" title="${escapeHtml(formatMoneyShort(sum))}">${escapeHtml(t.name)}</button>`;
  }).join('');
  box.querySelectorAll('button').forEach(btn => {
    btn.addEventListener('click', () => applyExpenseTemplate(btn.dataset.tpl));
  });
}

async function applyExpenseTemplate(templateId) {
  if (!selectedProfitQuoteId) {
    showToast('❌ Önce bir iş seçin');
    return;
  }
  const tpl = getExpenseTemplates().find(t => String(t.id) === String(templateId));
  if (!tpl?.items?.length) return;
  if (!confirm(`“${tpl.name}” şablonundaki ${tpl.items.length} gider bu işe eklensin mi?`)) return;
  const today = toIsoDate(new Date());
  for (const item of tpl.items) {
    const expenseData = {
      id: 'exp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7),
      quoteId: selectedProfitQuoteId,
      date: today,
      category: EXPENSE_CATEGORIES.includes(item.category) ? item.category : 'Diğer',
      description: item.description || tpl.name,
      amount: Math.max(0, parseFloat(item.amount) || 0),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await invoke('save-expense', expenseData);
  }
  await loadExpenses();
  renderProfitTab();
  showToast(`✅ ${tpl.name} şablonu eklendi`);
}

function buildPnlActions(cur, from) {
  const actions = [];
  const goals = getProfitGoals();
  const jobsLeft = Math.max(0, goals.targetJobs - cur.confirmedCount);
  const netLeft = Math.max(0, goals.targetNet - cur.net);
  const ticket = getTypicalTicketForCoach(cur);
  const lossJobs = cur.quotes.filter(q => {
    if (!isQuoteConfirmed(q)) return false;
    return classifyJobMargin(q, cur.fixedPerJob).flag === 'loss';
  });
  const thinJobs = cur.quotes.filter(q => {
    if (!isQuoteConfirmed(q)) return false;
    return classifyJobMargin(q, cur.fixedPerJob).flag === 'thin';
  });
  const potentialQuotes = cur.quotes.filter(q => isQuotePotential(q));

  if (jobsLeft > 0 || netLeft > 0) {
    const needJobs = ticket > 0 ? Math.max(jobsLeft, Math.ceil(netLeft / ticket)) : jobsLeft;
    actions.push({
      level: cur.net < 0 ? 'urgent' : 'warn',
      title: `Hedefe ${needJobs} iş daha`,
      detail: `İş hedefi ${goals.targetJobs}, net hedef ${formatMoneyShort(goals.targetNet)}. Kalan net ~${formatMoneyShort(netLeft)}.`,
      cta: 'Teklif',
      run: () => showTab('create', { target: document.querySelector('[data-tab="create"]') }),
    });
  }
  if (potentialQuotes.length) {
    actions.push({
      level: 'warn',
      title: `${potentialQuotes.length} potansiyel teklif bekliyor`,
      detail: `Havuz: ${formatMoneyShort(cur.potential)}. Onaylanırsa kâra yazılır.`,
      cta: 'Geçmiş',
      run: () => showTab('history', { target: document.querySelector('[data-tab="history"]') }),
    });
  }
  if (lossJobs.length) {
    actions.push({
      level: 'urgent',
      title: `${lossJobs.length} iş sabit payı karşılamıyor`,
      detail: lossJobs.slice(0, 2).map(q => q.clientName || q.quoteNo).join(', ') + (lossJobs.length > 2 ? '…' : ''),
      cta: 'İşe git',
      run: () => openProfitJob(lossJobs[0].id),
    });
  } else if (thinJobs.length) {
    actions.push({
      level: 'warn',
      title: `${thinJobs.length} işte ince marj`,
      detail: 'Tam yük sonrası kâr hedefinin altında.',
      cta: 'İncele',
      run: () => openProfitJob(thinJobs[0].id),
    });
  }
  if (!actions.length) {
    actions.push({
      level: '',
      title: 'Bu ay dengeli görünüyor',
      detail: 'Hedef ve marj tarafında acil aksiyon yok.',
      cta: null,
      run: null,
    });
  }
  return actions.slice(0, 4);
}

function renderPnlActions(cur, from) {
  const box = document.getElementById('pnlActions');
  if (!box) return;
  const actions = buildPnlActions(cur, from);
  box.innerHTML = actions.map((a, idx) => `
    <div class="pnl-action-item ${a.level || ''}" data-idx="${idx}">
      <div>
        <b>${escapeHtml(a.title)}</b>
        <span>${escapeHtml(a.detail)}</span>
      </div>
      ${a.cta ? `<button type="button" class="filter-clear-btn" data-act="${idx}">${escapeHtml(a.cta)}</button>` : ''}
    </div>`).join('');
  box.querySelectorAll('button[data-act]').forEach(btn => {
    btn.addEventListener('click', () => {
      const a = actions[Number(btn.dataset.act)];
      if (a?.run) a.run();
    });
  });
}

function renderPnlTargets(cur) {
  const goals = getProfitGoals();
  const jobsEl = document.getElementById('pnlGoalJobs');
  const netEl = document.getElementById('pnlGoalNet');
  if (jobsEl && document.activeElement !== jobsEl) jobsEl.value = String(goals.targetJobs);
  if (netEl && document.activeElement !== netEl) netEl.value = String(goals.targetNet);

  const jobsPct = Math.max(0, Math.min(100, Math.round((cur.confirmedCount / Math.max(1, goals.targetJobs)) * 100)));
  const netPct = Math.max(0, Math.min(100, Math.round((Math.max(0, cur.net) / Math.max(1, goals.targetNet)) * 100)));
  const jobsFill = document.getElementById('pnlGoalJobsFill');
  const netFill = document.getElementById('pnlGoalNetFill');
  if (jobsFill) {
    jobsFill.style.width = `${jobsPct}%`;
    jobsFill.className = jobsPct < 50 ? 'low' : jobsPct < 85 ? 'mid' : '';
  }
  if (netFill) {
    netFill.style.width = `${cur.net < 0 ? 0 : netPct}%`;
    netFill.className = cur.net < 0 || netPct < 50 ? 'low' : netPct < 85 ? 'mid' : '';
  }
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('pnlGoalJobsLabel', `${cur.confirmedCount} / ${goals.targetJobs}`);
  set('pnlGoalNetLabel', `${formatMoneyShort(cur.net)} / ${formatMoneyShort(goals.targetNet)}`);
  const jobsLeft = Math.max(0, goals.targetJobs - cur.confirmedCount);
  const netLeft = Math.max(0, goals.targetNet - cur.net);
  set('pnlTargetHint', jobsLeft || netLeft
    ? `Kalan: ${jobsLeft} iş · ${formatMoneyShort(netLeft)} net`
    : 'Aylık hedefler tamam');
}

function renderPnlCashCards() {
  /* Fatura/tahsilat kaldırıldı — nakit kartları kullanılmıyor */
}

function renderPnlServiceFloors(quotes, monthFrom) {
  const body = document.getElementById('pnlServiceFloorBody');
  if (!body) return;
  const avgCost = getAverageConfirmedJobCost();
  const counts = {};
  quotes.filter(q => isQuoteConfirmed(q)).forEach(q => {
    const key = q.serviceType || '—';
    counts[key] = (counts[key] || 0) + 1;
  });
  let services = Object.keys(counts);
  if (!services.length) {
    services = Object.keys(CATALOG?.presets || {}).slice(0, 6);
  }
  if (!services.length) {
    body.innerHTML = '<tr><td colspan="5" class="muted-cell">Hizmet verisi yok</td></tr>';
    return;
  }
  const rows = services.map(name => {
    const info = computeSuggestedFloor(avgCost, monthFrom, name === '—' ? '' : name);
    return {
      name,
      hist: info.histAnchor || 0,
      costFloor: info.costFloor,
      floor: info.floor,
      count: counts[name] || info.hist.count || 0,
    };
  }).sort((a, b) => b.floor - a.floor).slice(0, 10);

  body.innerHTML = rows.map(r => `
    <tr>
      <td>${escapeHtml(r.name)}</td>
      <td>${r.hist ? formatMoneyShort(r.hist) : '—'}</td>
      <td>${formatMoneyShort(r.costFloor)}</td>
      <td class="paid-amt">${formatMoneyShort(r.floor)}</td>
      <td>${r.count}</td>
    </tr>`).join('');
}

function syncScenarioFromAdvice() {
  const jobs = parseInt(document.getElementById('priceJobCount')?.value, 10) || 5;
  const target = parseFloat(document.getElementById('priceTargetProfit')?.value) || MIN_TARGET_PROFIT_PER_JOB;
  const cost = parseFloat(document.getElementById('priceJobCost')?.value) || 0;
  const setRange = (id, v) => { const el = document.getElementById(id); if (el && document.activeElement !== el) el.value = String(v); };
  setRange('scJobs', Math.max(1, Math.min(20, jobs)));
  setRange('scTarget', Math.max(5000, Math.min(50000, target)));
  setRange('scCost', Math.max(0, Math.min(30000, cost)));
}

function renderPnlScenario() {
  const { from } = getPnlMonthRange();
  const overhead = getOverheadTotalForMonth(from);
  const jobs = Math.max(1, parseInt(document.getElementById('scJobs')?.value, 10) || 5);
  const target = Math.max(0, parseFloat(document.getElementById('scTarget')?.value) || 0);
  const cost = Math.max(0, parseFloat(document.getElementById('scCost')?.value) || 0);
  const setTxt = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setTxt('scJobsVal', String(jobs));
  setTxt('scTargetVal', formatMoneyShort(target));
  setTxt('scCostVal', formatMoneyShort(cost));

  const fixedPerJob = overhead / jobs;
  const floor = fixedPerJob + cost + target;
  const monthRevenue = jobs * floor;
  const monthJobCost = jobs * cost;
  const monthNet = monthRevenue - monthJobCost - overhead; // == jobs * target
  const goals = getProfitGoals();
  const box = document.getElementById('pnlScenarioResult');
  if (!box) return;
  const goalHit = monthNet >= goals.targetNet && jobs >= goals.targetJobs;
  box.innerHTML = `
    Önerilen taban <b>${formatMoneyShort(floor)}</b> / iş<br>
    Ay ciro ~<b>${formatMoneyShort(monthRevenue)}</b> · gider ~<b>${formatMoneyShort(monthJobCost + overhead)}</b><br>
    Ay net ~<b class="${monthNet >= 0 ? 'pos' : 'warn'}">${formatMoneyShort(monthNet)}</b>
    ${goalHit ? ' · <span class="pos">aylık hedefi karşılar</span>' : ` · <span class="warn">hedefe ${formatMoneyShort(Math.max(0, goals.targetNet - monthNet))} kaldı</span>`}
  `;
}

async function loadExpenses() {
  allExpenses = await invoke('load-expenses') || [];
  if (!Array.isArray(allExpenses)) allExpenses = [];
  expensesByQuoteId = null;
  monthPnLCache = new Map();
  customerStatsCache = new Map();
}

function getExpensesForQuote(quoteId) {
  const key = String(quoteId);
  if (!expensesByQuoteId) {
    expensesByQuoteId = new Map();
    allExpenses.forEach(e => {
      const k = String(e.quoteId);
      if (!expensesByQuoteId.has(k)) expensesByQuoteId.set(k, []);
      expensesByQuoteId.get(k).push(e);
    });
  }
  return expensesByQuoteId.get(key) || [];
}

function getExpenseTotalForQuote(quoteId) {
  return getExpensesForQuote(quoteId).reduce((s, e) => s + (parseFloat(e.amount) || 0), 0);
}

function isQuoteConfirmed(quote) {
  return (quote?.status || '') === 'Onaylandı';
}

function isQuotePotential(quote) {
  return POTENTIAL_STATUSES.includes(quote?.status || '');
}

function getQuoteProfit(quote) {
  const revenue = parseMoney(quote?.total);
  const expense = getExpenseTotalForQuote(quote?.id);
  const confirmed = isQuoteConfirmed(quote);
  const potential = isQuotePotential(quote);
  const net = revenue - expense;
  const pct = revenue > 0 ? (net / revenue) * 100 : null;
  return {
    revenue,
    expense,
    net,
    pct,
    isConfirmed: confirmed,
    isPotential: potential,
    confirmedRevenue: confirmed ? revenue : 0,
    potentialRevenue: potential ? revenue : 0,
    confirmedNet: confirmed ? net : 0,
  };
}

const MIN_MONTHLY_JOBS = 5;
const MIN_TARGET_PROFIT_PER_JOB = 15000;

function getTargetProfitPerJob() {
  const fromSettings = parseFloat(companySettings?.defaults?.targetProfitPerJob);
  if (!isNaN(fromSettings) && fromSettings > 0) {
    return Math.max(MIN_TARGET_PROFIT_PER_JOB, fromSettings);
  }
  const fromInput = parseFloat(document.getElementById('priceTargetProfit')?.value);
  if (!isNaN(fromInput) && fromInput > 0) {
    return Math.max(MIN_TARGET_PROFIT_PER_JOB, fromInput);
  }
  return MIN_TARGET_PROFIT_PER_JOB;
}

function getSettingsJobsHint() {
  const n = parseInt(companySettings?.defaults?.monthlyJobsHint, 10);
  if (!isNaN(n) && n > 0) return Math.max(MIN_MONTHLY_JOBS, n);
  return MIN_MONTHLY_JOBS;
}

function countConfirmedQuotesInMonth(year, monthIndex) {
  const from = new Date(year, monthIndex, 1);
  const to = endOfDay(new Date(year, monthIndex + 1, 0));
  return allQuotes.filter(q => {
    if (q.archived || !isQuoteConfirmed(q)) return false;
    const d = parseTurkishDate(q.date);
    return d && d >= from && d <= to;
  }).length;
}

function countPlannedJobsInMonth(year, monthIndex) {
  const prefix = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
  return allJobs.filter(j => j.status === 'Planlandı' && String(j.date || '').startsWith(prefix)).length;
}

function getEstimatedMonthlyJobCount(monthFrom = new Date()) {
  const y = monthFrom.getFullYear();
  const m = monthFrom.getMonth();
  const planned = countPlannedJobsInMonth(y, m);
  let sum = 0;
  for (let i = 1; i <= 3; i++) {
    const d = new Date(y, m - i, 1);
    sum += countConfirmedQuotesInMonth(d.getFullYear(), d.getMonth());
  }
  const avg = Math.round(sum / 3);
  const hint = getSettingsJobsHint();
  // Fiyat bölüşümü için sağlıklı aylık yük: 1 planlı işe düşüp sabitleri şişirme
  const histOrHint = Math.max(avg || 0, hint, MIN_MONTHLY_JOBS);
  if (planned >= MIN_MONTHLY_JOBS) return Math.max(planned, histOrHint);
  return histOrHint;
}

function getAverageConfirmedJobCost() {
  const confirmed = allQuotes.filter(q => !q.archived && isQuoteConfirmed(q));
  const withExp = confirmed.filter(q => getExpenseTotalForQuote(q.id) > 0);
  if (withExp.length) {
    const total = withExp.reduce((s, q) => s + getExpenseTotalForQuote(q.id), 0);
    return Math.round(total / withExp.length);
  }
  if (confirmed.length) {
    const total = confirmed.reduce((s, q) => s + parseMoney(q.total), 0);
    return Math.round((total / confirmed.length) * 0.35);
  }
  return 5000;
}

function getFixedSharePerJob(monthFrom = new Date()) {
  const overhead = getOverheadTotalForMonth(monthFrom);
  const jobs = getEstimatedMonthlyJobCount(monthFrom);
  return { overhead, jobs, fixedPerJob: overhead / jobs };
}

function getHistoricalPriceStats(serviceType) {
  const now = Date.now();
  const day = 86400000;
  let pool = allQuotes.filter(q => !q.archived && isQuoteConfirmed(q) && parseMoney(q.total) > 0);
  let serviceMatched = false;
  if (serviceType) {
    const same = pool.filter(q => (q.serviceType || '') === serviceType);
    if (same.length >= 2) {
      pool = same;
      serviceMatched = true;
    }
  }
  const kdvRate = getKdvRate();
  const scored = pool.map(q => {
    const d = parseTurkishDate(q.date);
    const ageDays = d ? Math.max(0, (now - d.getTime()) / day) : 365;
    const weight = ageDays <= 90 ? 3 : ageDays <= 180 ? 2 : 1;
    const grand = parseMoney(q.total);
    // Geçmiş toplamlar genelde KDV'li; taban fiyat maliyet tarafı KDV'siz
    const pretax = kdvRate > 0 ? grand / (1 + kdvRate) : grand;
    return { total: pretax, weight, date: d };
  });

  if (!scored.length) {
    return { count: 0, avg: 0, median: 0, recentAvg: 0, min: 0, max: 0, serviceMatched: false };
  }

  const wSum = scored.reduce((s, x) => s + x.weight, 0);
  const avg = scored.reduce((s, x) => s + x.total * x.weight, 0) / wSum;
  const byTotal = scored.map(x => x.total).sort((a, b) => a - b);
  const mid = Math.floor(byTotal.length / 2);
  const median = byTotal.length % 2 ? byTotal[mid] : (byTotal[mid - 1] + byTotal[mid]) / 2;
  const recent = scored.filter(x => x.date && (now - x.date.getTime()) / day <= 120);
  const recentAvg = recent.length
    ? recent.reduce((s, x) => s + x.total, 0) / recent.length
    : avg;
  return {
    count: scored.length,
    avg: Math.round(avg),
    median: Math.round(median),
    recentAvg: Math.round(recentAvg),
    min: byTotal[0],
    max: byTotal[byTotal.length - 1],
    serviceMatched,
  };
}

function getAverageHistoricalTicket(serviceType) {
  const stats = getHistoricalPriceStats(serviceType);
  if (stats.count >= 2) return stats.recentAvg || stats.avg;
  if (stats.count === 1) return stats.avg;
  return 0;
}

function computeSuggestedFloor(jobCost, monthFrom = new Date(), serviceType = '') {
  const target = getTargetProfitPerJob();
  const { overhead, jobs, fixedPerJob } = getFixedSharePerJob(monthFrom);
  const cost = Math.max(0, jobCost || 0);
  const costFloor = fixedPerJob + cost + target;
  const hist = getHistoricalPriceStats(serviceType);
  const histAnchor = hist.count >= 2 ? hist.recentAvg : (hist.count === 1 ? hist.avg : 0);

  // Maliyet tabanı asla altına inilmez; geçmiş fiyatlarla güçlendirilir
  let floor = costFloor;
  let mode = 'cost';
  if (histAnchor > 0) {
    const blended = Math.round(costFloor * 0.45 + histAnchor * 0.55);
    floor = Math.max(costFloor, blended);
    mode = histAnchor >= costFloor ? 'history' : 'blend';
  }

  return {
    floor: Math.round(floor),
    costFloor: Math.round(costFloor),
    histAnchor: Math.round(histAnchor),
    hist,
    fixedPerJob,
    jobCost: cost,
    target,
    overhead,
    jobs,
    mode,
  };
}

function updateQuoteFloorBanner(fin) {
  const box = document.getElementById('quoteFloorBox');
  const amountEl = document.getElementById('quoteFloorAmount');
  const hintEl = document.getElementById('quoteFloorHint');
  const warnEl = document.getElementById('quoteFloorWarn');
  if (!box || !amountEl) return;

  const serviceType = document.getElementById('serviceType')?.value || '';
  const jobCost = fin?.subtotal || 0;
  const info = computeSuggestedFloor(jobCost, new Date(), serviceType);
  amountEl.textContent = formatMoneyShort(info.floor);

  if (hintEl) {
    const bits = [];
    bits.push(`Maliyet tabanı ${formatMoneyShort(info.costFloor)}`);
    if (info.hist.count >= 1) {
      bits.push(`geçmiş ${info.hist.serviceMatched ? 'bu hizmet' : 'ort.'} ${formatMoneyShort(info.histAnchor)} (${info.hist.count} iş)`);
    } else {
      bits.push('henüz yeterli geçmiş yok — maliyet + sabit pay');
    }
    bits.push(`~${info.jobs} iş/ay`);
    hintEl.textContent = bits.join(' · ');
  }

  const total = fin?.afterDiscount != null
    ? fin.afterDiscount
    : Math.max(0, (fin?.subtotal || 0) - (fin?.discountAmount || 0));
  const gap = info.floor - total;
  box.classList.remove('below', 'far-below');
  if (warnEl) warnEl.style.display = 'none';

  if (total + 0.01 < info.floor) {
    const ratio = info.floor > 0 ? total / info.floor : 1;
    box.classList.add(ratio < 0.85 ? 'far-below' : 'below');
    if (warnEl) {
      warnEl.style.display = '';
      if (info.hist.count >= 2 && total < info.histAnchor * 0.9) {
        warnEl.textContent = `Geçmiş ortalamanın altında (−${formatMoneyShort(info.histAnchor - total)}). Taban: ${formatMoneyShort(info.floor)}.`;
      } else if (ratio < 0.85) {
        warnEl.textContent = `Ciddi düşük (−${formatMoneyShort(gap)}). Sabit gider + kâr hedefi zorlanır.`;
      } else {
        warnEl.textContent = `Önerilen tabanın biraz altında (−${formatMoneyShort(gap)}).`;
      }
    }
  } else if (info.hist.count >= 2 && total >= info.floor) {
    if (warnEl && total < info.hist.avg * 0.97) {
      warnEl.style.display = '';
      warnEl.textContent = `Tabanı geçtin; yine de genel geçmiş ortalaman (${formatMoneyShort(info.hist.avg)}) biraz daha yüksek.`;
      box.classList.add('below');
    }
  }
}

function aggregateExpenseCategories(expenses) {
  const map = {};
  EXPENSE_CATEGORIES.forEach(c => { map[c] = 0; });
  (expenses || []).forEach(e => {
    const cat = EXPENSE_CATEGORIES.includes(e.category) ? e.category : 'Diğer';
    map[cat] = (map[cat] || 0) + (parseFloat(e.amount) || 0);
  });
  const total = Object.values(map).reduce((s, n) => s + n, 0);
  return { map, total };
}

function renderCategoryChips(targetEl, expenses, opts = {}) {
  if (!targetEl) return;
  const { map, total } = aggregateExpenseCategories(expenses);
  const entries = Object.entries(map).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  if (!entries.length) {
    targetEl.innerHTML = opts.emptyHtml || '';
    return;
  }
  if (opts.mode === 'tags') {
    targetEl.innerHTML = entries.map(([cat, amt]) =>
      `<span class="tag">${escapeHtml(cat)} <b>${formatMoneyShort(amt)}</b></span>`
    ).join('');
    return;
  }
  targetEl.innerHTML = entries.map(([cat, amt]) => {
    const pct = total > 0 ? Math.round((amt / total) * 100) : 0;
    return `<div class="profit-cat-chip"><span>${escapeHtml(cat)}</span><b>${formatMoneyShort(amt)}</b>
      <div class="profit-cat-bar"><i style="width:${pct}%"></i></div></div>`;
  }).join('');
}

function isoToTr(iso) {
  if (!iso) return '—';
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  return iso;
}

function getProfitPeriodRange() {
  const key = document.getElementById('profitPeriod')?.value || 'all';
  if (key === 'all') return null;
  if (key === 'custom') {
    const f = document.getElementById('profitFrom')?.value;
    const t = document.getElementById('profitTo')?.value;
    return {
      from: f ? startOfDay(new Date(f)) : new Date(2000, 0, 1),
      to: t ? endOfDay(new Date(t)) : endOfDay(new Date()),
    };
  }
  const { from, to } = getPeriodRanges(key);
  return { from, to };
}

function onProfitPeriodChange() {
  const isCustom = document.getElementById('profitPeriod')?.value === 'custom';
  const box = document.getElementById('profitCustomDates');
  if (box) box.style.display = isCustom ? '' : 'none';
  onProfitFilterChange();
}

const onProfitFilterChangeDebounced = debounce(() => onProfitFilterChange(), 220);

function onProfitFilterChange() {
  renderProfitTab();
}

function clearProfitFilters() {
  const ids = {
    profitSearch: '',
    profitStatusFilter: '',
    profitExpenseFilter: '',
    profitSort: 'date-desc',
    profitPeriod: 'all',
    profitFrom: '',
    profitTo: '',
  };
  Object.entries(ids).forEach(([id, val]) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  });
  const box = document.getElementById('profitCustomDates');
  if (box) box.style.display = 'none';
  renderProfitTab();
}

function getFilteredProfitQuotes() {
  const search = (document.getElementById('profitSearch')?.value || '').trim().toLowerCase();
  const status = document.getElementById('profitStatusFilter')?.value || '';
  const expFilter = document.getElementById('profitExpenseFilter')?.value || '';
  const sortVal = document.getElementById('profitSort')?.value || 'date-desc';
  const range = getProfitPeriodRange();

  let list = allQuotes.filter(q => {
    if (q.archived) return false;
    if (range) {
      const d = parseTurkishDate(q.date);
      if (!d || d < range.from || d > range.to) return false;
    }
    const hay = [q.quoteNo, q.clientName, q.serviceType, q.clientPhone].join(' ').toLowerCase();
    if (search && !hay.includes(search)) return false;
    if (status && (q.status || 'PDF Hazır') !== status) return false;
    const p = getQuoteProfit(q);
    const hasExp = p.expense > 0 || getExpensesForQuote(q.id).length > 0;
    if (expFilter === 'with' && !hasExp) return false;
    if (expFilter === 'without' && hasExp) return false;
    if (expFilter === 'profit' && !(p.isConfirmed && p.net > 0 && hasExp)) return false;
    if (expFilter === 'loss' && !(p.isConfirmed && p.net < 0)) return false;
    return true;
  });

  const [key, dir] = sortVal.split('-');
  const mul = dir === 'asc' ? 1 : -1;
  list.sort((a, b) => {
    const pa = getQuoteProfit(a);
    const pb = getQuoteProfit(b);
    let cmp = 0;
    if (key === 'date') cmp = (parseTurkishDate(a.date)?.getTime() || 0) - (parseTurkishDate(b.date)?.getTime() || 0);
    else if (key === 'total') cmp = pa.revenue - pb.revenue;
    else if (key === 'net') cmp = pa.net - pb.net;
    else if (key === 'expense') cmp = pa.expense - pb.expense;
    else if (key === 'margin') cmp = (pa.pct || 0) - (pb.pct || 0);
    return cmp * mul;
  });
  return list;
}

function renderProfitTab() {
  renderMonthlyPnl();
  renderOverheadList();
  renderPriceAdvice();

  const list = getFilteredProfitQuotes();
  const listEl = document.getElementById('profitJobList');
  const emptyEl = document.getElementById('profitEmpty');
  const countEl = document.getElementById('profitCount');

  let sumConfirmed = 0;
  let sumPotential = 0;
  let sumExpense = 0;
  let sumConfirmedNet = 0;
  const listExpenses = [];
  list.forEach(q => {
    const p = getQuoteProfit(q);
    sumConfirmed += p.confirmedRevenue;
    sumPotential += p.potentialRevenue;
    if (p.isConfirmed) {
      sumExpense += p.expense;
      sumConfirmedNet += p.confirmedNet;
      listExpenses.push(...getExpensesForQuote(q.id));
    }
  });

  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('profitSumCount', String(list.length));
  set('profitSumRevenue', formatMoneyShort(sumConfirmed));
  set('profitSumPotential', formatMoneyShort(sumPotential));
  set('profitSumExpense', formatMoneyShort(sumExpense));
  set('profitSumNet', formatMoneyShort(sumConfirmedNet));
  if (countEl) countEl.textContent = `${list.length} iş`;

  const netSumEl = document.getElementById('profitSumNet');
  if (netSumEl) {
    netSumEl.classList.toggle('paid-amt', sumConfirmedNet >= 0);
    netSumEl.classList.toggle('expiry-warn', sumConfirmedNet < 0);
  }

  renderCategoryChips(document.getElementById('profitCatPanel'), listExpenses);

  if (!listEl) return;
  listEl.innerHTML = '';

  if (!list.length) {
    if (emptyEl) emptyEl.style.display = '';
    renderProfitDetail();
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';

  const fixedShareForQuote = (q) => {
    const d = parseTurkishDate(q.date) || new Date();
    const monthFrom = new Date(d.getFullYear(), d.getMonth(), 1);
    const monthTo = endOfDay(new Date(d.getFullYear(), d.getMonth() + 1, 0));
    return computeMonthPnL(monthFrom, monthTo).fixedPerJob || 0;
  };

  list.forEach(q => {
    const p = getQuoteProfit(q);
    const fixedShare = fixedShareForQuote(q);
    const classified = classifyJobMargin(q, fixedShare);
    const fullNet = classified.fullNet;
    const netCls = p.isConfirmed
      ? (fullNet > 0 ? 'net-pos' : fullNet < 0 ? 'net-neg' : 'net-zero')
      : 'net-zero';
    const fillPct = p.isConfirmed && p.revenue > 0
      ? Math.max(0, Math.min(100, (fullNet / p.revenue) * 100))
      : 0;
    const expCount = getExpensesForQuote(q.id).length;
    const tag = p.isConfirmed
      ? ''
      : `<span class="potential-tag">${p.isPotential ? 'potansiyel — kâra yazılmaz' : 'onaysız'}</span>`;
    const flagHtml = classified.flag === 'loss'
      ? '<span class="profit-flag loss">zararlı</span>'
      : classified.flag === 'thin'
        ? '<span class="profit-flag thin">ince marj</span>'
        : '';
    const card = document.createElement('div');
    card.className = 'profit-job-card'
      + (String(selectedProfitQuoteId) === String(q.id) ? ' selected' : '')
      + (classified.flag === 'loss' ? ' flag-loss' : classified.flag === 'thin' ? ' flag-thin' : '');
    card.innerHTML = `
      <div class="profit-job-top">
        <div>
          <b>${escapeHtml(q.clientName || '—')}</b>${flagHtml}
          <span class="muted">${escapeHtml(q.quoteNo || '')} · ${escapeHtml(q.date || '')}${expCount ? ` · ${expCount} gider` : ''} ${tag}</span>
        </div>
        <span class="status-pill status-${statusSlug(q.status)}">${escapeHtml(q.status || 'PDF Hazır')}</span>
      </div>
      <div class="profit-job-meta">
        <span>${escapeHtml(q.serviceType || '—')}</span>
        <span>Tutar <strong>${formatMoneyShort(p.revenue)}</strong></span>
        <span>İş gider <strong>${formatMoneyShort(p.expense)}</strong></span>
        <span>Net (iş) <strong class="${p.net >= 0 ? 'net-pos' : 'net-neg'}">${formatMoneyShort(p.net)}</strong></span>
        ${p.isConfirmed ? `<span>Net (tam) <strong class="${netCls}">${formatMoneyShort(fullNet)}</strong></span>` : `<span>Potansiyel <strong class="net-zero">${formatMoneyShort(p.net)}</strong></span>`}
      </div>
      <div class="profit-mini-track"><div class="profit-mini-fill${p.isConfirmed && fullNet < 0 ? ' loss' : ''}" style="width:${fillPct}%"></div></div>`;
    card.addEventListener('click', () => selectProfitQuote(q.id));
    listEl.appendChild(card);
  });

  renderProfitDetail();
}

function selectProfitQuote(quoteId) {
  selectedProfitQuoteId = quoteId;
  editingExpenseId = null;
  resetExpenseForm(false);
  renderProfitTab();
}

function openProfitJob(quoteId) {
  selectedProfitQuoteId = quoteId;
  editingExpenseId = null;
  showTab('profit', { target: document.querySelector('[data-tab="profit"]') });
  resetExpenseForm(false);
  renderProfitTab();
}

function renderDashProfitInsights(periodQuotes, periodIds) {
  const catsEl = document.getElementById('dashProfitCats');
  const jobsEl = document.getElementById('dashProfitJobs');
  const periodExpenses = allExpenses.filter(e => periodIds.has(String(e.quoteId)));
  const { map, total } = aggregateExpenseCategories(periodExpenses);

  if (catsEl) {
    const entries = Object.entries(map).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
    catsEl.innerHTML = entries.length
      ? entries.map(([cat, amt]) => {
        const pct = total > 0 ? Math.round((amt / total) * 100) : 0;
        return `<div class="dash-profit-cat-row"><span>${escapeHtml(cat)}</span><div class="bar"><i style="width:${pct}%"></i></div><b>${fmtShort(amt)}</b></div>`;
      }).join('')
      : '<div class="muted-cell" style="font-size:12px;padding:4px 0;">Bu dönemde gider yok</div>';
  }

  if (jobsEl) {
    const ranked = periodQuotes
      .map(q => ({ q, p: getQuoteProfit(q) }))
      .filter(x => x.p.expense > 0 || getExpensesForQuote(x.q.id).length)
      .sort((a, b) => b.p.net - a.p.net)
      .slice(0, 5);
    if (!ranked.length) {
      jobsEl.innerHTML = '<div class="muted-cell" style="font-size:12px;padding:4px 0;">Giderli iş yok — Kârlılık sekmesinden ekleyin</div>';
    } else {
      jobsEl.innerHTML = ranked.map(({ q, p }) => `
        <div class="dash-profit-job" data-id="${q.id}">
          <div class="dj-left">
            <b>${escapeHtml(q.clientName || '—')}</b>
            <span>${escapeHtml(q.quoteNo || '')} · ${escapeHtml(q.serviceType || '')}</span>
          </div>
          <span class="dj-net ${p.net >= 0 ? 'pos' : 'neg'}">${fmtShort(p.net)}</span>
        </div>`).join('');
      jobsEl.querySelectorAll('.dash-profit-job').forEach(el => {
        el.addEventListener('click', () => openProfitJob(el.dataset.id));
      });
    }
  }
}

function renderProfitDetail() {
  const empty = document.getElementById('profitDetailEmpty');
  const detail = document.getElementById('profitDetail');
  const quote = allQuotes.find(q => String(q.id) === String(selectedProfitQuoteId));

  if (!quote) {
    if (empty) empty.style.display = '';
    if (detail) detail.style.display = 'none';
    return;
  }

  if (empty) empty.style.display = 'none';
  if (detail) detail.style.display = '';

  const p = getQuoteProfit(quote);
  const pctText = p.pct == null ? '—' : `%${p.pct.toFixed(0)}`;
  const expenses = getExpensesForQuote(quote.id);

  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('profitDetailTitle', quote.clientName || 'İş Detayı');
  set('profitDetailMeta', `${quote.quoteNo || ''} · ${quote.date || ''} · ${quote.status || ''} · ${expenses.length} gider`);
  const detailDate = parseTurkishDate(quote.date) || new Date();
  const detailFrom = new Date(detailDate.getFullYear(), detailDate.getMonth(), 1);
  const detailMonth = computeMonthPnL(detailFrom, endOfDay(new Date(detailDate.getFullYear(), detailDate.getMonth() + 1, 0)));
  const fixedShare = detailMonth.fixedPerJob || 0;
  const fullNet = p.isConfirmed ? p.net - fixedShare : p.net;
  const fullPct = p.revenue > 0 ? (fullNet / p.revenue) * 100 : null;

  set('profitKpiRevenue', formatMoneyShort(p.revenue));
  set('profitKpiExpense', formatMoneyShort(p.expense));
  set('profitKpiNet', formatMoneyShort(p.isConfirmed ? fullNet : p.net));
  set('profitKpiPct', fullPct == null ? '—' : `%${fullPct.toFixed(0)}`);

  const netEl = document.getElementById('profitKpiNet');
  if (netEl) {
    netEl.parentElement?.classList.toggle('accent', p.isConfirmed && fullNet >= 0);
    netEl.parentElement?.classList.toggle('loss', p.isConfirmed && fullNet < 0);
  }

  const fill = document.getElementById('profitMarginFill');
  const legend = document.getElementById('profitMarginLegend');
  if (fill) {
    const w = p.isConfirmed && p.revenue > 0 ? Math.max(0, Math.min(100, (fullNet / p.revenue) * 100)) : 0;
    fill.style.width = `${w}%`;
    fill.classList.toggle('is-loss', p.isConfirmed && fullNet < 0);
  }
  if (legend) {
    if (!p.isConfirmed) {
      legend.textContent = p.isPotential
        ? 'Bu iş henüz onaylı değil — aylık net kâra yazılmaz (potansiyel)'
        : 'Bu iş onaylı değil — gerçek P&L’ye dahil edilmez';
    } else {
      legend.textContent = `Net (iş) ${formatMoneyShort(p.net)} · Sabit pay −${formatMoneyShort(fixedShare)} · Net (tam) ${formatMoneyShort(fullNet)}`;
    }
  }

  const info = document.getElementById('profitQuoteInfo');
  if (info) {
    info.innerHTML = `
      <div><span class="qp-label">Hizmet</span><strong>${escapeHtml(quote.serviceType || '—')}</strong></div>
      <div><span class="qp-label">Durum</span><strong><span class="status-pill status-${statusSlug(quote.status)}">${escapeHtml(quote.status || 'PDF Hazır')}</span></strong></div>
      <div><span class="qp-label">Telefon</span><strong>${escapeHtml(quote.clientPhone || '—')}</strong></div>
      <div><span class="qp-label">Adres</span><strong>${escapeHtml(quote.clientAddress || '—')}</strong></div>`;
  }

  renderCategoryChips(document.getElementById('profitJobCats'), expenses, {
    mode: 'tags',
    emptyHtml: '<span class="tag">Henüz kategori gideri yok</span>',
  });

  renderExpenseTemplateChips();
  renderProfitExpenseTable(quote);
}

function renderProfitExpenseTable(quote) {
  const body = document.getElementById('profitExpenseBody');
  const empty = document.getElementById('profitExpenseEmpty');
  if (!body) return;

  const items = getExpensesForQuote(quote.id).slice().sort((a, b) => {
    return String(b.date || '').localeCompare(String(a.date || ''));
  });

  body.innerHTML = '';
  if (!items.length) {
    if (empty) empty.style.display = '';
    return;
  }
  if (empty) empty.style.display = 'none';

  items.forEach(exp => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td>${escapeHtml(isoToTr(exp.date))}</td>
      <td>${escapeHtml(exp.category || 'Diğer')}</td>
      <td>${escapeHtml(exp.description || '—')}</td>
      <td class="total-cell">${formatMoneyShort(parseFloat(exp.amount) || 0)}</td>
      <td></td>`;
    const actions = tr.lastElementChild;
    actions.className = 'history-actions';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = 'Düzenle';
    editBtn.addEventListener('click', () => editExpense(exp.id));
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'del';
    delBtn.textContent = 'Sil';
    delBtn.addEventListener('click', () => deleteExpense(exp.id));
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    body.appendChild(tr);
  });
}

function resetExpenseForm(clearEditing = true) {
  if (clearEditing) editingExpenseId = null;
  const dateEl = document.getElementById('expDate');
  const catEl = document.getElementById('expCategory');
  const descEl = document.getElementById('expDescription');
  const amtEl = document.getElementById('expAmount');
  const title = document.getElementById('profitFormTitle');
  const cancel = document.getElementById('expCancelBtn');
  if (dateEl) dateEl.value = toIsoDate(new Date());
  if (catEl) catEl.value = 'Malzeme';
  if (descEl) descEl.value = '';
  if (amtEl) amtEl.value = '';
  if (title) title.textContent = editingExpenseId ? 'Gideri Düzenle' : 'Gider Ekle';
  if (cancel) cancel.style.display = editingExpenseId ? '' : 'none';
}

function editExpense(expenseId) {
  const exp = allExpenses.find(e => String(e.id) === String(expenseId));
  if (!exp) return;
  editingExpenseId = exp.id;
  const dateEl = document.getElementById('expDate');
  const catEl = document.getElementById('expCategory');
  const descEl = document.getElementById('expDescription');
  const amtEl = document.getElementById('expAmount');
  const title = document.getElementById('profitFormTitle');
  const cancel = document.getElementById('expCancelBtn');
  if (dateEl) dateEl.value = exp.date || toIsoDate(new Date());
  if (catEl) catEl.value = EXPENSE_CATEGORIES.includes(exp.category) ? exp.category : 'Diğer';
  if (descEl) descEl.value = exp.description || '';
  if (amtEl) amtEl.value = exp.amount != null ? String(exp.amount) : '';
  if (title) title.textContent = 'Gideri Düzenle';
  if (cancel) cancel.style.display = '';
}

async function saveExpenseForm() {
  if (!selectedProfitQuoteId) {
    showToast('❌ Önce bir teklif seçin');
    return;
  }
  const amount = parseFloat(document.getElementById('expAmount')?.value);
  if (isNaN(amount) || amount < 0) {
    showToast('❌ Geçerli bir tutar girin');
    return;
  }
  const dateVal = document.getElementById('expDate')?.value || toIsoDate(new Date());
  const category = document.getElementById('expCategory')?.value || 'Diğer';
  const description = (document.getElementById('expDescription')?.value || '').trim();

  const existing = editingExpenseId
    ? allExpenses.find(e => String(e.id) === String(editingExpenseId))
    : null;

  const expenseData = {
    id: existing?.id || ('exp-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7)),
    quoteId: selectedProfitQuoteId,
    date: dateVal,
    category,
    description,
    amount,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const result = await invoke('save-expense', expenseData);
  if (!result?.success) {
    showToast('❌ Gider kaydedilemedi');
    return;
  }
  await loadExpenses();
  resetExpenseForm();
  renderProfitTab();
  renderDashboard();
  showToast(existing ? '✅ Gider güncellendi' : '✅ Gider eklendi');
}

async function deleteExpense(expenseId) {
  if (!confirm('Bu gider silinsin mi?')) return;
  const result = await invoke('delete-expense', expenseId);
  if (!result?.success) {
    showToast('❌ Silinemedi');
    return;
  }
  if (String(editingExpenseId) === String(expenseId)) resetExpenseForm();
  await loadExpenses();
  renderProfitTab();
  renderDashboard();
  showToast('🗑 Gider silindi');
}

function openProfitQuoteInHistory() {
  if (!selectedProfitQuoteId) return;
  const quote = allQuotes.find(q => String(q.id) === String(selectedProfitQuoteId));
  if (!quote) return;
  showTab('history', { target: document.querySelector('[data-tab="history"]') });
  setTimeout(() => {
    if (typeof openQuotePreview === 'function') openQuotePreview(quote.id);
  }, 80);
}

function openProfitQuoteEditor() {
  if (!selectedProfitQuoteId) return;
  if (typeof loadQuote === 'function') loadQuote(selectedProfitQuoteId);
}

async function exportProfitCsv() {
  const list = getFilteredProfitQuotes();
  if (!list.length) { showToast('❌ Kayıt yok'); return; }
  const content = buildBrandCsv({
    title: 'İş Kârlılığı Listesi',
    meta: [['Kayıt', list.length]],
    headers: ['Teklif No', 'Müşteri', 'Tarih', 'Hizmet', 'Durum', 'Gelir', 'Gider', 'Net', 'Marj %', 'Gider Adedi'],
    rows: list.map(q => {
      const p = getQuoteProfit(q);
      return [
        q.quoteNo, q.clientName, q.date, q.serviceType, q.status || 'PDF Hazır',
        formatMoneyShort(p.revenue), formatMoneyShort(p.expense), formatMoneyShort(p.net),
        p.pct == null ? '' : p.pct.toFixed(1), getExpensesForQuote(q.id).length,
      ];
    }),
  });
  await saveBrandCsv(content, `ZV_Karlilik_${getExportFileDate()}.csv`);
}

async function exportProfitPdf() {
  const list = getFilteredProfitQuotes();
  if (!list.length) { showToast('❌ Kayıt yok'); return; }
  let revenue = 0;
  let expense = 0;
  list.forEach(q => {
    const p = getQuoteProfit(q);
    if (p.isConfirmed) {
      revenue += p.revenue;
      expense += p.expense;
    }
  });
  const net = revenue - expense;
  fillBrandReport({
    docLabel: 'Kârlılık Raporu',
    ribbon: 'İş Kârı',
    title: 'İş Kârlılığı',
    subtitle: `${list.length} iş · yalnızca onaylılar kâra yazılır`,
    kpis: [
      { label: 'İş', value: String(list.length) },
      { label: 'Gelir', value: formatMoneyShort(revenue), tone: 'accent' },
      { label: 'Gider', value: formatMoneyShort(expense), tone: 'warn' },
      { label: 'Net', value: formatMoneyShort(net), tone: net >= 0 ? 'accent' : 'loss' },
    ],
    sections: [{
      title: 'İşler',
      headers: ['Teklif', 'Müşteri', 'Durum', 'Gelir', 'Gider', 'Net'],
      rows: list.slice(0, 40).map(q => {
        const p = getQuoteProfit(q);
        return [
          q.quoteNo, q.clientName || '—', q.status || '—',
          formatMoneyShort(p.revenue), formatMoneyShort(p.expense), formatMoneyShort(p.net),
        ];
      }),
      alignEnd: true,
    }],
  });
  await exportBrandReportPdf('ZV_Karlilik');
}

async function exportSelectedJobExpensesCsv() {
  if (!selectedProfitQuoteId) return;
  const quote = allQuotes.find(q => String(q.id) === String(selectedProfitQuoteId));
  if (!quote) return;
  const items = getExpensesForQuote(quote.id);
  const p = getQuoteProfit(quote);
  const content = buildBrandCsv({
    title: 'İş Gider Dökümü',
    meta: [
      ['Teklif', quote.quoteNo || ''],
      ['Müşteri', quote.clientName || ''],
      ['Gelir', formatMoneyShort(p.revenue)],
      ['Gider', formatMoneyShort(p.expense)],
      ['Net', formatMoneyShort(p.net)],
    ],
    headers: ['Tarih', 'Kategori', 'Açıklama', 'Tutar'],
    rows: items.map(e => [isoToTr(e.date), e.category, e.description, formatMoneyShort(parseFloat(e.amount) || 0)]),
  });
  await saveBrandCsv(content, `ZV_Giderler_${quote.quoteNo || 'is'}_${getExportFileDate()}.csv`);
}

/* —— Sabit giderler / Aylık P&L —— */
const OVERHEAD_CATEGORIES = ['Kira', 'Mazot', 'Yemek', 'Maaş', 'Diğer'];
const DEFAULT_OVERHEADS = [
  { id: 'oh-kira', name: 'Ofis kirası', category: 'Kira', amount: 35000, active: true, startMonth: null },
  { id: 'oh-mazot', name: 'Araç mazot', category: 'Mazot', amount: 10000, active: true, startMonth: null },
  { id: 'oh-yemek', name: 'Yemek', category: 'Yemek', amount: 10000, active: true, startMonth: null },
];

async function loadOverheads() {
  let list = await invoke('load-overheads');
  if (!Array.isArray(list)) list = [];
  if (!list.length && !companySettings?.overheadSeeded) {
    const seeded = DEFAULT_OVERHEADS.map(o => ({
      ...o,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
    for (const item of seeded) {
      await invoke('save-overhead', item);
    }
    list = seeded;
    companySettings = { ...(companySettings || {}), overheadSeeded: true };
    await invoke('save-settings', companySettings);
  }
  allOverheads = list;
}

function monthKeyFromDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function getPnlMonthRange() {
  const key = document.getElementById('pnlMonth')?.value || 'month';
  const now = new Date();
  if (key === 'lastMonth') {
    const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const to = endOfDay(new Date(now.getFullYear(), now.getMonth(), 0));
    return { from, to, label: from.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' }) };
  }
  if (key === 'custom') {
    const raw = document.getElementById('pnlCustomMonth')?.value;
    if (raw && /^\d{4}-\d{2}$/.test(raw)) {
      const [y, m] = raw.split('-').map(Number);
      const from = new Date(y, m - 1, 1);
      const to = endOfDay(new Date(y, m, 0));
      return { from, to, label: from.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' }) };
    }
  }
  const from = new Date(now.getFullYear(), now.getMonth(), 1);
  const to = endOfDay(now);
  return { from, to, label: from.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' }) };
}

function onPnlMonthChange() {
  const isCustom = document.getElementById('pnlMonth')?.value === 'custom';
  const wrap = document.getElementById('pnlCustomWrap');
  if (wrap) wrap.style.display = isCustom ? '' : 'none';
  if (isCustom) {
    const inp = document.getElementById('pnlCustomMonth');
    if (inp && !inp.value) inp.value = monthKeyFromDate(new Date());
  }
  renderMonthlyPnl();
  renderPriceAdvice();
}

function overheadActiveInMonth(oh, monthFrom) {
  if (oh.active === false) return false;
  if (!oh.startMonth) return true;
  return String(oh.startMonth) <= monthKeyFromDate(monthFrom);
}

function getActiveOverheadsForMonth(monthFrom) {
  return allOverheads.filter(o => overheadActiveInMonth(o, monthFrom));
}

function getOverheadAmountForMonth(oh, monthFrom) {
  const key = monthKeyFromDate(monthFrom);
  const overrides = oh.monthlyOverrides || {};
  if (overrides[key] != null && overrides[key] !== '') {
    const n = parseFloat(overrides[key]);
    if (!isNaN(n)) return n;
  }
  return parseFloat(oh.amount) || 0;
}

function getOverheadTotalForMonth(monthFrom) {
  return getActiveOverheadsForMonth(monthFrom)
    .reduce((s, o) => s + getOverheadAmountForMonth(o, monthFrom), 0);
}

function getOverheadTotalForRange(from, to) {
  if (!from || !to) return 0;
  let total = 0;
  const cursor = new Date(from.getFullYear(), from.getMonth(), 1);
  const endMonth = new Date(to.getFullYear(), to.getMonth(), 1);
  while (cursor <= endMonth) {
    const monthStart = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
    const monthEnd = endOfDay(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0));
    const daysInMonth = monthEnd.getDate();
    const overlapStart = from > monthStart ? from : monthStart;
    const overlapEnd = to < monthEnd ? to : monthEnd;
    const startDay = new Date(overlapStart.getFullYear(), overlapStart.getMonth(), overlapStart.getDate());
    const endDay = new Date(overlapEnd.getFullYear(), overlapEnd.getMonth(), overlapEnd.getDate());
    const overlapDays = Math.max(0, Math.round((endDay - startDay) / 86400000) + 1);
    if (overlapDays > 0 && daysInMonth > 0) {
      total += getOverheadTotalForMonth(monthStart) * (overlapDays / daysInMonth);
    }
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return total;
}

function computeMonthPnL(from, to) {
  const cacheKey = `${from?.getFullYear()}-${from?.getMonth()}-${to?.getFullYear()}-${to?.getMonth()}-${to?.getDate()}-${allQuotes.length}-${allExpenses.length}-${allOverheads.length}`;
  if (monthPnLCache?.has(cacheKey)) return monthPnLCache.get(cacheKey);
  const quotes = allQuotes.filter(q => {
    if (q.archived) return false;
    const d = parseTurkishDate(q.date);
    return d && d >= from && d <= to;
  });
  let revenue = 0;
  let potential = 0;
  let jobExp = 0;
  const confirmedCount = quotes.filter(q => isQuoteConfirmed(q)).length;
  quotes.forEach(q => {
    const p = getQuoteProfit(q);
    revenue += p.confirmedRevenue;
    potential += p.potentialRevenue;
    if (p.isConfirmed) jobExp += p.expense;
  });
  const overhead = getOverheadTotalForMonth(from);
  const net = revenue - jobExp - overhead;
  const breakeven = jobExp + overhead;
  const fixedPerJob = confirmedCount > 0 ? overhead / confirmedCount : overhead;

  const result = {
    quotes, revenue, potential, jobExp, overhead, net, breakeven,
    confirmedCount, fixedPerJob, invoiced: 0, collected: 0,
  };
  if (monthPnLCache) monthPnLCache.set(cacheKey, result);
  return result;
}

function getTypicalTicketForCoach(cur) {
  if (cur.confirmedCount > 0 && cur.revenue > 0) {
    return Math.round(cur.revenue / cur.confirmedCount);
  }
  const hist = getAverageHistoricalTicket('');
  if (hist > 0) return hist;
  const { fixedPerJob } = getFixedSharePerJob(new Date());
  return Math.round(fixedPerJob + getAverageConfirmedJobCost() + getTargetProfitPerJob());
}

function buildPnlCoachHtml(cur, prev, label, from) {
  const jobs = cur.confirmedCount;
  const totalCost = cur.jobExp + cur.overhead;
  const gap = Math.max(0, cur.breakeven - cur.revenue);
  const ticket = getTypicalTicketForCoach(cur);
  const jobsNeeded = ticket > 0 ? Math.ceil(gap / ticket) : 0;
  const now = new Date();
  const isCurrent = from.getFullYear() === now.getFullYear() && from.getMonth() === now.getMonth();
  const monthEnd = new Date(from.getFullYear(), from.getMonth() + 1, 0);
  const daysLeft = isCurrent ? Math.max(0, monthEnd.getDate() - now.getDate()) : 0;
  const planned = countPlannedJobsInMonth(from.getFullYear(), from.getMonth());
  const dNet = cur.net - prev.net;

  let title = '';
  let tone = 'ok';
  if (jobs === 0) {
    title = `${label} — henüz onaylı iş yok`;
    tone = cur.overhead > 0 ? 'loss' : 'ok';
  } else if (cur.net > 500) {
    title = `${label} — artıdasın`;
    tone = 'ok';
  } else if (cur.net < -500) {
    title = `${label} — eksidesin`;
    tone = 'loss';
  } else {
    title = `${label} — başabaş civarı`;
    tone = 'flat';
  }

  const jobWord = jobs === 1 ? 'iş' : 'iş';
  const lines = [];

  if (jobs === 0) {
    lines.push(`Bu ay henüz <b>onaylı iş</b> yok — kâr hesabına yazılan ciro <b>₺0</b>.`);
  } else {
    const netCls = cur.net >= 0 ? 'pos' : 'neg';
    const netWord = cur.net >= 0 ? 'kârın' : 'zararın';
    lines.push(
      `Bu ay <b>${jobs}</b> onaylı ${jobWord} yaptın. Bunlardan ${netWord} <b class="${netCls}">${formatMoneyShort(cur.net)}</b>.`
    );
  }

  lines.push(
    `Giderlerin: iş <b>${formatMoneyShort(cur.jobExp)}</b> + sabit <b>${formatMoneyShort(cur.overhead)}</b> = <b>${formatMoneyShort(totalCost)}</b>` +
    (cur.revenue > 0 ? ` · gelir <b>${formatMoneyShort(cur.revenue)}</b>` : '') + '.'
  );

  if (prev.confirmedCount > 0 || prev.overhead > 0) {
    const deltaCls = dNet >= 0 ? 'pos' : 'neg';
    const deltaTxt = `${dNet >= 0 ? '+' : ''}${formatMoneyShort(dNet)}`;
    lines.push(`Geçen aya göre net <b class="${deltaCls}">${deltaTxt}</b>.`);
  }

  const goals = getProfitGoals();
  const jobsLeftGoal = Math.max(0, goals.targetJobs - jobs);
  const netLeftGoal = Math.max(0, goals.targetNet - cur.net);
  const goalJobsNeeded = ticket > 0 ? Math.max(jobsLeftGoal, Math.ceil(netLeftGoal / ticket)) : jobsLeftGoal;
  lines.push(
    `Hedef: <b>${goals.targetJobs} iş</b> / <b>${formatMoneyShort(goals.targetNet)}</b> net` +
    (jobsLeftGoal || netLeftGoal
      ? ` — kalan <b class="warn">${goalJobsNeeded} iş</b> (~${formatMoneyShort(netLeftGoal)}).`
      : ' — <b class="pos">tamam</b>.')
  );

  if (cur.revenue > 0) {
    lines.push(
      `Onaylı ciro <b>${formatMoneyShort(cur.revenue)}</b> · kâğıt net <b class="${cur.net >= 0 ? 'pos' : 'warn'}">${formatMoneyShort(cur.net)}</b>.`
    );
  }

  let action = '';
  if (jobs === 0) {
    const n = ticket > 0 ? Math.ceil(Math.max(cur.overhead, goals.targetNet, 1) / ticket) : goals.targetJobs;
    action = n > 0
      ? `Sabit giderlerin ${formatMoneyShort(cur.overhead)}. Hedefe varmak için yaklaşık <b class="warn">${Math.max(n, goals.targetJobs)} onaylı iş</b> lazım${planned ? ` — takvimde ${planned} planlı var` : ''}.`
      : `Önce sabit giderlerini ve hedef iş sayını netleştir; sonra teklif tabanı sana yol gösterir.`;
  } else if (cur.net < 0) {
    action = `Başabaşa gelmek için yaklaşık <b class="warn">${formatMoneyShort(gap)}</b> daha onaylı ciro lazım` +
      (jobsNeeded > 0 ? ` — ortalama işin ~${formatMoneyShort(ticket)} ise <b class="warn">${jobsNeeded} işe daha</b> ihtiyacın var` : '') +
      '.';
    if (goalJobsNeeded > jobsNeeded) {
      action += ` Aylık net hedef için toplam ~<b class="warn">${goalJobsNeeded} iş</b> planla.`;
    }
    if (cur.potential > 0) {
      action += ` Bekleyen potansiyel havuz: <b>${formatMoneyShort(cur.potential)}</b>.`;
    }
    if (isCurrent && daysLeft > 0) {
      action += ` Ay bitimine <b>${daysLeft} gün</b> kaldı.`;
    }
  } else if (netLeftGoal > 0 || jobsLeftGoal > 0) {
    action = `Artıdasın ama hedefe <b class="warn">${goalJobsNeeded} iş</b> / <b class="warn">${formatMoneyShort(netLeftGoal)}</b> net kaldı` +
      (planned ? `; takvimde ${planned} planlı iş var` : '') + '.';
  } else if (cur.net <= ticket * 0.35 && jobs > 0) {
    action = `Hedefi geçtin ama marj ince. Tampon için bir iş daha (~${formatMoneyShort(ticket)}) ayı daha güvenli kapatır.`;
  } else {
    action = `Güzel tempo — onaylı gelir giderlerini karşıladı ve aylık hedef tamam` +
      (isCurrent && daysLeft > 0 ? `; ay bitimine ${daysLeft} gün var, tempoyu koru` : '') + '.';
  }

  const eyebrow = tone === 'loss' ? 'Dikkat · önsezi' : tone === 'flat' ? 'Denge · önsezi' : 'Özet · önsezi';

  return {
    tone,
    html: `
      <div class="pc-eyebrow">${eyebrow}</div>
      <div class="pc-title">${escapeHtml(title)}</div>
      <div class="pc-story">
        ${lines.map(l => `<p class="pc-line">${l}</p>`).join('')}
      </div>
      <div class="pc-action">${action}</div>`,
  };
}

function renderMonthlyPnl() {
  const { from, to, label } = getPnlMonthRange();
  const cur = computeMonthPnL(from, to);
  const prevFrom = new Date(from.getFullYear(), from.getMonth() - 1, 1);
  const prevTo = endOfDay(new Date(from.getFullYear(), from.getMonth(), 0));
  const prev = computeMonthPnL(prevFrom, prevTo);
  const totalCost = cur.jobExp + cur.overhead;

  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('pnlJobCount', String(cur.confirmedCount));
  set('pnlRevenue', formatMoneyShort(cur.revenue));
  set('pnlTotalCost', formatMoneyShort(totalCost));
  set('pnlPotential', formatMoneyShort(cur.potential));
  set('pnlJobExp', formatMoneyShort(cur.jobExp));
  set('pnlOverhead', formatMoneyShort(cur.overhead));
  set('pnlNet', formatMoneyShort(cur.net));
  set('pnlBreakeven', formatMoneyShort(cur.breakeven));

  const netBox = document.getElementById('pnlNetBox');
  if (netBox) {
    netBox.classList.toggle('accent', cur.net >= 0);
    netBox.classList.toggle('loss', cur.net < 0);
  }

  const coach = document.getElementById('pnlCoach');
  if (coach) {
    const built = buildPnlCoachHtml(cur, prev, label, from);
    coach.classList.toggle('is-loss', built.tone === 'loss');
    coach.classList.toggle('is-flat', built.tone === 'flat');
    coach.innerHTML = built.html;
  }

  const cmp = document.getElementById('pnlCompare');
  if (cmp) {
    const dNet = cur.net - prev.net;
    const dRev = cur.revenue - prev.revenue;
    const dOh = cur.overhead - prev.overhead;
    const fmtDelta = (n) => `${n >= 0 ? '+' : ''}${formatMoneyShort(n)}`;
    cmp.innerHTML = `
      <span>Geçen aya göre net <b class="${dNet >= 0 ? 'paid-amt' : 'expiry-warn'}">${fmtDelta(dNet)}</b></span>
      <span>Ciro <b>${fmtDelta(dRev)}</b></span>
      <span>Sabit <b>${fmtDelta(dOh)}</b></span>
      <span>Onaylı iş <b>${cur.confirmedCount}</b> · tam yük payı <b>${formatMoneyShort(cur.fixedPerJob)}</b></span>`;
  }

  const cash = document.getElementById('pnlCash');
  if (cash) {
    cash.innerHTML = `
      <span>Onaylı ciro <b>${formatMoneyShort(cur.revenue)}</b></span>
      <span>İş gider <b>${formatMoneyShort(cur.jobExp)}</b></span>
      <span>Sabit gider <b>${formatMoneyShort(cur.overhead)}</b></span>
      <span>Kâğıt net <b>${formatMoneyShort(cur.net)}</b></span>`;
  }

  renderPnlTargets(cur);
  renderPnlCashCards(cur);
  renderPnlActions(cur, from);
  renderPnlTrend(from);
  renderPnlServiceTable(cur.quotes, cur.fixedPerJob);
  renderPnlServiceFloors(cur.quotes, from);
  syncScenarioFromAdvice();
  renderPnlScenario();
}

function renderPnlTrend(anchorFrom) {
  const el = document.getElementById('pnlTrend');
  if (!el) return;
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const from = new Date(anchorFrom.getFullYear(), anchorFrom.getMonth() - i, 1);
    const to = endOfDay(new Date(from.getFullYear(), from.getMonth() + 1, 0));
    const m = computeMonthPnL(from, to);
    months.push({
      label: from.toLocaleDateString('tr-TR', { month: 'short', year: '2-digit' }),
      revenue: m.revenue,
      cost: m.jobExp + m.overhead,
      net: m.net,
    });
  }
  const maxVal = Math.max(1, ...months.flatMap(m => [m.revenue, m.cost]));
  el.innerHTML = months.map(m => {
    const rh = Math.round((m.revenue / maxVal) * 100);
    const ch = Math.round((m.cost / maxVal) * 100);
    return `<div class="pnl-trend-col">
      <div class="pnl-trend-bars">
        <i class="rev" style="height:${rh}%" title="Gelir"></i>
        <i class="cost" style="height:${ch}%" title="Gider"></i>
      </div>
      <span>${escapeHtml(m.label)}</span>
      <span class="${m.net >= 0 ? 'paid-amt' : 'expiry-warn'}">${formatMoneyShort(m.net)}</span>
    </div>`;
  }).join('');
}

function renderPnlServiceTable(quotes, fixedPerJob) {
  const body = document.getElementById('pnlServiceBody');
  if (!body) return;
  const map = {};
  quotes.filter(q => isQuoteConfirmed(q)).forEach(q => {
    const key = q.serviceType || '—';
    if (!map[key]) map[key] = { count: 0, revenue: 0, expense: 0 };
    const p = getQuoteProfit(q);
    map[key].count += 1;
    map[key].revenue += p.revenue;
    map[key].expense += p.expense;
  });
  const rows = Object.entries(map)
    .map(([name, v]) => {
      const fullExp = v.expense + (fixedPerJob * v.count);
      const net = v.revenue - fullExp;
      const margin = v.revenue > 0 ? (net / v.revenue) * 100 : null;
      return { name, ...v, net, margin };
    })
    .sort((a, b) => b.net - a.net);

  if (!rows.length) {
    body.innerHTML = '<tr><td colspan="6" class="muted-cell">Bu ay onaylı hizmet yok</td></tr>';
    return;
  }
  body.innerHTML = rows.map(r => `
    <tr>
      <td>${escapeHtml(r.name)}</td>
      <td>${r.count}</td>
      <td>${formatMoneyShort(r.revenue)}</td>
      <td>${formatMoneyShort(r.expense)}</td>
      <td class="${r.net >= 0 ? 'paid-amt' : 'expiry-warn'}">${formatMoneyShort(r.net)}</td>
      <td>${r.margin == null ? '—' : '%' + r.margin.toFixed(0)}</td>
    </tr>`).join('');
}

function renderOverheadList() {
  const list = document.getElementById('overheadList');
  if (!list) return;
  const { from } = getPnlMonthRange();
  const monthKey = monthKeyFromDate(from);
  const items = allOverheads.slice().sort((a, b) => getOverheadAmountForMonth(b, from) - getOverheadAmountForMonth(a, from));
  if (!items.length) {
    list.innerHTML = '<div class="muted-cell" style="font-size:12px;">Henüz sabit gider yok.</div>';
    return;
  }
  list.innerHTML = '';
  items.forEach(oh => {
    const effective = getOverheadAmountForMonth(oh, from);
    const hasOverride = oh.monthlyOverrides && oh.monthlyOverrides[monthKey] != null && oh.monthlyOverrides[monthKey] !== '';
    const row = document.createElement('div');
    row.className = 'overhead-item' + (oh.active === false ? ' inactive' : '');
    row.innerHTML = `
      <div class="oh-left">
        <b>${escapeHtml(oh.name || '—')}</b>
        <span>${escapeHtml(oh.category || 'Diğer')}${oh.active === false ? ' · pasif' : ''}${hasOverride ? ' · bu ay özel' : ''}</span>
      </div>
      <div class="oh-amt">${formatMoneyShort(effective)}</div>
      <div class="history-actions"></div>`;
    const actions = row.querySelector('.history-actions');
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = 'Düzenle';
    editBtn.addEventListener('click', () => editOverhead(oh.id));
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'del';
    delBtn.textContent = 'Sil';
    delBtn.addEventListener('click', () => deleteOverhead(oh.id));
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    list.appendChild(row);
  });
}

function startNewOverhead() {
  editingOverheadId = null;
  const card = document.getElementById('overheadFormCard');
  if (card) card.style.display = '';
  const title = document.getElementById('overheadFormTitle');
  if (title) title.textContent = 'Sabit Gider Ekle';
  document.getElementById('ohName').value = '';
  document.getElementById('ohCategory').value = 'Kira';
  document.getElementById('ohAmount').value = '';
  document.getElementById('ohStart').value = '';
  const { from } = getPnlMonthRange();
  document.getElementById('ohOverrideMonth').value = monthKeyFromDate(from);
  document.getElementById('ohOverrideAmount').value = '';
  document.getElementById('ohActive').checked = true;
}

function cancelOverheadForm() {
  editingOverheadId = null;
  const card = document.getElementById('overheadFormCard');
  if (card) card.style.display = 'none';
}

function editOverhead(id) {
  const oh = allOverheads.find(o => String(o.id) === String(id));
  if (!oh) return;
  editingOverheadId = oh.id;
  const card = document.getElementById('overheadFormCard');
  if (card) card.style.display = '';
  const title = document.getElementById('overheadFormTitle');
  if (title) title.textContent = 'Sabit Gideri Düzenle';
  document.getElementById('ohName').value = oh.name || '';
  document.getElementById('ohCategory').value = OVERHEAD_CATEGORIES.includes(oh.category) ? oh.category : 'Diğer';
  document.getElementById('ohAmount').value = oh.amount != null ? String(oh.amount) : '';
  document.getElementById('ohStart').value = oh.startMonth || '';
  document.getElementById('ohActive').checked = oh.active !== false;
  const { from } = getPnlMonthRange();
  const mk = monthKeyFromDate(from);
  document.getElementById('ohOverrideMonth').value = mk;
  const ov = oh.monthlyOverrides?.[mk];
  document.getElementById('ohOverrideAmount').value = ov != null && ov !== '' ? String(ov) : '';
}

async function saveOverheadForm() {
  const name = (document.getElementById('ohName')?.value || '').trim();
  const amount = parseFloat(document.getElementById('ohAmount')?.value);
  if (!name) { showToast('❌ Gider adı gerekli'); return; }
  if (isNaN(amount) || amount < 0) { showToast('❌ Geçerli tutar girin'); return; }
  const existing = editingOverheadId
    ? allOverheads.find(o => String(o.id) === String(editingOverheadId))
    : null;
  const monthlyOverrides = { ...(existing?.monthlyOverrides || {}) };
  const ovMonth = document.getElementById('ohOverrideMonth')?.value || '';
  const ovRaw = document.getElementById('ohOverrideAmount')?.value;
  if (ovMonth) {
    if (ovRaw === '' || ovRaw == null) delete monthlyOverrides[ovMonth];
    else {
      const ovAmt = parseFloat(ovRaw);
      if (isNaN(ovAmt) || ovAmt < 0) { showToast('❌ Özel tutar geçersiz'); return; }
      monthlyOverrides[ovMonth] = ovAmt;
    }
  }
  const data = {
    id: existing?.id || ('oh-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
    name,
    category: document.getElementById('ohCategory')?.value || 'Diğer',
    amount,
    startMonth: document.getElementById('ohStart')?.value || null,
    active: !!document.getElementById('ohActive')?.checked,
    monthlyOverrides,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const result = await invoke('save-overhead', data);
  if (!result?.success) { showToast('❌ Kaydedilemedi'); return; }
  await loadOverheads();
  cancelOverheadForm();
  renderProfitTab();
  renderDashboard();
  showToast(existing ? '✅ Sabit gider güncellendi' : '✅ Sabit gider eklendi');
}

async function deleteOverhead(id) {
  if (!confirm('Bu sabit gider silinsin mi?')) return;
  const result = await invoke('delete-overhead', id);
  if (!result?.success) { showToast('❌ Silinemedi'); return; }
  if (String(editingOverheadId) === String(id)) cancelOverheadForm();
  await loadOverheads();
  renderProfitTab();
  renderDashboard();
  showToast('🗑 Sabit gider silindi');
}

function markPriceAdviceManual() {
  priceAdviceManual = true;
}

function applyAutoPriceAdvice() {
  priceAdviceManual = false;
  const { from } = getPnlMonthRange();
  const jobs = getEstimatedMonthlyJobCount(from);
  const target = getTargetProfitPerJob();
  const jobCost = getAverageConfirmedJobCost();
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(Math.round(v)); };
  setVal('priceJobCount', jobs);
  setVal('priceTargetProfit', target);
  setVal('priceJobCost', jobCost);
  renderPriceAdvice();
  syncScenarioFromAdvice();
  renderPnlScenario();
  showToast('✅ Otomatik fiyat varsayımları uygulandı');
}

function renderPriceAdvice() {
  const box = document.getElementById('priceAdviceBox');
  if (!box) return;
  const { from } = getPnlMonthRange();
  if (!priceAdviceManual) {
    const jobsAuto = getEstimatedMonthlyJobCount(from);
    const targetAuto = getTargetProfitPerJob();
    const costAuto = getAverageConfirmedJobCost();
    const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(Math.round(v)); };
    setVal('priceJobCount', jobsAuto);
    setVal('priceTargetProfit', targetAuto);
    setVal('priceJobCost', costAuto);
  }
  const overhead = getOverheadTotalForMonth(from);
  let jobs = parseInt(document.getElementById('priceJobCount')?.value, 10);
  if (!priceAdviceManual) jobs = Math.max(MIN_MONTHLY_JOBS, jobs || MIN_MONTHLY_JOBS);
  else jobs = Math.max(1, jobs || MIN_MONTHLY_JOBS);
  let targetProfit = parseFloat(document.getElementById('priceTargetProfit')?.value);
  if (!priceAdviceManual) targetProfit = Math.max(MIN_TARGET_PROFIT_PER_JOB, targetProfit || MIN_TARGET_PROFIT_PER_JOB);
  else targetProfit = Math.max(0, targetProfit || 0);
  const jobCost = Math.max(0, parseFloat(document.getElementById('priceJobCost')?.value) || 0);
  const fixedPerJob = overhead / jobs;
  const costFloor = fixedPerJob + jobCost + targetProfit;
  const hist = getHistoricalPriceStats('');
  const histAnchor = hist.count >= 2 ? hist.recentAvg : (hist.count === 1 ? hist.avg : 0);
  let suggested = costFloor;
  let modeNote = `~${jobs} iş/ay · hedef kâr ≥ ${formatMoneyShort(MIN_TARGET_PROFIT_PER_JOB)}`;
  if (histAnchor > 0) {
    const blended = Math.round(costFloor * 0.45 + histAnchor * 0.55);
    suggested = Math.max(costFloor, blended);
    modeNote = histAnchor >= costFloor
      ? `geçmiş fiyatların (${hist.count} iş) ağırlığı yüksek · ${jobs} iş/ay`
      : `maliyet tabanı korunuyor; geçmiş ort. ${formatMoneyShort(histAnchor)} · ${jobs} iş/ay`;
  }
  const planned = countPlannedJobsInMonth(from.getFullYear(), from.getMonth());

  box.innerHTML = `
    <div>Bu ay sabit yük: <b>${formatMoneyShort(overhead)}</b> · <b>${jobs} iş</b>/ay varsayımıyla${planned && planned < jobs ? ` (takvimde şimdilik ${planned} planlı)` : planned ? ` (takvimde ${planned} planlı)` : ''}</div>
    <div class="pa-big">${formatMoneyShort(suggested)} / iş</div>
    <div class="pa-row"><span>İş başına sabit pay</span><b>${formatMoneyShort(fixedPerJob)}</b></div>
    <div class="pa-row"><span>Tahmini iş maliyeti</span><b>${formatMoneyShort(jobCost)}</b></div>
    <div class="pa-row"><span>Hedef kâr</span><b>${formatMoneyShort(targetProfit)}</b></div>
    <div class="pa-row"><span>Maliyet tabanı</span><b>${formatMoneyShort(costFloor)}</b></div>
    ${histAnchor > 0 ? `<div class="pa-row"><span>Geçmiş ort. (yakın dönem)</span><b>${formatMoneyShort(histAnchor)}</b></div>` : ''}
    <div style="margin-top:8px;font-size:12px;color:var(--muted);">
      Akıllı taban: ${modeNote}. Teklif ekranı da aynı mantığı kullanır — bunun altına inme.
    </div>`;
}

function buildPnlServiceRows(cur) {
  const map = {};
  cur.quotes.filter(q => isQuoteConfirmed(q)).forEach(q => {
    const key = q.serviceType || '—';
    if (!map[key]) map[key] = { count: 0, revenue: 0, expense: 0 };
    const p = getQuoteProfit(q);
    map[key].count += 1;
    map[key].revenue += p.revenue;
    map[key].expense += p.expense;
  });
  return Object.entries(map)
    .map(([name, v]) => {
      const net = v.revenue - v.expense - (cur.fixedPerJob * v.count);
      return [name, v.count, formatMoneyShort(v.revenue), formatMoneyShort(v.expense), formatMoneyShort(net)];
    })
    .sort((a, b) => parseMoney(b[4]) - parseMoney(a[4]));
}

async function exportPnlCsv() {
  const { from, to, label } = getPnlMonthRange();
  const cur = computeMonthPnL(from, to);
  const content = buildBrandCsv({
    title: 'Aylık Gerçek P&L',
    meta: [
      ['Dönem', label],
      ['Onaylı iş', cur.confirmedCount],
      ['Onaylı gelir', formatMoneyShort(cur.revenue)],
      ['Potansiyel', formatMoneyShort(cur.potential)],
      ['İş giderleri', formatMoneyShort(cur.jobExp)],
      ['Sabit giderler', formatMoneyShort(cur.overhead)],
      ['Ay net', formatMoneyShort(cur.net)],
      ['Başabaş', formatMoneyShort(cur.breakeven)],
    ],
    headers: ['Hizmet', 'Adet', 'Ciro', 'İş gider', 'Net'],
    rows: buildPnlServiceRows(cur),
  });
  await saveBrandCsv(content, `ZV_PnL_${monthKeyFromDate(from)}.csv`);
}

async function exportPnlPdf() {
  const { from, to, label } = getPnlMonthRange();
  const cur = computeMonthPnL(from, to);
  const totalCost = cur.jobExp + cur.overhead;
  fillBrandReport({
    docLabel: 'Aylık P&L',
    ribbon: 'Gerçek Kâr',
    title: 'Aylık Gerçek P&L',
    subtitle: label,
    kpis: [
      { label: 'Onaylı iş', value: String(cur.confirmedCount) },
      { label: 'Gelir', value: formatMoneyShort(cur.revenue), tone: 'accent' },
      { label: 'Toplam gider', value: formatMoneyShort(totalCost), tone: 'warn' },
      { label: 'Ay net', value: formatMoneyShort(cur.net), tone: cur.net >= 0 ? 'accent' : 'loss' },
    ],
    sections: [
      {
        type: 'kv',
        title: 'Dönem kırılımı',
        rows: [
          ['İş gider', formatMoneyShort(cur.jobExp)],
          ['Sabit gider', formatMoneyShort(cur.overhead)],
          ['Başabaş', formatMoneyShort(cur.breakeven)],
          ['Potansiyel', formatMoneyShort(cur.potential)],
        ],
      },
      {
        title: 'Hizmet kârlılığı',
        headers: ['Hizmet', 'Adet', 'Ciro', 'İş gider', 'Net'],
        rows: buildPnlServiceRows(cur),
        alignEnd: true,
      },
    ],
  });
  await exportBrandReportPdf(`ZV_PnL_${monthKeyFromDate(from)}`);
}

/* —— İş Takvimi —— */
const JOB_STATUSES = ['Planlandı', 'Tamamlandı', 'İptal'];
const WEEKDAY_TR = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];

async function loadJobs() {
  allJobs = await invoke('load-jobs') || [];
  if (!Array.isArray(allJobs)) allJobs = [];
  jobsByDate = null;
  monthPnLCache = new Map();
}

function toIsoDate(d) {
  const x = d instanceof Date ? d : new Date(d);
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, '0');
  const day = String(x.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseIsoDateLocal(iso) {
  if (!iso) return null;
  const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  return new Date(parseInt(m[1], 10), parseInt(m[2], 10) - 1, parseInt(m[3], 10));
}

function formatIsoTrLong(iso) {
  const d = parseIsoDateLocal(iso);
  if (!d) return iso || '—';
  return d.toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
}

function getJobsForDate(iso) {
  if (!jobsByDate) {
    jobsByDate = new Map();
    allJobs.forEach(j => {
      if (!j.date) return;
      if (!jobsByDate.has(j.date)) jobsByDate.set(j.date, []);
      jobsByDate.get(j.date).push(j);
    });
  }
  return (jobsByDate.get(iso) || [])
    .slice()
    .sort((a, b) => String(a.startTime || '').localeCompare(String(b.startTime || '')));
}

function getJobsInRange(fromIso, toIso) {
  return allJobs.filter(j => j.date >= fromIso && j.date <= toIso);
}

function getVisibleScheduleJobs() {
  if (scheduleViewMode === 'week') {
    const start = startOfWeekMonday(scheduleCursor);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return getJobsInRange(toIsoDate(start), toIsoDate(end));
  }
  const y = scheduleCursor.getFullYear();
  const m = scheduleCursor.getMonth();
  const fromIso = toIsoDate(new Date(y, m, 1));
  const toIso = toIsoDate(new Date(y, m + 1, 0));
  return getJobsInRange(fromIso, toIso);
}

function getSchedulePeriodLabel() {
  if (scheduleViewMode === 'week') {
    const start = startOfWeekMonday(scheduleCursor);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return `${start.toLocaleDateString('tr-TR')} — ${end.toLocaleDateString('tr-TR')}`;
  }
  return scheduleCursor.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
}

async function exportScheduleCsv() {
  const list = getVisibleScheduleJobs().slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.startTime || '').localeCompare(String(b.startTime || '')));
  if (!list.length) { showToast('❌ Bu dönemde iş yok'); return; }
  const content = buildBrandCsv({
    title: 'İş Takvimi',
    meta: [
      ['Dönem', getSchedulePeriodLabel()],
      ['İş adedi', list.length],
    ],
    headers: ['Tarih', 'Saat', 'Müşteri', 'Hizmet', 'Eleman', 'Durum', 'Teklif', 'Not'],
    rows: list.map(j => [
      isoToTr(j.date), j.startTime || '—', j.clientName || '—', j.serviceType || '—',
      j.staffCount || '', j.status || '—', j.quoteNo || '', j.notes || '',
    ]),
  });
  await saveBrandCsv(content, `ZV_Takvim_${getExportFileDate()}.csv`);
}

async function exportSchedulePdf() {
  const list = getVisibleScheduleJobs().slice().sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.startTime || '').localeCompare(String(b.startTime || '')));
  if (!list.length) { showToast('❌ Bu dönemde iş yok'); return; }
  const planned = list.filter(j => j.status === 'Planlandı').length;
  const done = list.filter(j => j.status === 'Tamamlandı').length;
  fillBrandReport({
    docLabel: 'Takvim Raporu',
    ribbon: 'İş Planı',
    title: 'İş Takvimi',
    subtitle: getSchedulePeriodLabel(),
    kpis: [
      { label: 'Toplam iş', value: String(list.length) },
      { label: 'Planlandı', value: String(planned), tone: 'accent' },
      { label: 'Tamamlandı', value: String(done), tone: 'accent' },
      { label: 'İptal', value: String(list.filter(j => j.status === 'İptal').length), tone: 'warn' },
    ],
    sections: [{
      title: 'İşler',
      headers: ['Tarih', 'Saat', 'Müşteri', 'Hizmet', 'Durum', 'Eleman'],
      rows: list.slice(0, 45).map(j => [
        isoToTr(j.date), j.startTime || '—', j.clientName || '—',
        j.serviceType || '—', j.status || '—', String(j.staffCount || '—'),
      ]),
    }],
  });
  await exportBrandReportPdf('ZV_Takvim');
}

function startOfWeekMonday(d) {
  const x = startOfDay(d);
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  return x;
}

function chipClassForJob(job) {
  if (job.status === 'Tamamlandı') return 'done';
  if (job.status === 'İptal') return 'cancel';
  return '';
}

function setScheduleView(mode) {
  scheduleViewMode = mode === 'week' ? 'week' : 'month';
  const mBtn = document.getElementById('schedViewMonth');
  const wBtn = document.getElementById('schedViewWeek');
  if (mBtn) mBtn.classList.toggle('active', scheduleViewMode === 'month');
  if (wBtn) wBtn.classList.toggle('active', scheduleViewMode === 'week');
  renderScheduleTab();
}

function shiftSchedule(dir) {
  if (scheduleViewMode === 'week') {
    scheduleCursor.setDate(scheduleCursor.getDate() + dir * 7);
  } else {
    scheduleCursor = new Date(scheduleCursor.getFullYear(), scheduleCursor.getMonth() + dir, 1);
  }
  renderScheduleTab();
}

function goScheduleToday() {
  scheduleCursor = new Date();
  selectedScheduleDate = toIsoDate(new Date());
  cancelJobForm();
  renderScheduleTab();
}

function selectScheduleDay(iso) {
  selectedScheduleDate = iso;
  const d = parseIsoDateLocal(iso);
  if (d) scheduleCursor = new Date(d);
  cancelJobForm();
  renderScheduleTab();
}

function openScheduleDay(iso) {
  selectedScheduleDate = iso;
  const d = parseIsoDateLocal(iso);
  if (d) scheduleCursor = new Date(d);
  showTab('schedule', { target: document.querySelector('[data-tab="schedule"]') });
  cancelJobForm();
  renderScheduleTab();
}

function visibleScheduleRange() {
  if (scheduleViewMode === 'week') {
    const start = startOfWeekMonday(scheduleCursor);
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { from: toIsoDate(start), to: toIsoDate(end), start, end };
  }
  const y = scheduleCursor.getFullYear();
  const m = scheduleCursor.getMonth();
  const from = toIsoDate(new Date(y, m, 1));
  const to = toIsoDate(new Date(y, m + 1, 0));
  return { from, to, start: new Date(y, m, 1), end: new Date(y, m + 1, 0) };
}

function renderScheduleTab() {
  const range = visibleScheduleRange();
  const label = document.getElementById('scheduleMonthLabel');
  if (label) {
    if (scheduleViewMode === 'week') {
      label.textContent = `${range.start.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short' })} – ${range.end.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' })}`;
    } else {
      label.textContent = scheduleCursor.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
    }
  }

  const visibleJobs = getJobsInRange(range.from, range.to);
  const planned = visibleJobs.filter(j => j.status === 'Planlandı');
  const done = visibleJobs.filter(j => j.status === 'Tamamlandı');
  const staff = planned.reduce((s, j) => s + (parseInt(j.staffCount, 10) || 0), 0);
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('schedSumJobs', String(visibleJobs.filter(j => j.status !== 'İptal').length));
  set('schedSumPlanned', String(planned.length));
  set('schedSumDone', String(done.length));
  set('schedSumStaff', String(staff));

  const grid = document.getElementById('calGrid');
  const week = document.getElementById('calWeek');
  const weekdays = document.getElementById('calWeekdays');
  if (scheduleViewMode === 'month') {
    if (weekdays) weekdays.style.display = '';
    if (grid) { grid.style.display = ''; renderMonthGrid(grid); }
    if (week) week.style.display = 'none';
  } else {
    if (weekdays) weekdays.style.display = 'none';
    if (grid) grid.style.display = 'none';
    if (week) { week.style.display = ''; renderWeekView(week); }
  }

  renderScheduleDayPanel();
  populateJobQuoteSelect();
}

function renderMonthGrid(grid) {
  grid.innerHTML = '';
  const y = scheduleCursor.getFullYear();
  const m = scheduleCursor.getMonth();
  const first = new Date(y, m, 1);
  let startPad = first.getDay() - 1;
  if (startPad < 0) startPad = 6;
  const start = new Date(y, m, 1 - startPad);
  const todayIso = toIsoDate(new Date());

  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const iso = toIsoDate(d);
    const jobs = getJobsForDate(iso);
    const cell = document.createElement('div');
    cell.className = 'cal-cell';
    if (d.getMonth() !== m) cell.classList.add('other-month');
    if (iso === todayIso) cell.classList.add('today');
    if (iso === selectedScheduleDate) cell.classList.add('selected');

    const chips = jobs.slice(0, 3).map(j =>
      `<div class="cal-chip ${chipClassForJob(j)}">${escapeHtml((j.startTime || '').slice(0, 5))} ${escapeHtml(j.clientName || 'İş')}</div>`
    ).join('');
    const more = jobs.length > 3 ? `<div class="cal-more">+${jobs.length - 3} daha</div>` : '';

    cell.innerHTML = `<div class="cal-daynum">${d.getDate()}</div><div class="cal-chips">${chips}${more}</div>`;
    cell.addEventListener('click', () => selectScheduleDay(iso));
    grid.appendChild(cell);
  }
}

function renderWeekView(weekEl) {
  weekEl.innerHTML = '';
  const start = startOfWeekMonday(scheduleCursor);
  const todayIso = toIsoDate(new Date());
  for (let i = 0; i < 7; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const iso = toIsoDate(d);
    const jobs = getJobsForDate(iso);
    const row = document.createElement('div');
    row.className = 'cal-week-row';
    if (iso === todayIso) row.classList.add('today');
    if (iso === selectedScheduleDate) row.classList.add('selected');
    const chips = jobs.length
      ? jobs.map(j => `<div class="cal-chip ${chipClassForJob(j)}">${escapeHtml((j.startTime || '').slice(0, 5))}–${escapeHtml((j.endTime || '').slice(0, 5))} · ${escapeHtml(j.clientName || 'İş')} · ${parseInt(j.staffCount, 10) || 0} kişi</div>`).join('')
      : '<span class="muted-cell" style="font-size:12px;">İş yok</span>';
    row.innerHTML = `
      <div class="cal-week-date"><b>${d.getDate()}</b><span>${WEEKDAY_TR[d.getDay()]}</span></div>
      <div class="cal-week-jobs">${chips}</div>`;
    row.addEventListener('click', () => selectScheduleDay(iso));
    weekEl.appendChild(row);
  }
}

function renderScheduleDayPanel() {
  const title = document.getElementById('schedDayTitle');
  const meta = document.getElementById('schedDayMeta');
  const list = document.getElementById('schedDayList');
  const empty = document.getElementById('schedDayEmpty');
  const emptyText = document.getElementById('schedDayEmptyText');
  const addBtn = document.getElementById('schedAddBtn');

  if (!selectedScheduleDate) {
    if (title) title.textContent = 'Gün seçin';
    if (meta) meta.textContent = 'Takvimden bir güne tıklayın';
    if (list) list.innerHTML = '';
    if (empty) empty.style.display = '';
    if (emptyText) emptyText.textContent = 'Takvimden bir güne tıklayın.';
    if (addBtn) addBtn.disabled = true;
    return;
  }

  if (addBtn) addBtn.disabled = false;
  if (title) title.textContent = formatIsoTrLong(selectedScheduleDate);
  const jobs = getJobsForDate(selectedScheduleDate);
  if (meta) meta.textContent = `${jobs.length} iş`;

  if (!list) return;
  list.innerHTML = '';
  if (!jobs.length) {
    if (empty) empty.style.display = '';
    if (emptyText) emptyText.textContent = 'Bu gün için iş yok.';
    return;
  }
  if (empty) empty.style.display = 'none';

  jobs.forEach(job => {
    const card = document.createElement('div');
    card.className = 'sched-job-card';
    card.innerHTML = `
      <div class="sj-top">
        <b>${escapeHtml(job.clientName || '—')}</b>
        <span class="status-pill status-${statusSlug(job.status)}">${escapeHtml(job.status || 'Planlandı')}</span>
      </div>
      <div class="sj-meta">
        <div><strong>${escapeHtml((job.startTime || '').slice(0, 5) || '—')} – ${escapeHtml((job.endTime || '').slice(0, 5) || '—')}</strong> · ${parseInt(job.staffCount, 10) || 0} eleman</div>
        <div>${escapeHtml(job.serviceType || '—')}</div>
        <div>${escapeHtml(job.address || '—')}</div>
        ${job.quoteNo ? `<div>Teklif: ${escapeHtml(job.quoteNo)}</div>` : ''}
        ${job.notes ? `<div>Not: ${escapeHtml(job.notes)}</div>` : ''}
      </div>
      <div class="sj-actions history-actions"></div>`;
    const actions = card.querySelector('.sj-actions');
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = 'Düzenle';
    editBtn.addEventListener('click', () => editJob(job.id));
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.textContent = job.status === 'Tamamlandı' ? 'Planla' : 'Tamamla';
    doneBtn.addEventListener('click', () => toggleJobDone(job.id));
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'del';
    delBtn.textContent = 'Sil';
    delBtn.addEventListener('click', () => deleteJob(job.id));
    actions.appendChild(editBtn);
    actions.appendChild(doneBtn);
    actions.appendChild(delBtn);
    list.appendChild(card);
  });
}

function populateJobQuoteSelect() {
  const sel = document.getElementById('jobQuoteSelect');
  if (!sel) return;
  const current = sel.value;
  const quotes = allQuotes
    .filter(q => !q.archived && ['Onaylandı', 'PDF Hazır', 'Gönderildi'].includes(q.status || 'PDF Hazır'))
    .slice()
    .sort((a, b) => (parseTurkishDate(b.date)?.getTime() || 0) - (parseTurkishDate(a.date)?.getTime() || 0));
  sel.innerHTML = '<option value="">— Manuel / teklifsiz —</option>';
  quotes.forEach(q => {
    const opt = document.createElement('option');
    opt.value = q.id;
    opt.textContent = `${q.quoteNo || ''} · ${q.clientName || ''} · ${q.serviceType || ''}`;
    sel.appendChild(opt);
  });
  if (current && [...sel.options].some(o => o.value === current)) sel.value = current;
}

function onJobQuoteSelect() {
  const id = document.getElementById('jobQuoteSelect')?.value;
  if (!id) return;
  const q = allQuotes.find(x => String(x.id) === String(id));
  if (!q) return;
  const setVal = (elId, val) => { const el = document.getElementById(elId); if (el) el.value = val ?? ''; };
  setVal('jobClient', q.clientName === '—' ? '' : (q.clientName || ''));
  setVal('jobService', q.serviceType || '');
  setVal('jobAddress', q.clientAddress || '');
  setVal('jobStaff', q.staffCount || 2);
}

let editingJobPhotos = { before: [], after: [] };

function jobPhotoDisplaySrc(entry) {
  if (!entry) return '';
  if (typeof entry === 'string') return entry;
  if (entry.src) return entry.src;
  if (entry.path && window.Capacitor?.convertFileSrc) {
    try {
      return window.Capacitor.convertFileSrc(entry.uri || entry.path);
    } catch (_) {
      return entry.uri || '';
    }
  }
  return entry.uri || '';
}

function normalizeJobPhotos(photos) {
  const p = photos && typeof photos === 'object' ? photos : {};
  const norm = (list) => (Array.isArray(list) ? list.slice(0, 2).map((item) => {
    if (!item) return null;
    if (typeof item === 'string') {
      if (item.startsWith('data:')) return { src: item, legacy: true };
      return { path: item, src: jobPhotoDisplaySrc({ path: item }) };
    }
    return {
      path: item.path || null,
      uri: item.uri || null,
      src: item.src || jobPhotoDisplaySrc(item),
      legacy: !!item.legacy,
    };
  }).filter(Boolean) : []);
  return { before: norm(p.before), after: norm(p.after) };
}

function persistableJobPhotos(photos) {
  const n = normalizeJobPhotos(photos);
  const slim = (list) => list.map((item) => {
    if (item.path) return { path: item.path, uri: item.uri || null };
    if (item.legacy && item.src && item.src.length < 180000) return { src: item.src, legacy: true };
    return null;
  }).filter(Boolean);
  return { before: slim(n.before), after: slim(n.after) };
}

function renderJobPhotoPreviews() {
  const beforeHost = document.getElementById('jobPhotosBefore');
  const afterHost = document.getElementById('jobPhotosAfter');
  const paint = (host, list, kind) => {
    if (!host) return;
    host.innerHTML = '';
    list.forEach((entry, idx) => {
      const src = jobPhotoDisplaySrc(entry);
      if (!src) return;
      const fig = document.createElement('figure');
      fig.className = 'zv-job-photo';
      const img = document.createElement('img');
      img.src = src;
      img.alt = kind;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'zv-job-photo-del';
      btn.setAttribute('aria-label', 'Sil');
      btn.textContent = '×';
      btn.addEventListener('click', () => {
        editingJobPhotos[kind] = editingJobPhotos[kind].filter((_, i) => i !== idx);
        renderJobPhotoPreviews();
      });
      fig.appendChild(img);
      fig.appendChild(btn);
      host.appendChild(fig);
    });
  };
  paint(beforeHost, editingJobPhotos.before, 'before');
  paint(afterHost, editingJobPhotos.after, 'after');
}

async function persistJobPhotoFile(base64, format, kind) {
  const Filesystem = window.Capacitor?.Plugins?.Filesystem;
  if (!Filesystem) return null;
  const Directory = { Data: 'DATA' };
  const ext = (format || 'jpeg').replace('jpg', 'jpeg');
  const path = `job-photos/${Date.now()}_${kind}.${ext === 'png' ? 'png' : 'jpg'}`;
  const data = String(base64 || '').replace(/^data:image\/[a-zA-Z0-9+]+;base64,/, '');
  await Filesystem.writeFile({ path, data, directory: Directory.Data });
  const uriResult = await Filesystem.getUri({ path, directory: Directory.Data });
  const uri = uriResult?.uri || '';
  const src = window.Capacitor?.convertFileSrc ? window.Capacitor.convertFileSrc(uri) : uri;
  return { path, uri, src };
}

async function captureJobPhoto(kind) {
  const key = kind === 'after' ? 'after' : 'before';
  if (editingJobPhotos[key].length >= 2) {
    showToast('En fazla 2 fotoğraf');
    return;
  }
  const Camera = window.Capacitor?.Plugins?.Camera;
  if (!Camera) {
    showToast('Kamera yalnızca cihazda kullanılabilir');
    return;
  }
  try {
    window.__zvBioLockPause = Date.now();
    window.__zvShareLockPause = Date.now();
    if (Camera.checkPermissions) {
      let perm = await Camera.checkPermissions();
      if (perm?.camera !== 'granted' && perm?.photos !== 'granted') {
        perm = await Camera.requestPermissions?.({ permissions: ['camera', 'photos'] });
      }
    }
    const photo = await Camera.getPhoto({
      quality: 52,
      allowEditing: false,
      resultType: 'base64',
      source: 'PROMPT',
      width: 900,
      correctOrientation: true,
    });
    const b64 = photo?.base64String || '';
    if (!b64) {
      showToast('Fotoğraf alınamadı');
      return;
    }
    let entry = await persistJobPhotoFile(b64, photo.format, key);
    if (!entry) {
      // Web / Filesystem yok — küçük dataUrl yedek (quota koruması)
      const dataUrl = `data:image/${photo.format || 'jpeg'};base64,${b64}`;
      if (dataUrl.length > 220000) {
        showToast('❌ Fotoğraf çok büyük — cihazda tekrar deneyin');
        return;
      }
      entry = { src: dataUrl, legacy: true };
    }
    editingJobPhotos[key].push(entry);
    renderJobPhotoPreviews();
    window.zvHaptic?.('LIGHT');
  } catch (err) {
    if (String(err?.message || err).toLowerCase().includes('cancel')) return;
    showToast('❌ Kamera: ' + (err?.message || 'erişim yok'));
  } finally {
    window.__zvShareLockPause = Date.now();
  }
}

function startNewJob() {
  if (!selectedScheduleDate) {
    showToast('❌ Önce bir gün seçin');
    return;
  }
  editingJobId = null;
  editingJobPhotos = { before: [], after: [] };
  const card = document.getElementById('jobFormCard');
  if (card) card.style.display = '';
  const title = document.getElementById('jobFormTitle');
  if (title) title.textContent = 'İş Ata';
  populateJobQuoteSelect();
  document.getElementById('jobQuoteSelect').value = '';
  document.getElementById('jobClient').value = '';
  document.getElementById('jobService').value = '';
  document.getElementById('jobAddress').value = '';
  document.getElementById('jobStart').value = '09:00';
  document.getElementById('jobEnd').value = '13:00';
  document.getElementById('jobStaff').value = '2';
  document.getElementById('jobStatus').value = 'Planlandı';
  document.getElementById('jobNotes').value = '';
  renderJobPhotoPreviews();
}

function cancelJobForm() {
  editingJobId = null;
  editingJobPhotos = { before: [], after: [] };
  const card = document.getElementById('jobFormCard');
  if (card) card.style.display = 'none';
}

function editJob(jobId) {
  const job = allJobs.find(j => String(j.id) === String(jobId));
  if (!job) return;
  editingJobId = job.id;
  selectedScheduleDate = job.date;
  editingJobPhotos = normalizeJobPhotos(job.photos);
  const card = document.getElementById('jobFormCard');
  if (card) card.style.display = '';
  const title = document.getElementById('jobFormTitle');
  if (title) title.textContent = 'İşi Düzenle';
  populateJobQuoteSelect();
  document.getElementById('jobQuoteSelect').value = job.quoteId != null ? String(job.quoteId) : '';
  document.getElementById('jobClient').value = job.clientName || '';
  document.getElementById('jobService').value = job.serviceType || '';
  document.getElementById('jobAddress').value = job.address || '';
  document.getElementById('jobStart').value = job.startTime || '09:00';
  document.getElementById('jobEnd').value = job.endTime || '13:00';
  document.getElementById('jobStaff').value = job.staffCount || 2;
  document.getElementById('jobStatus').value = job.status || 'Planlandı';
  document.getElementById('jobNotes').value = job.notes || '';
  renderJobPhotoPreviews();
  renderScheduleDayPanel();
}

async function saveJobForm() {
  if (!selectedScheduleDate) {
    showToast('❌ Gün seçili değil');
    return;
  }
  const client = (document.getElementById('jobClient')?.value || '').trim();
  if (!client) {
    showToast('❌ Müşteri adı gerekli');
    return;
  }
  const startTime = document.getElementById('jobStart')?.value || '09:00';
  const endTime = document.getElementById('jobEnd')?.value || '13:00';
  if (startTime && endTime && endTime < startTime) {
    showToast('❌ Bitiş saati başlangıçtan önce olamaz');
    return;
  }
  const quoteId = document.getElementById('jobQuoteSelect')?.value || null;
  const quote = quoteId ? allQuotes.find(q => String(q.id) === String(quoteId)) : null;
  const existing = editingJobId ? allJobs.find(j => String(j.id) === String(editingJobId)) : null;

  const jobData = {
    id: existing?.id || ('job-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7)),
    date: selectedScheduleDate,
    startTime,
    endTime,
    staffCount: parseInt(document.getElementById('jobStaff')?.value, 10) || 1,
    status: document.getElementById('jobStatus')?.value || 'Planlandı',
    clientName: client,
    serviceType: (document.getElementById('jobService')?.value || '').trim(),
    address: (document.getElementById('jobAddress')?.value || '').trim(),
    notes: (document.getElementById('jobNotes')?.value || '').trim(),
    quoteId: quote ? quote.id : null,
    quoteNo: quote ? quote.quoteNo : (existing?.quoteNo || null),
    photos: persistableJobPhotos(editingJobPhotos),
    recurring: !!existing?.recurring,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  const result = await invoke('save-job', jobData);
  if (!result?.success) {
    showToast('❌ İş kaydedilemedi');
    return;
  }
  await loadJobs();
  cancelJobForm();
  renderScheduleTab();
  renderDashboard();
  window.ZVNotifications?.scheduleSyncSoon?.(400);
  window.ZVEnhance?.markSynced?.();
  showToast(existing ? '✅ İş güncellendi' : '✅ İş planlandı');
}

async function toggleJobDone(jobId) {
  const job = allJobs.find(j => String(j.id) === String(jobId));
  if (!job) return;
  const next = {
    ...job,
    status: job.status === 'Tamamlandı' ? 'Planlandı' : 'Tamamlandı',
    updatedAt: new Date().toISOString(),
  };
  const result = await invoke('save-job', next);
  if (!result?.success) { showToast('❌ Güncellenemedi'); return; }
  await loadJobs();
  renderScheduleTab();
  renderDashboard();
}

async function deleteJob(jobId) {
  if (!confirm('Bu iş silinsin mi?')) return;
  const result = await invoke('delete-job', jobId);
  if (!result?.success) { showToast('❌ Silinemedi'); return; }
  if (String(editingJobId) === String(jobId)) cancelJobForm();
  await loadJobs();
  renderScheduleTab();
  renderDashboard();
  showToast('🗑 İş silindi');
}

function renderDashScheduleInsights() {
  const summary = document.getElementById('dashScheduleSummary');
  const list = document.getElementById('dashScheduleList');
  const start = startOfWeekMonday(new Date());
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  const from = toIsoDate(start);
  const to = toIsoDate(end);
  const weekJobs = getJobsInRange(from, to).filter(j => j.status !== 'İptal');
  const todayIso = toIsoDate(new Date());
  const todayJobs = weekJobs.filter(j => j.date === todayIso);
  const planned = weekJobs.filter(j => j.status === 'Planlandı');
  const staff = planned.reduce((s, j) => s + (parseInt(j.staffCount, 10) || 0), 0);

  if (summary) {
    summary.innerHTML = `
      <div class="inv-sum-row"><span>Bu hafta iş</span><b>${weekJobs.length}</b></div>
      <div class="inv-sum-row"><span>Bugün</span><b>${todayJobs.length}</b></div>
      <div class="inv-sum-row"><span>Planlanan eleman</span><b>${staff}</b></div>`;
  }

  if (list) {
    const upcoming = weekJobs
      .filter(j => j.date >= todayIso && j.status === 'Planlandı')
      .sort((a, b) => (a.date + (a.startTime || '')).localeCompare(b.date + (b.startTime || '')))
      .slice(0, 6);
    if (!upcoming.length) {
      list.innerHTML = '<div class="muted-cell" style="font-size:12px;padding:4px 0;">Önümüzdeki günlerde planlı iş yok</div>';
    } else {
      list.innerHTML = upcoming.map(j => {
        const d = parseIsoDateLocal(j.date);
        const dayLabel = d ? d.toLocaleDateString('tr-TR', { weekday: 'short', day: 'numeric', month: 'short' }) : j.date;
        return `<div class="dash-sched-item" data-date="${escapeHtml(j.date)}">
          <div class="ds-left">
            <b>${escapeHtml(j.clientName || '—')}</b>
            <span>${escapeHtml(dayLabel)} · ${escapeHtml(j.serviceType || '')} · ${parseInt(j.staffCount, 10) || 0} kişi</span>
          </div>
          <span class="ds-time">${escapeHtml((j.startTime || '').slice(0, 5))}</span>
        </div>`;
      }).join('');
      list.querySelectorAll('.dash-sched-item').forEach(el => {
        el.addEventListener('click', () => openScheduleDay(el.dataset.date));
      });
    }
  }
}

function showToast(message, opts = {}) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 3000);
  if (opts.haptic === false) return;
  try {
    const m = String(message || '');
    if (m.includes('❌')) window.zvHaptic?.('error');
    else if (m.includes('✅')) window.zvHaptic?.('success');
  } catch (_) {
    /* ignore */
  }
}

/* —— Gündelikçiler —— */
const WORKER_COLOR_PALETTE = [
  '#3dd68c', '#5b8def', '#f0b429', '#e86b9a',
  '#9b7bff', '#2ec4b6', '#ff7a59', '#a8dadc',
  '#f4a261', '#6c9bcf', '#c9a227', '#7bdff2',
];

function getDefaultWorkerCommission() {
  const n = parseFloat(companySettings?.defaults?.workerCommission);
  return !isNaN(n) && n >= 0 ? n : 500;
}

async function loadWorkers() {
  allWorkers = await invoke('load-workers') || [];
  if (!Array.isArray(allWorkers)) allWorkers = [];
  // Renkleri sadece bellekte doldur — her açılışta disk yazma donması yaratmasın
  ensureWorkerColorsInMemory();
}

async function loadWorkerVisits() {
  allWorkerVisits = await invoke('load-worker-visits') || [];
  if (!Array.isArray(allWorkerVisits)) allWorkerVisits = [];
  visitsByDate = null;
  monthPnLCache = new Map();
}

function getWorkerById(id) {
  return allWorkers.find(w => String(w.id) === String(id));
}

function hashWorkerColorIndex(id) {
  const s = String(id || '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  return Math.abs(h) % WORKER_COLOR_PALETTE.length;
}

function getWorkerColor(workerOrId) {
  const w = typeof workerOrId === 'object' && workerOrId
    ? workerOrId
    : getWorkerById(workerOrId);
  if (w?.color) return w.color;
  return WORKER_COLOR_PALETTE[hashWorkerColorIndex(w?.id || workerOrId)];
}

function ensureWorkerColorsInMemory() {
  const used = new Set(allWorkers.map(w => w.color).filter(Boolean));
  allWorkers.forEach(w => {
    if (w.color) return;
    let color = WORKER_COLOR_PALETTE[hashWorkerColorIndex(w.id)];
    if (used.has(color)) {
      color = WORKER_COLOR_PALETTE.find(c => !used.has(c)) || color;
    }
    used.add(color);
    w.color = color;
  });
}

function findWorkerDayConflicts(workerIds, date, excludeVisitId) {
  const ids = [...new Set((workerIds || []).filter(Boolean).map(String))];
  if (!ids.length || !date) return [];
  const conflicts = [];
  ids.forEach(wid => {
    const others = allWorkerVisits.filter(v =>
      v.date === date
      && String(v.id) !== String(excludeVisitId || '')
      && (v.assignments || []).some(a => String(a.workerId) === wid)
    );
    if (others.length) {
      conflicts.push({
        workerId: wid,
        name: getWorkerById(wid)?.name || 'Kişi',
        visits: others,
      });
    }
  });
  return conflicts;
}

function dateHasWorkerConflict(iso) {
  const visits = allWorkerVisits.filter(v => v.date === iso);
  const seen = new Map();
  for (const v of visits) {
    for (const a of (v.assignments || [])) {
      const wid = String(a.workerId || '');
      if (!wid) continue;
      if (seen.has(wid)) return true;
      seen.set(wid, v.id);
    }
  }
  return false;
}

function workerIdsOnDate(iso, workerId) {
  return allWorkerVisits.filter(v =>
    v.date === iso
    && (v.assignments || []).some(a => String(a.workerId) === String(workerId))
  ).length > 1;
}

function generateRepeatDates(startIso, mode, untilIso) {
  const start = parseIsoDateLocal(startIso);
  if (!start || !mode) return [startIso];
  const until = untilIso ? parseIsoDateLocal(untilIso) : null;
  const step = mode === 'biweekly' ? 14 : 7;
  const maxDefaultWeeks = mode === 'biweekly' ? 12 : 16;
  const hardCap = 26;
  const dates = [startIso];
  let cursor = new Date(start);
  let guard = 0;
  while (guard < hardCap) {
    guard += 1;
    cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + step);
    if (until) {
      if (cursor > until) break;
    } else if (dates.length >= maxDefaultWeeks) {
      break;
    }
    dates.push(toIsoDate(cursor));
  }
  return dates;
}

function onWorkerRepeatChange() {
  const mode = document.getElementById('wvRepeat')?.value || '';
  const field = document.getElementById('wvRepeatUntilField');
  if (field) field.style.display = mode ? '' : 'none';
  if (mode && !document.getElementById('wvRepeatUntil')?.value) {
    const base = document.getElementById('wvDate')?.value || toIsoDate(new Date());
    const d = parseIsoDateLocal(base);
    if (d) {
      // Varsayılan: 4 tekrar (haftalık ~28 gün, iki haftada bir ~42 gün)
      const end = new Date(d.getFullYear(), d.getMonth(), d.getDate() + (mode === 'biweekly' ? 42 : 28));
      const until = document.getElementById('wvRepeatUntil');
      if (until) until.value = toIsoDate(end);
    }
  }
}

function refreshWorkerConflictHint() {
  const box = document.getElementById('wvConflictBox');
  if (!box) return;
  const date = document.getElementById('wvDate')?.value;
  const assignments = readVisitAssignmentsFromDom();
  const conflicts = findWorkerDayConflicts(
    assignments.map(a => a.workerId),
    date,
    editingWorkerVisitId
  );
  if (!conflicts.length) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.style.display = '';
  box.innerHTML = conflicts.map(c => {
    const homes = c.visits.map(v => v.clientName || 'Ev').join(', ');
    return `<b>${escapeHtml(c.name)}</b> bu gün zaten dolu: ${escapeHtml(homes)}`;
  }).join('<br>');
}

function getWorkerMonthRange() {
  const from = new Date(workerCalCursor.getFullYear(), workerCalCursor.getMonth(), 1);
  const to = endOfDay(new Date(workerCalCursor.getFullYear(), workerCalCursor.getMonth() + 1, 0));
  return {
    from,
    to,
    label: from.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' }),
  };
}

function shiftWorkerCal(dir) {
  workerCalCursor = new Date(workerCalCursor.getFullYear(), workerCalCursor.getMonth() + dir, 1);
  selectedWorkerVisitDate = null;
  renderWorkerKpis();
  renderWorkerList();
  renderWorkerCalendar();
  renderWorkerDayPanel();
  renderSelectedWorkerSummary();
}

function goWorkerCalToday() {
  workerCalCursor = new Date();
  selectedWorkerVisitDate = toIsoDate(new Date());
  renderWorkerKpis();
  renderWorkerList();
  renderWorkerCalendar();
  renderWorkerDayPanel();
  renderSelectedWorkerSummary();
}

function clearWorkerCalSelection() {
  selectedWorkerId = null;
  selectedWorkerVisitDate = null;
  const payFilter = document.getElementById('visitPayFilter');
  if (payFilter) payFilter.value = '';
  cancelWorkerVisitForm();
  renderWorkersTab();
}

function onWorkerMonthChange() {
  renderWorkerKpis();
  renderWorkerList();
  renderWorkerCalendar();
  renderWorkerDayPanel();
  renderSelectedWorkerSummary();
}

function visitInRange(visit, from, to) {
  const d = parseIsoDateLocal(visit.date);
  return d && d >= from && d <= to;
}

function getVisitWorkerPayTotal(visit) {
  return (visit.assignments || []).reduce((s, a) => s + (parseFloat(a.pay) || 0), 0);
}

function getVisitPool(visit) {
  const fee = parseFloat(visit.jobFee) || 0;
  const commission = parseFloat(visit.commission) || 0;
  return Math.max(0, fee - commission);
}

function visitMatchesWorkerFilter(visit) {
  if (!selectedWorkerId) return true;
  return (visit.assignments || []).some(a => String(a.workerId) === String(selectedWorkerId));
}

function getFilteredWorkerVisits() {
  const { from, to } = getWorkerMonthRange();
  const payFilter = document.getElementById('visitPayFilter')?.value || '';
  return allWorkerVisits
    .filter(v => visitInRange(v, from, to))
    .filter(v => visitMatchesWorkerFilter(v))
    .filter(v => {
      if (payFilter && (v.paymentStatus || 'Bekliyor') !== payFilter) return false;
      return true;
    })
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
}

function getWorkerVisitsForDate(iso) {
  const payFilter = document.getElementById('visitPayFilter')?.value || '';
  if (!visitsByDate) {
    visitsByDate = new Map();
    allWorkerVisits.forEach(v => {
      if (!v.date) return;
      if (!visitsByDate.has(v.date)) visitsByDate.set(v.date, []);
      visitsByDate.get(v.date).push(v);
    });
  }
  return (visitsByDate.get(iso) || [])
    .filter(v => visitMatchesWorkerFilter(v))
    .filter(v => !payFilter || (v.paymentStatus || 'Bekliyor') === payFilter)
    .slice()
    .sort((a, b) => String(a.clientName || '').localeCompare(String(b.clientName || ''), 'tr'));
}

function renderWorkersTab() {
  renderWorkerKpis();
  renderWorkerList();
  populateWorkerClientDatalist();
  renderWorkerCalendar();
  renderWorkerDayPanel();
  renderSelectedWorkerSummary();
}

function isAssignmentPaid(visit, assignment) {
  if (!assignment) return false;
  if (assignment.paymentStatus) return assignment.paymentStatus === 'Ödendi';
  if (typeof assignment.paid === 'boolean') return assignment.paid;
  return (visit?.paymentStatus || 'Bekliyor') === 'Ödendi';
}

function renderWorkerKpis() {
  const { from, to } = getWorkerMonthRange();
  const visits = allWorkerVisits.filter(v => visitInRange(v, from, to) && visitMatchesWorkerFilter(v));
  let fee = 0;
  let commission = 0;
  let pay = 0;
  let paidCount = 0;
  let pendingPay = 0;
  let payRows = 0;
  visits.forEach(v => {
    fee += parseFloat(v.jobFee) || 0;
    commission += parseFloat(v.commission) || 0;
    if (selectedWorkerId) {
      (v.assignments || []).forEach(a => {
        if (String(a.workerId) !== String(selectedWorkerId)) return;
        const p = parseFloat(a.pay) || 0;
        pay += p;
        payRows += 1;
        if (isAssignmentPaid(v, a)) paidCount += 1;
        else pendingPay += p;
      });
    } else {
      const p = getVisitWorkerPayTotal(v);
      pay += p;
      payRows += 1;
      if ((v.paymentStatus || 'Bekliyor') === 'Ödendi') paidCount += 1;
      else pendingPay += p;
    }
  });
  const set = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
  set('wkSumVisits', String(visits.length));
  set('wkSumFee', formatMoneyShort(fee));
  set('wkSumCommission', formatMoneyShort(commission));
  set('wkSumPay', formatMoneyShort(pay));
  set('wkSumWorkers', String(allWorkers.filter(w => w.active !== false).length));
  set('wkSumPaid', String(paidCount));
  set('wkSumPending', formatMoneyShort(pendingPay));
  set('wkSumAvgComm', formatMoneyShort(visits.length ? commission / visits.length : 0));
}

function renderWorkerList() {
  const list = document.getElementById('workerList');
  const countEl = document.getElementById('workerCount');
  if (!list) return;
  const { from, to } = getWorkerMonthRange();
  const monthVisits = allWorkerVisits.filter(v => visitInRange(v, from, to));
  const sorted = allWorkers.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), 'tr'));
  if (countEl) countEl.textContent = `${sorted.length} kişi`;
  if (!sorted.length) {
    list.innerHTML = '<div class="muted-cell" style="font-size:12px;">Henüz gündelikçi yok. + Kişi ile ekleyin.</div>';
    return;
  }
  list.innerHTML = '';
  sorted.forEach(w => {
    let jobs = 0;
    let earned = 0;
    monthVisits.forEach(v => {
      (v.assignments || []).forEach(a => {
        if (String(a.workerId) === String(w.id)) {
          jobs += 1;
          earned += parseFloat(a.pay) || 0;
        }
      });
    });
    const row = document.createElement('div');
    row.className = 'worker-item'
      + (String(selectedWorkerId) === String(w.id) ? ' selected' : '')
      + (w.active === false ? ' inactive' : '');
    const color = getWorkerColor(w);
    row.innerHTML = `
      <div class="wk-left">
        <div class="wk-name-row">
          <span class="wk-dot" style="background:${escapeHtml(color)}"></span>
          <b>${escapeHtml(w.name || '—')}</b>
        </div>
        <span>${escapeHtml(w.phone || 'Telefon yok')}${w.active === false ? ' · pasif' : ''}</span>
      </div>
      <div class="wk-right">
        <b>${formatMoneyShort(earned)}</b>
        <span>${jobs} görev</span>
      </div>`;
    row.style.borderLeft = `3px solid ${color}`;
    row.addEventListener('click', () => {
      selectedWorkerId = String(selectedWorkerId) === String(w.id) ? null : w.id;
      renderWorkerKpis();
      renderWorkerList();
      renderSelectedWorkerSummary();
      renderWorkerCalendar();
      renderWorkerDayPanel();
    });
    const actions = document.createElement('div');
    actions.className = 'history-actions';
    actions.style.marginLeft = '8px';
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = 'Düzenle';
    editBtn.addEventListener('click', (e) => { e.stopPropagation(); editWorker(w.id); });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'del';
    delBtn.textContent = 'Sil';
    delBtn.addEventListener('click', (e) => { e.stopPropagation(); deleteWorker(w.id); });
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    row.appendChild(actions);
    list.appendChild(row);
  });
}

function getWorkerMonthSettlement(workerId) {
  const { from, to, label } = getWorkerMonthRange();
  const rows = [];
  let earned = 0;
  let paid = 0;
  let pending = 0;
  const visitIdsPending = [];
  allWorkerVisits.filter(v => visitInRange(v, from, to)).forEach(v => {
    (v.assignments || []).forEach(a => {
      if (String(a.workerId) !== String(workerId)) return;
      const pay = parseFloat(a.pay) || 0;
      earned += pay;
      const isPaid = isAssignmentPaid(v, a);
      if (isPaid) paid += pay;
      else {
        pending += pay;
        visitIdsPending.push(v.id);
      }
      rows.push({
        date: v.date,
        client: v.clientName,
        pay,
        paid: isPaid,
        visitId: v.id,
      });
    });
  });
  return {
    label,
    rows,
    earned,
    paid,
    pending,
    visitIdsPending: [...new Set(visitIdsPending)],
  };
}

function renderSelectedWorkerSummary() {
  const box = document.getElementById('workerPersonSummary');
  if (!box) return;
  if (!selectedWorkerId) {
    box.innerHTML = 'Soldan bir gündelikçi seçince ay özeti ve ödeme kapanışı burada görünür.';
    return;
  }
  const w = getWorkerById(selectedWorkerId);
  if (!w) {
    box.innerHTML = 'Kişi bulunamadı.';
    return;
  }
  const settle = getWorkerMonthSettlement(w.id);
  const color = getWorkerColor(w);
  box.innerHTML = `
    <div class="wk-name-row" style="margin-bottom:6px;">
      <span class="wk-dot" style="background:${escapeHtml(color)}"></span>
      <b>${escapeHtml(w.name)}</b>
    </div>
    ${escapeHtml(settle.label)} · <b>${settle.rows.length}</b> ev · kazanç <b>${formatMoneyShort(settle.earned)}</b>
    <div class="worker-settle">
      <div class="worker-settle-row"><span>Ödenen</span><b class="ok">${formatMoneyShort(settle.paid)}</b></div>
      <div class="worker-settle-row"><span>Kalan</span><b class="warn">${formatMoneyShort(settle.pending)}</b></div>
      <div class="worker-settle-actions">
        <button type="button" class="filter-clear-btn accent-btn" id="wkMarkMonthPaidBtn" ${settle.pending > 0 ? '' : 'disabled'}>Ayı ödendi işaretle</button>
      </div>
    </div>
    ${settle.rows.length
      ? `<div style="margin-top:8px;">${settle.rows.slice(0, 8).map(r =>
        `${escapeHtml(isoToTr(r.date))} · ${escapeHtml(r.client || '—')} · ${formatMoneyShort(r.pay)}${r.paid ? ' · ✓' : ''}`
      ).join('<br>')}${settle.rows.length > 8 ? '<br>…' : ''}</div>`
      : '<div style="margin-top:6px;">Bu dönemde görev yok.</div>'}`;
  const btn = document.getElementById('wkMarkMonthPaidBtn');
  if (btn) btn.addEventListener('click', () => markWorkerMonthPaid(w.id));
}

async function markWorkerMonthPaid(workerId) {
  const settle = getWorkerMonthSettlement(workerId);
  if (!settle.visitIdsPending.length) {
    showToast('✅ Bekleyen ödeme yok');
    return;
  }
  const w = getWorkerById(workerId);
  if (!confirm(`${w?.name || 'Kişi'} için ${settle.label} kalan ${formatMoneyShort(settle.pending)} ödendi işaretlensin mi? (${settle.visitIdsPending.length} görev)`)) {
    return;
  }
  for (const id of settle.visitIdsPending) {
    const v = allWorkerVisits.find(x => String(x.id) === String(id));
    if (!v) continue;
    const assignments = (v.assignments || []).map(a => {
      if (String(a.workerId) !== String(workerId)) return a;
      return { ...a, paymentStatus: 'Ödendi', paid: true };
    });
    const probe = { ...v, assignments };
    const allPaid = assignments.length > 0 && assignments.every(a => isAssignmentPaid(probe, a));
    const next = {
      ...v,
      assignments,
      paymentStatus: allPaid ? 'Ödendi' : 'Bekliyor',
      updatedAt: new Date().toISOString(),
    };
    const result = await invoke('save-worker-visit', next);
    if (!result?.success) {
      showToast('❌ Bazı kayıtlar güncellenemedi');
      await loadWorkerVisits();
      renderWorkersTab();
      return;
    }
  }
  await loadWorkerVisits();
  renderWorkersTab();
  showToast(`✅ ${settle.visitIdsPending.length} görev ödendi`);
}

function populateWorkerClientDatalist() {
  const dl = document.getElementById('wvClientList');
  if (!dl) return;
  const names = [...new Set(allCustomers.filter(c => !c.archived).map(c => c.name).filter(Boolean))];
  dl.innerHTML = names.map(n => `<option value="${escapeHtml(n)}"></option>`).join('');
}

function onWorkerVisitClientInput() {
  const name = document.getElementById('wvClient')?.value?.trim();
  if (!name) return;
  const c = allCustomers.find(x => customerMatchesName(x, name));
  if (!c) return;
  const addr = document.getElementById('wvAddress');
  if (addr && !addr.value && c.address && c.address !== '—') addr.value = c.address;
}

function nextFreeWorkerColor() {
  const used = new Set(allWorkers.map(w => w.color).filter(Boolean));
  return WORKER_COLOR_PALETTE.find(c => !used.has(c)) || WORKER_COLOR_PALETTE[allWorkers.length % WORKER_COLOR_PALETTE.length];
}

function startNewWorker() {
  editingWorkerId = null;
  const card = document.getElementById('workerFormCard');
  if (card) card.style.display = '';
  const title = document.getElementById('workerFormTitle');
  if (title) title.textContent = 'Gündelikçi Ekle';
  document.getElementById('wkName').value = '';
  document.getElementById('wkPhone').value = '';
  document.getElementById('wkNotes').value = '';
  document.getElementById('wkColor').value = nextFreeWorkerColor();
  document.getElementById('wkActive').checked = true;
}

function cancelWorkerForm() {
  editingWorkerId = null;
  const card = document.getElementById('workerFormCard');
  if (card) card.style.display = 'none';
}

function editWorker(id) {
  const w = getWorkerById(id);
  if (!w) return;
  editingWorkerId = w.id;
  const card = document.getElementById('workerFormCard');
  if (card) card.style.display = '';
  const title = document.getElementById('workerFormTitle');
  if (title) title.textContent = 'Gündelikçiyi Düzenle';
  document.getElementById('wkName').value = w.name || '';
  document.getElementById('wkPhone').value = w.phone || '';
  document.getElementById('wkNotes').value = w.notes || '';
  document.getElementById('wkColor').value = getWorkerColor(w);
  document.getElementById('wkActive').checked = w.active !== false;
}

async function saveWorkerForm() {
  const name = (document.getElementById('wkName')?.value || '').trim();
  if (!name) { showToast('❌ Ad zorunlu'); return; }
  const existing = editingWorkerId ? getWorkerById(editingWorkerId) : null;
  const data = {
    id: existing?.id || ('wk-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6)),
    name,
    phone: (document.getElementById('wkPhone')?.value || '').trim(),
    notes: (document.getElementById('wkNotes')?.value || '').trim(),
    color: document.getElementById('wkColor')?.value || nextFreeWorkerColor(),
    active: !!document.getElementById('wkActive')?.checked,
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  const result = await invoke('save-worker', data);
  if (!result?.success) { showToast('❌ Kaydedilemedi'); return; }
  await loadWorkers();
  cancelWorkerForm();
  renderWorkersTab();
  showToast(existing ? '✅ Gündelikçi güncellendi' : '✅ Gündelikçi eklendi');
}

async function deleteWorker(id) {
  const used = allWorkerVisits.some(v => (v.assignments || []).some(a => String(a.workerId) === String(id)));
  if (used && !confirm('Bu kişinin görev kayıtları var. Silmek görev geçmişindeki adı boş bırakmaz; yine de kişiyi silmek istiyor musun?')) return;
  if (!used && !confirm('Bu gündelikçi silinsin mi?')) return;
  const result = await invoke('delete-worker', id);
  if (!result?.success) { showToast('❌ Silinemedi'); return; }
  if (String(selectedWorkerId) === String(id)) selectedWorkerId = null;
  if (String(editingWorkerId) === String(id)) cancelWorkerForm();
  await loadWorkers();
  renderWorkersTab();
  showToast('🗑 Gündelikçi silindi');
}

function startNewWorkerVisit(isoDate) {
  if (!allWorkers.filter(w => w.active !== false).length) {
    showToast('❌ Önce en az bir gündelikçi ekleyin');
    return;
  }
  const date = isoDate || selectedWorkerVisitDate || toIsoDate(new Date());
  selectedWorkerVisitDate = date;
  const d = parseIsoDateLocal(date);
  if (d) workerCalCursor = new Date(d.getFullYear(), d.getMonth(), 1);
  editingWorkerVisitId = null;
  const card = document.getElementById('visitFormCard');
  if (card) card.style.display = '';
  const title = document.getElementById('visitFormTitle');
  if (title) title.textContent = 'Görev Ekle';
  document.getElementById('wvDate').value = date;
  document.getElementById('wvDate').onchange = refreshWorkerConflictHint;
  document.getElementById('wvPayStatus').value = 'Bekliyor';
  document.getElementById('wvClient').value = '';
  document.getElementById('wvService').value = '';
  document.getElementById('wvAddress').value = '';
  document.getElementById('wvFee').value = '';
  document.getElementById('wvCommission').value = String(getDefaultWorkerCommission());
  document.getElementById('wvNotes').value = '';
  const repeat = document.getElementById('wvRepeat');
  if (repeat) repeat.value = '';
  const repeatWrap = document.getElementById('wvRepeatWrap');
  if (repeatWrap) repeatWrap.style.display = '';
  onWorkerRepeatChange();
  const list = document.getElementById('wvAssignList');
  if (list) list.innerHTML = '';
  addVisitAssignmentRow(selectedWorkerId || '');
  onVisitMoneyChange();
  refreshWorkerConflictHint();
  // Form açıkken takvimi yeniden çizme — focus kaçmasın / yazı takılmasın
  const addBtn = document.getElementById('workerDayAddBtn');
  if (addBtn && selectedWorkerVisitDate) addBtn.disabled = false;
}

function startNewWorkerVisitForSelectedDay() {
  if (!selectedWorkerVisitDate) {
    showToast('❌ Önce takvimden bir gün seçin');
    return;
  }
  startNewWorkerVisit(selectedWorkerVisitDate);
}

function selectWorkerCalDay(iso) {
  selectedWorkerVisitDate = iso;
  const d = parseIsoDateLocal(iso);
  if (d) workerCalCursor = new Date(d.getFullYear(), d.getMonth(), 1);
  cancelWorkerVisitForm();
  renderWorkerCalendar();
  renderWorkerDayPanel();
}

function cancelWorkerVisitForm() {
  editingWorkerVisitId = null;
  const card = document.getElementById('visitFormCard');
  if (card) card.style.display = 'none';
  const box = document.getElementById('wvConflictBox');
  if (box) { box.style.display = 'none'; box.textContent = ''; }
  const repeat = document.getElementById('wvRepeat');
  if (repeat) repeat.value = '';
  onWorkerRepeatChange();
}

function editWorkerVisit(id) {
  const v = allWorkerVisits.find(x => String(x.id) === String(id));
  if (!v) return;
  editingWorkerVisitId = v.id;
  const card = document.getElementById('visitFormCard');
  if (card) card.style.display = '';
  const title = document.getElementById('visitFormTitle');
  if (title) title.textContent = 'Görevi Düzenle';
  document.getElementById('wvDate').value = v.date || toIsoDate(new Date());
  document.getElementById('wvDate').onchange = refreshWorkerConflictHint;
  document.getElementById('wvPayStatus').value = v.paymentStatus || 'Bekliyor';
  document.getElementById('wvClient').value = v.clientName || '';
  document.getElementById('wvService').value = v.serviceType || '';
  document.getElementById('wvAddress').value = v.address || '';
  document.getElementById('wvFee').value = v.jobFee != null ? String(v.jobFee) : '';
  document.getElementById('wvCommission').value = v.commission != null ? String(v.commission) : String(getDefaultWorkerCommission());
  document.getElementById('wvNotes').value = v.notes || '';
  const repeat = document.getElementById('wvRepeat');
  if (repeat) repeat.value = '';
  const repeatWrap = document.getElementById('wvRepeatWrap');
  if (repeatWrap) repeatWrap.style.display = 'none';
  onWorkerRepeatChange();
  const list = document.getElementById('wvAssignList');
  if (list) list.innerHTML = '';
  const assigns = v.assignments || [];
  if (assigns.length) assigns.forEach(a => addVisitAssignmentRow(a.workerId, a.pay));
  else addVisitAssignmentRow();
  onVisitMoneyChange();
  refreshWorkerConflictHint();
}

function workerSelectOptionsHtml(selectedId) {
  const active = allWorkers.filter(w => w.active !== false || String(w.id) === String(selectedId));
  return '<option value="">— Kişi seç —</option>' + active.map(w =>
    `<option value="${escapeHtml(w.id)}" ${String(w.id) === String(selectedId) ? 'selected' : ''}>${escapeHtml(w.name)}</option>`
  ).join('');
}

function addVisitAssignmentRow(workerId = '', pay = '') {
  const list = document.getElementById('wvAssignList');
  if (!list) return;
  const row = document.createElement('div');
  row.className = 'worker-assign-row';
  row.innerHTML = `
    <select class="wv-worker">${workerSelectOptionsHtml(workerId)}</select>
    <input type="number" class="wv-pay" min="0" step="1" placeholder="Pay ₺" value="${pay !== '' && pay != null ? escapeHtml(String(pay)) : ''}">
    <button type="button" class="filter-clear-btn del wv-del">Sil</button>`;
  row.querySelector('.wv-pay').addEventListener('input', onVisitMoneyChange);
  row.querySelector('.wv-worker').addEventListener('change', () => {
    onVisitMoneyChange();
    refreshWorkerConflictHint();
  });
  row.querySelector('.wv-del').addEventListener('click', () => {
    row.remove();
    if (!document.querySelectorAll('#wvAssignList .worker-assign-row').length) addVisitAssignmentRow();
    onVisitMoneyChange();
    refreshWorkerConflictHint();
  });
  list.appendChild(row);
  onVisitMoneyChange();
  refreshWorkerConflictHint();
}

function readVisitAssignmentsFromDom() {
  return [...document.querySelectorAll('#wvAssignList .worker-assign-row')].map(row => ({
    workerId: row.querySelector('.wv-worker')?.value || '',
    pay: parseFloat(row.querySelector('.wv-pay')?.value) || 0,
  })).filter(a => a.workerId);
}

function onVisitMoneyChange() {
  const fee = Math.max(0, parseFloat(document.getElementById('wvFee')?.value) || 0);
  const commission = Math.max(0, parseFloat(document.getElementById('wvCommission')?.value) || 0);
  const pool = Math.max(0, fee - commission);
  const assigns = readVisitAssignmentsFromDom();
  const paid = assigns.reduce((s, a) => s + a.pay, 0);
  const box = document.getElementById('wvPoolBox');
  const hint = document.getElementById('wvAssignHint');
  if (box) {
    box.textContent = `Gündelikçilere kalan: ${formatMoneyShort(pool)} · dağıtılan: ${formatMoneyShort(paid)}`;
    box.classList.toggle('bad', Math.abs(paid - pool) > 0.5 && assigns.length > 0);
  }
  if (hint) {
    if (!assigns.length) {
      hint.textContent = 'En az bir kişi ekleyin.';
      hint.className = 'worker-assign-hint bad';
    } else if (commission > fee) {
      hint.textContent = 'Komisyon iş bedelinden büyük olamaz.';
      hint.className = 'worker-assign-hint bad';
    } else if (Math.abs(paid - pool) > 0.5) {
      hint.textContent = `Paylar toplamı kalan havuza eşit olmalı (fark ${formatMoneyShort(paid - pool)}). “Eşit böl” kullanabilirsin.`;
      hint.className = 'worker-assign-hint bad';
    } else {
      hint.textContent = `${assigns.length} kişi · komisyon ${formatMoneyShort(commission)} · denge tamam.`;
      hint.className = 'worker-assign-hint ok';
    }
  }
}

function splitVisitPayEqually() {
  const fee = Math.max(0, parseFloat(document.getElementById('wvFee')?.value) || 0);
  const commission = Math.max(0, parseFloat(document.getElementById('wvCommission')?.value) || 0);
  const pool = Math.max(0, fee - commission);
  const rows = [...document.querySelectorAll('#wvAssignList .worker-assign-row')];
  const usable = rows.filter(r => r.querySelector('.wv-worker')?.value);
  if (!usable.length) { showToast('❌ Önce kişi seçin'); return; }
  const base = Math.floor(pool / usable.length);
  let rem = pool - base * usable.length;
  usable.forEach((row, i) => {
    const payEl = row.querySelector('.wv-pay');
    if (payEl) payEl.value = String(base + (i === usable.length - 1 ? rem : 0));
  });
  onVisitMoneyChange();
}

async function saveWorkerVisitForm() {
  const date = document.getElementById('wvDate')?.value;
  const clientName = (document.getElementById('wvClient')?.value || '').trim();
  const fee = parseFloat(document.getElementById('wvFee')?.value);
  const commission = parseFloat(document.getElementById('wvCommission')?.value);
  if (!date) { showToast('❌ Tarih zorunlu'); return; }
  if (!clientName) { showToast('❌ Ev / müşteri zorunlu'); return; }
  if (isNaN(fee) || fee < 0) { showToast('❌ İş bedeli geçersiz'); return; }
  if (isNaN(commission) || commission < 0) { showToast('❌ Komisyon geçersiz'); return; }
  if (commission > fee) { showToast('❌ Komisyon iş bedelinden büyük olamaz'); return; }

  let assignments = readVisitAssignmentsFromDom();
  if (!assignments.length) { showToast('❌ En az bir gündelikçi seçin'); return; }
  const ids = assignments.map(a => a.workerId);
  if (new Set(ids).size !== ids.length) { showToast('❌ Aynı kişi birden fazla eklenemez'); return; }

  const pool = fee - commission;
  let paid = assignments.reduce((s, a) => s + a.pay, 0);
  // Paylar boş/eksikse otomatik eşit böl — kaydı sessizce düşürme
  if (Math.abs(paid - pool) > 0.5) {
    splitVisitPayEqually();
    assignments = readVisitAssignmentsFromDom();
    paid = assignments.reduce((s, a) => s + a.pay, 0);
  }
  if (Math.abs(paid - pool) > 0.5) {
    showToast('❌ Kişi payları toplamı, iş bedeli − komisyon olmalı');
    return;
  }

  const existing = editingWorkerVisitId
    ? allWorkerVisits.find(v => String(v.id) === String(editingWorkerVisitId))
    : null;

  const conflicts = findWorkerDayConflicts(ids, date, existing?.id);
  if (conflicts.length) {
    const msg = conflicts.map(c => {
      const homes = c.visits.map(v => v.clientName || 'Ev').join(', ');
      return `${c.name}: ${homes}`;
    }).join('\n');
    if (!confirm(`⚠️ Aynı gün çakışması var:\n${msg}\n\nYine de kaydedilsin mi?`)) return;
  }

  const repeatMode = existing ? '' : (document.getElementById('wvRepeat')?.value || '');
  const repeatUntil = document.getElementById('wvRepeatUntil')?.value || '';
  let dates = [date];
  if (repeatMode) {
    dates = generateRepeatDates(date, repeatMode, repeatUntil);
    if (dates.length > 1) {
      if (!confirm(`Tekrarlayan iş: ${dates.length} gün oluşturulacak (${isoToTr(dates[0])} → ${isoToTr(dates[dates.length - 1])}). Devam?`)) {
        return;
      }
    }
  }

  // Tekrar serisinde sonraki günlerde de çakışma varsa uyar
  if (dates.length > 1) {
    const laterConflicts = [];
    dates.slice(1).forEach(dIso => {
      findWorkerDayConflicts(ids, dIso, null).forEach(c => {
        laterConflicts.push(`${isoToTr(dIso)} · ${c.name}`);
      });
    });
    if (laterConflicts.length) {
      const preview = laterConflicts.slice(0, 8).join('\n') + (laterConflicts.length > 8 ? '\n…' : '');
      if (!confirm(`Seride de çakışmalar var:\n${preview}\n\nYine de tüm günler oluşturulsun mu?`)) return;
    }
  }

  const basePayload = {
    clientName,
    address: (document.getElementById('wvAddress')?.value || '').trim(),
    serviceType: (document.getElementById('wvService')?.value || '').trim(),
    jobFee: fee,
    commission,
    assignments,
    paymentStatus: document.getElementById('wvPayStatus')?.value || 'Bekliyor',
    notes: (document.getElementById('wvNotes')?.value || '').trim(),
  };
  const seriesId = dates.length > 1
    ? (`series-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`)
    : (existing?.seriesId || null);

  let saved = 0;
  for (let i = 0; i < dates.length; i++) {
    const dIso = dates[i];
    const isFirst = i === 0;
    const data = {
      ...basePayload,
      id: isFirst && existing
        ? existing.id
        : ('wv-' + Date.now() + '-' + i + '-' + Math.random().toString(36).slice(2, 6)),
      date: dIso,
      createdAt: isFirst && existing ? existing.createdAt : new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      seriesId,
    };
    const result = await invoke('save-worker-visit', data);
    if (!result?.success) {
      showToast(saved ? `⚠️ ${saved} kayıt oldu, devamı kaydedilemedi` : '❌ Kaydedilemedi');
      await loadWorkerVisits();
      renderWorkersTab();
      return;
    }
    saved += 1;
  }

  selectedWorkerVisitDate = date;
  const d = parseIsoDateLocal(date);
  if (d) workerCalCursor = new Date(d.getFullYear(), d.getMonth(), 1);

  await loadWorkerVisits();
  cancelWorkerVisitForm();
  renderWorkersTab();
  window.ZVNotifications?.scheduleSyncSoon?.(400);
  showToast(existing
    ? '✅ Görev güncellendi'
    : (saved > 1 ? `✅ ${saved} tekrarlayan görev eklendi` : '✅ Görev eklendi'));
}

async function deleteWorkerVisit(id) {
  if (!confirm('Bu görev silinsin mi?')) return;
  const result = await invoke('delete-worker-visit', id);
  if (!result?.success) { showToast('❌ Silinemedi'); return; }
  if (String(editingWorkerVisitId) === String(id)) cancelWorkerVisitForm();
  await loadWorkerVisits();
  renderWorkersTab();
  window.ZVNotifications?.scheduleSyncSoon?.(400);
  showToast('🗑 Görev silindi');
}

async function toggleWorkerVisitPaid(id) {
  const v = allWorkerVisits.find(x => String(x.id) === String(id));
  if (!v) return;
  const next = { ...v, paymentStatus: (v.paymentStatus || 'Bekliyor') === 'Ödendi' ? 'Bekliyor' : 'Ödendi', updatedAt: new Date().toISOString() };
  const result = await invoke('save-worker-visit', next);
  if (!result?.success) { showToast('❌ Güncellenemedi'); return; }
  await loadWorkerVisits();
  renderWorkersTab();
}

function chipClassForWorkerVisit(v) {
  return (v.paymentStatus || 'Bekliyor') === 'Ödendi' ? 'done' : '';
}

function renderWorkerCalendar() {
  const grid = document.getElementById('workerCalGrid');
  const title = document.getElementById('workerCalTitle');
  const countEl = document.getElementById('visitCount');
  if (!grid) return;

  const y = workerCalCursor.getFullYear();
  const m = workerCalCursor.getMonth();
  if (title) {
    title.textContent = workerCalCursor.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
  }
  const monthVisits = getFilteredWorkerVisits();
  if (countEl) {
    const who = selectedWorkerId ? (getWorkerById(selectedWorkerId)?.name || 'Kişi') : 'Genel';
    countEl.textContent = `${who} · ${monthVisits.length} görev`;
  }

  grid.innerHTML = '';
  const first = new Date(y, m, 1);
  let startPad = first.getDay() - 1;
  if (startPad < 0) startPad = 6;
  const start = new Date(y, m, 1 - startPad);
  const todayIso = toIsoDate(new Date());

  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const iso = toIsoDate(d);
    const visits = getWorkerVisitsForDate(iso);
    const cell = document.createElement('div');
    cell.className = 'cal-cell';
    if (d.getMonth() !== m) cell.classList.add('other-month');
    if (iso === todayIso) cell.classList.add('today');
    if (iso === selectedWorkerVisitDate) cell.classList.add('selected');
    if (dateHasWorkerConflict(iso)) cell.classList.add('has-conflict');

    const chipItems = [];
    visits.forEach(v => {
      const baseCls = `cal-chip wk-colored ${chipClassForWorkerVisit(v)}`;
      if (selectedWorkerId) {
        const color = getWorkerColor(selectedWorkerId);
        const conflict = workerIdsOnDate(iso, selectedWorkerId) ? ' conflict' : '';
        chipItems.push(`<div class="${baseCls}${conflict}" style="border-left-color:${escapeHtml(color)}">${escapeHtml(v.clientName || 'Ev')}</div>`);
        return;
      }
      const assigns = v.assignments || [];
      if (!assigns.length) {
        chipItems.push(`<div class="${baseCls}">${escapeHtml(v.clientName || 'Ev')}</div>`);
        return;
      }
      // Genel takvim: atanan her kişi ayrı + kendi rengiyle
      assigns.forEach(a => {
        const name = getWorkerById(a.workerId)?.name || '?';
        const color = getWorkerColor(a.workerId);
        const conflict = workerIdsOnDate(iso, a.workerId) ? ' conflict' : '';
        chipItems.push(`<div class="${baseCls}${conflict}" style="border-left-color:${escapeHtml(color)}">${escapeHtml(name)} · ${escapeHtml(v.clientName || 'Ev')}</div>`);
      });
    });
    const chips = chipItems.slice(0, 4).join('');
    const more = chipItems.length > 4 ? `<div class="cal-more">+${chipItems.length - 4} daha</div>` : '';

    cell.innerHTML = `<div class="cal-daynum">${d.getDate()}</div><div class="cal-chips">${chips}${more}</div>`;
    cell.addEventListener('click', () => selectWorkerCalDay(iso));
    grid.appendChild(cell);
  }
}

function renderWorkerDayPanel() {
  const title = document.getElementById('workerDayTitle');
  const meta = document.getElementById('workerDayMeta');
  const list = document.getElementById('workerVisitList');
  const empty = document.getElementById('workerVisitEmpty');
  const emptyText = document.getElementById('workerVisitEmptyText');
  const addBtn = document.getElementById('workerDayAddBtn');
  if (!list) return;

  if (!selectedWorkerVisitDate) {
    if (title) title.textContent = 'Gün seçin';
    if (meta) meta.textContent = 'Takvimden bir güne tıklayın';
    list.innerHTML = '';
    if (empty) empty.style.display = '';
    if (emptyText) emptyText.textContent = 'Takvimden bir güne tıklayın.';
    if (addBtn) addBtn.disabled = true;
    return;
  }

  if (addBtn) addBtn.disabled = false;
  if (title) title.textContent = formatIsoTrLong(selectedWorkerVisitDate);

  const visits = getWorkerVisitsForDate(selectedWorkerVisitDate);
  if (meta) meta.textContent = `${visits.length} görev`;
  list.innerHTML = '';

  if (!visits.length) {
    if (empty) empty.style.display = '';
    if (emptyText) emptyText.textContent = 'Bu gün için görev yok. + Görev ile ekleyebilirsin.';
    return;
  }
  if (empty) empty.style.display = 'none';

  visits.forEach(v => {
    const pool = getVisitPool(v);
    const card = document.createElement('div');
    card.className = 'worker-visit-item';
    const people = (v.assignments || []).map(a => {
      const w = getWorkerById(a.workerId);
      const color = getWorkerColor(a.workerId);
      const conflict = workerIdsOnDate(selectedWorkerVisitDate, a.workerId)
        ? ' · çakışma'
        : '';
      return `<span class="wv-chip" style="border-left-color:${escapeHtml(color)}">${escapeHtml(w?.name || 'Silinmiş kişi')} · ${formatMoneyShort(a.pay)}${conflict}</span>`;
    }).join('');
    card.innerHTML = `
      <div class="wv-top">
        <div>
          <b>${escapeHtml(v.clientName || '—')}</b>
          <div class="wv-meta">${escapeHtml(v.serviceType || 'Hizmet yok')} · ${escapeHtml(v.address || 'Adres yok')}${v.seriesId ? ' · tekrarlayan' : ''}</div>
        </div>
        <span class="status-pill status-${(v.paymentStatus || 'Bekliyor') === 'Ödendi' ? 'ödendi' : 'bekliyor'}">${escapeHtml(v.paymentStatus || 'Bekliyor')}</span>
      </div>
      <div class="wv-meta">
        İş bedeli <strong>${formatMoneyShort(v.jobFee)}</strong> ·
        Komisyon <strong>${formatMoneyShort(v.commission)}</strong> ·
        Kişi payı <strong>${formatMoneyShort(pool)}</strong>
      </div>
      <div class="wv-people">${people}</div>
      <div class="wv-actions history-actions"></div>`;
    const actions = card.querySelector('.wv-actions');
    const payBtn = document.createElement('button');
    payBtn.type = 'button';
    payBtn.textContent = (v.paymentStatus || 'Bekliyor') === 'Ödendi' ? 'Beklet' : 'Ödendi';
    payBtn.addEventListener('click', () => toggleWorkerVisitPaid(v.id));
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.textContent = 'Düzenle';
    editBtn.addEventListener('click', () => editWorkerVisit(v.id));
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'del';
    delBtn.textContent = 'Sil';
    delBtn.addEventListener('click', () => deleteWorkerVisit(v.id));
    actions.appendChild(payBtn);
    actions.appendChild(editBtn);
    actions.appendChild(delBtn);
    list.appendChild(card);
  });
}

async function exportWorkersCsv() {
  const { label } = getWorkerMonthRange();
  const visits = getFilteredWorkerVisits();
  if (!visits.length) { showToast('❌ Kayıt yok'); return; }
  const rows = [];
  visits.forEach(v => {
    const assigns = v.assignments || [];
    if (!assigns.length) {
      rows.push([isoToTr(v.date), v.clientName, v.address, v.serviceType, '', v.jobFee, v.commission, '', v.paymentStatus || 'Bekliyor', v.notes || '']);
    } else {
      assigns.forEach(a => {
        const w = getWorkerById(a.workerId);
        rows.push([
          isoToTr(v.date), v.clientName, v.address, v.serviceType,
          w?.name || '—', formatMoneyShort(v.jobFee), formatMoneyShort(v.commission),
          formatMoneyShort(a.pay), v.paymentStatus || 'Bekliyor', v.notes || '',
        ]);
      });
    }
  });
  const content = buildBrandCsv({
    title: 'Gündelikçi Görev Raporu',
    meta: [['Dönem', label], ['Görev', visits.length]],
    headers: ['Tarih', 'Ev/Müşteri', 'Adres', 'Hizmet', 'Gündelikçi', 'İş Bedeli', 'Komisyon', 'Kişi Payı', 'Ödeme', 'Not'],
    rows,
  });
  await saveBrandCsv(content, `ZV_Gundelikci_${getExportFileDate()}.csv`);
}

async function exportWorkersPdf() {
  const { label } = getWorkerMonthRange();
  const visits = getFilteredWorkerVisits();
  if (!visits.length) { showToast('❌ Kayıt yok'); return; }
  let fee = 0;
  let commission = 0;
  let pay = 0;
  visits.forEach(v => {
    fee += parseFloat(v.jobFee) || 0;
    commission += parseFloat(v.commission) || 0;
    pay += getVisitWorkerPayTotal(v);
  });
  fillBrandReport({
    docLabel: 'Gündelikçi Raporu',
    ribbon: 'Ekip',
    title: 'Gündelikçi Takibi',
    subtitle: label,
    kpis: [
      { label: 'Görev', value: String(visits.length) },
      { label: 'İş bedeli', value: formatMoneyShort(fee), tone: 'accent' },
      { label: 'Komisyon', value: formatMoneyShort(commission), tone: 'warn' },
      { label: 'Kişi payı', value: formatMoneyShort(pay) },
    ],
    sections: [{
      title: 'Görevler',
      headers: ['Tarih', 'Ev', 'Kişiler', 'İş bedeli', 'Komisyon', 'Ödeme'],
      rows: visits.slice(0, 40).map(v => [
        isoToTr(v.date),
        v.clientName || '—',
        (v.assignments || []).map(a => getWorkerById(a.workerId)?.name || '?').join(', ') || '—',
        formatMoneyShort(v.jobFee),
        formatMoneyShort(v.commission),
        v.paymentStatus || 'Bekliyor',
      ]),
      alignEnd: true,
    }],
  });
  await exportBrandReportPdf('ZV_Gundelikci');
}
