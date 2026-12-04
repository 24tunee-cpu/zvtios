/**
 * Mobil kabuk: Electron chrome gizle, iOS alt nav, sekme UX, PDF CDN.
 */
(function () {
  const PRIMARY_TABS = [
    { id: 'dashboard', label: 'Panel', icon: 'panel' },
    { id: 'create', label: 'Teklif', icon: 'teklif' },
    { id: 'history', label: 'Geçmiş', icon: 'gecmis' },
    { id: 'schedule', label: 'Takvim', icon: 'takvim' },
  ];

  const MORE_TABS = [
    { id: 'profit', label: 'Kâr', icon: 'kar' },
    { id: 'workers', label: 'Ekip', icon: 'ekip' },
    { id: 'customers', label: 'CRM', icon: 'crm' },
    { id: 'settings', label: 'Ayarlar', icon: 'ayar' },
  ];

  const ALL_TAB_IDS = new Set([
    ...PRIMARY_TABS.map((t) => t.id),
    ...MORE_TABS.map((t) => t.id),
  ]);

  /** iOS tab bar tarzı çizgi ikonlar (SF Symbol hissi) */
  const NAV_ICONS = {
    panel: '<path d="M4.5 4.5h6.5v6.5H4.5zM14 4.5h6.5v4H14zM14 11.5h6.5v9H14zM4.5 14h6.5v6.5H4.5z"/>',
    teklif: '<path d="M7 3.5h8.5L20.5 9v12.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1z"/><path d="M15 3.5V9h5.5"/><path d="M9 13h8M9 17h6"/>',
    gecmis: '<path d="M5 7.5h15.5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-13z"/><path d="M9 5.5V4a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v1.5"/><path d="M9.5 13.5h6M9.5 17h4"/>',
    takvim: '<path d="M5 7.5h15.5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-13z"/><path d="M5 11h15.5M9 4.5v4M16.5 4.5v4"/><path d="M9 15h.01M13 15h.01M17 15h.01M9 18.5h.01M13 18.5h.01"/>',
    kar: '<path d="M4.5 18.5l5-6 3.5 3.5 7.5-9"/><path d="M15.5 7h5v5"/>',
    ekip: '<path d="M16.5 19.5v-1.5a3.5 3.5 0 0 0-3.5-3.5h-5A3.5 3.5 0 0 0 4.5 18v1.5"/><circle cx="10.5" cy="8" r="3"/><path d="M20.5 19.5v-1.2a2.8 2.8 0 0 0-2.1-2.7"/><path d="M16.2 5.2a3 3 0 0 1 0 5.6"/>',
    crm: '<path d="M17.5 19.5v-1.5a3.5 3.5 0 0 0-3.5-3.5H8A3.5 3.5 0 0 0 4.5 18v1.5"/><circle cx="11" cy="8" r="3"/><path d="M20 8.5v5M17.5 11H22.5"/>',
    ayar: '<circle cx="12.5" cy="12.5" r="3"/><path d="M12.5 4.5v2.2M12.5 18.3v2.2M4.5 12.5h2.2M18.3 12.5h2.2M6.8 6.8l1.6 1.6M18.2 18.2l-1.6-1.6M6.8 18.2l1.6-1.6M18.2 6.8l-1.6 1.6"/>',
    more: '<circle cx="6.5" cy="12.5" r="1.6"/><circle cx="12.5" cy="12.5" r="1.6"/><circle cx="18.5" cy="12.5" r="1.6"/>',
  };

  function navIconSvg(name) {
    const body = NAV_ICONS[name] || NAV_ICONS.more;
    return `<svg class="mobile-nav-svg" viewBox="0 0 25 25" width="25" height="25" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
  }

  function $(sel, root) {
    return (root || document).querySelector(sel);
  }

  function $$(sel, root) {
    return [...(root || document).querySelectorAll(sel)];
  }

  function hideElectronChrome() {
    document.body.classList.add('is-mobile-app');
    const titlebar = $('#appTitlebar');
    if (titlebar) titlebar.style.display = 'none';
    const fsExit = $('#winExitFs');
    if (fsExit) fsExit.style.display = 'none';

    if (!$('#mobileTopBar')) {
      const bar = document.createElement('div');
      bar.id = 'mobileTopBar';
      bar.className = 'mobile-top-bar';
      bar.setAttribute('role', 'banner');
      bar.innerHTML = `
        <div class="mobile-top-brand">
          <div class="mobile-top-wordmark">
            <span class="mobile-top-name">Zümrüt Vadi</span>
            <span class="mobile-top-line">Temizlik</span>
          </div>
        </div>
      `;
      const shell = $('.app-shell') || document.body;
      const content = $('.content');
      if (content && content.parentNode) content.parentNode.insertBefore(bar, content);
      else shell.insertBefore(bar, shell.firstChild);
    }
  }

  function syncMobileHeaderFromDesktop() {
    /* Üst marka sabit: Zümrüt Vadi Temizlik — logo/Yeni yok */
  }

  function tabButton(name) {
    return document.querySelector(`.tabs .tab-btn[data-tab="${name}"]`);
  }

  function goTab(name) {
    if (!ALL_TAB_IDS.has(name)) return;
    closeMoreSheet();
    try {
      window.zvHaptic?.('LIGHT');
    } catch (_) {
      /* ignore */
    }
    if (typeof window.showTab === 'function') {
      const topBtn = tabButton(name);
      window.showTab(name, topBtn ? { target: topBtn } : undefined);
    }
    highlightNav(name);
    setQuoteDockVisible(name === 'create');
    const content = $('.content');
    if (content) content.scrollTop = 0;
    else window.scrollTo(0, 0);
  }

  function setQuoteDockVisible(show) {
    const dock = $('#mobileQuoteDock');
    if (!dock) return;
    dock.classList.toggle('visible', !!show);
    document.body.classList.toggle('has-quote-dock', !!show);
    if (show) syncQuoteDockTotal();
  }

  function syncQuoteDockTotal() {
    const src = $('#grandTotal');
    const dst = $('#mobileGrandTotal');
    if (src && dst) dst.textContent = src.textContent.trim() || '₺0';
  }

  function highlightNav(name) {
    const isMore = MORE_TABS.some((t) => t.id === name);
    $$('#mobileBottomNav .mobile-nav-btn').forEach((b) => {
      if (b.dataset.tab === 'more') b.classList.toggle('active', isMore);
      else b.classList.toggle('active', b.dataset.tab === name);
    });
    $$('#mobileMoreSheet .mobile-more-item').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === name);
    });
  }

  let moreReturnFocus = null;

  function moreButton() {
    return $('#mobileBottomNav .mobile-nav-btn[data-tab="more"]');
  }

  function closeMoreSheet() {
    const sheet = $('#mobileMoreSheet');
    if (!sheet || !sheet.classList.contains('open')) return;
    sheet.classList.remove('open');
    document.body.classList.remove('more-sheet-open');
    const btn = moreButton();
    if (btn) btn.setAttribute('aria-expanded', 'false');
    const back = moreReturnFocus;
    moreReturnFocus = null;
    if (back && typeof back.focus === 'function') {
      try {
        back.focus();
      } catch (_) {
        /* ignore */
      }
    }
  }

  function openMoreSheet() {
    const sheet = $('#mobileMoreSheet');
    if (!sheet) return;
    moreReturnFocus = document.activeElement;
    sheet.classList.add('open');
    document.body.classList.add('more-sheet-open');
    const btn = moreButton();
    if (btn) btn.setAttribute('aria-expanded', 'true');
    const first = sheet.querySelector('.mobile-more-item');
    if (first) {
      setTimeout(() => {
        try {
          first.focus();
        } catch (_) {
          /* ignore */
        }
      }, 40);
    }
  }

  function buildBottomNav() {
    if ($('#mobileBottomNav')) return;

    const nav = document.createElement('nav');
    nav.id = 'mobileBottomNav';
    nav.className = 'mobile-bottom-nav';
    nav.setAttribute('aria-label', 'Ana menü');
    nav.innerHTML =
      PRIMARY_TABS.map(
        (t) =>
          `<button type="button" class="mobile-nav-btn${t.id === 'dashboard' ? ' active' : ''}" data-tab="${t.id}">
            <span class="mobile-nav-icon" aria-hidden="true">${navIconSvg(t.icon)}</span>
            <span class="mobile-nav-label">${t.label}</span>
          </button>`
      ).join('') +
      `<button type="button" class="mobile-nav-btn" data-tab="more" aria-haspopup="dialog" aria-controls="mobileMoreSheet" aria-expanded="false">
        <span class="mobile-nav-icon" aria-hidden="true">${navIconSvg('more')}</span>
        <span class="mobile-nav-label">Daha</span>
      </button>`;

    document.body.appendChild(nav);

    nav.addEventListener('click', (e) => {
      const btn = e.target.closest('.mobile-nav-btn');
      if (!btn) return;
      if (btn.dataset.tab === 'more') {
        openMoreSheet();
        return;
      }
      goTab(btn.dataset.tab);
    });

    buildMoreSheet();
  }

  function buildMoreSheet() {
    if ($('#mobileMoreSheet')) return;
    const sheet = document.createElement('div');
    sheet.id = 'mobileMoreSheet';
    sheet.className = 'mobile-more-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'true');
    sheet.setAttribute('aria-label', 'Diğer menüler');
    sheet.innerHTML = `
      <div class="mobile-more-panel">
        <div class="mobile-more-handle" aria-hidden="true"></div>
        <div class="mobile-more-title">Diğer</div>
        <div class="mobile-more-grid">
          ${MORE_TABS.map(
            (t) =>
              `<button type="button" class="mobile-more-item" data-tab="${t.id}">
                <span class="mobile-nav-icon" aria-hidden="true">${navIconSvg(t.icon)}</span>
                <span>${t.label}</span>
              </button>`
          ).join('')}
        </div>
      </div>
    `;
    document.body.appendChild(sheet);

    sheet.addEventListener('click', (e) => {
      if (e.target === sheet) {
        closeMoreSheet();
        return;
      }
      const item = e.target.closest('.mobile-more-item');
      if (!item) return;
      goTab(item.dataset.tab);
    });
  }

  function wireGlobalKeys() {
    if (document.documentElement.dataset.mobileKeys === '1') return;
    document.documentElement.dataset.mobileKeys = '1';
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeMoreSheet();
        return;
      }
      const sheet = $('#mobileMoreSheet');
      if (!sheet?.classList.contains('open')) return;
      if (e.key !== 'Tab') return;
      const focusables = $$('.mobile-more-item', sheet);
      if (!focusables.length) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    });
  }

  function syncBottomNavWithShowTab() {
    const original = window.showTab;
    if (typeof original !== 'function' || original.__mobilePatched) return;
    window.showTab = function (name, evt) {
      let safeEvt = evt;
      if (evt?.target && typeof evt.target.classList?.contains !== 'function') {
        const topBtn = tabButton(name);
        safeEvt = topBtn ? { target: topBtn } : undefined;
      }
      const result = original.call(this, name, safeEvt);
      highlightNav(name);
      setQuoteDockVisible(name === 'create');
      return result;
    };
    window.showTab.__mobilePatched = true;
  }

  function enhanceCreateMobile() {
    if (!$('#mobileQuoteDock')) {
      const dock = document.createElement('div');
      dock.id = 'mobileQuoteDock';
      dock.className = 'mobile-quote-dock';
      dock.innerHTML = `
        <div class="mqd-info">
          <span class="mqd-label">Genel Toplam</span>
          <strong class="mqd-amount" id="mobileGrandTotal">₺0</strong>
        </div>
        <div class="mqd-actions">
          <button type="button" class="mqd-pdf" id="mobilePdfBtn">⚡ PDF &amp; Paylaş</button>
          <button type="button" class="mqd-reshare" id="mobileReshareBtn" hidden>↗ Tekrar Paylaş</button>
        </div>
      `;
      document.body.appendChild(dock);

      $('#mobilePdfBtn')?.addEventListener('click', async () => {
        if (typeof window.generatePDF !== 'function') return;
        await window.generatePDF();
        const reshare = $('#mobileReshareBtn');
        if (reshare && window.__zvLastPdf?.base64) {
          reshare.hidden = false;
        }
      });
      $('#mobileReshareBtn')?.addEventListener('click', () => {
        if (typeof window.shareLastPdf === 'function') window.shareLastPdf();
      });
    } else {
      const pdfBtn = $('#mobilePdfBtn');
      if (pdfBtn && !pdfBtn.dataset.idleLabel) {
        pdfBtn.textContent = '⚡ PDF & Paylaş';
        pdfBtn.dataset.idleLabel = '⚡ PDF & Paylaş';
      }
    }

    const panel = $('#tab-create');
    if (panel && panel.dataset.labelsShort !== '1') {
      panel.dataset.labelsShort = '1';
      $$('.line-items-toolbar .mini-btn', panel).forEach((btn) => {
        const t = (btn.textContent || '').trim();
        if (t.includes('Hizmet Kalem')) {
          btn.textContent = '🔄 Katalog';
          btn.title = 'Hizmet Kalemlerini Yükle';
        } else if (t.includes('Kalem Ekle')) {
          btn.textContent = '➕ Kalem';
        }
      });
      const saveCust = panel.querySelector('button.mini-btn[onclick*="saveCurrentCustomer"]');
      if (saveCust) saveCust.textContent = '💾 Rehbere Kaydet';
    }

    wireQuoteDockSync();
    setQuoteDockVisible(!!$('#tab-create.tab-panel.active'));
  }

  function wireQuoteDockSync() {
    const src = $('#grandTotal');
    if (!src || src.dataset.mobileSync === '1') return;
    src.dataset.mobileSync = '1';
    syncQuoteDockTotal();
    new MutationObserver(syncQuoteDockTotal).observe(src, {
      childList: true,
      characterData: true,
      subtree: true,
    });
  }

  function openDeepLinkTab() {
    try {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab && ALL_TAB_IDS.has(tab)) goTab(tab);
    } catch (_) {
      /* ignore */
    }
  }

  function enhanceDashboardMobile() {
    const panel = $('#tab-dashboard');
    if (!panel) return;

    const filters = panel.querySelector('.dash-filters');
    const toolbar = panel.querySelector('.dash-toolbar');
    if (filters && toolbar && !$('#mobileFilterToggle', toolbar)) {
      filters.classList.add('mobile-filters-collapsed');
      const toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.id = 'mobileFilterToggle';
      toggle.className = 'mobile-filter-toggle';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.innerHTML = '▾ Diğer filtreler';
      toggle.addEventListener('click', () => {
        const collapsed = filters.classList.toggle('mobile-filters-collapsed');
        const expanded = !collapsed;
        toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
        toggle.innerHTML = expanded ? '▴ Filtreleri gizle' : '▾ Diğer filtreler';
      });
      toolbar.insertBefore(toggle, filters.nextSibling);

      const period = $('#dashPeriod');
      period?.addEventListener('change', () => {
        if (period.value === 'custom' && filters.classList.contains('mobile-filters-collapsed')) {
          toggle.click();
        }
      });
    }

    if (panel.dataset.labelsShort !== '1') {
      panel.dataset.labelsShort = '1';
      $$('.dash-actions .mini-btn', panel).forEach((btn) => {
        const t = (btn.textContent || '').trim();
        if (t.includes('Görünümü')) {
          btn.textContent = '⚙️ Görünüm';
          btn.title = 'Görünümü Düzenle';
        }
      });

      [
        ['cmpQuotes', 'Teklif'],
        ['cmpRevenue', 'Ciro'],
        ['cmpApproval', 'Onay'],
      ].forEach(([id, label]) => {
        const b = document.getElementById(id);
        const span = b?.previousElementSibling;
        if (span && span.tagName === 'SPAN') {
          if (!span.dataset.fullLabel) span.dataset.fullLabel = span.textContent.trim();
          span.title = span.dataset.fullLabel;
          span.textContent = label;
        }
      });
    }

    const grid = $('#statsGrid');
    if (grid && grid.dataset.lossWatch !== '1') {
      grid.dataset.lossWatch = '1';
      const mark = () => {
        $$('.stat-card', grid).forEach((card) => {
          const label = $('.stat-label', card)?.textContent || '';
          const val = $('.stat-value', card)?.textContent || '';
          if (/net\s*kâr/i.test(label) && /[-−]/.test(val)) card.classList.add('loss');
          else if (/net\s*kâr/i.test(label)) card.classList.remove('loss');
        });
      };
      mark();
      new MutationObserver(mark).observe(grid, { childList: true, subtree: true });
    }
  }

  function patchPdfLibsPath() {
    /* renderer ensurePdfLibs zaten local vendor + CDN fallback kullanıyor */
  }

  function attachFilterToggle(filtersEl, id) {
    if (!filtersEl || filtersEl.dataset.filterToggle === '1') return;
    filtersEl.dataset.filterToggle = '1';
    filtersEl.classList.add('mobile-filters-collapsed');

    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.id = id;
    toggle.className = 'mobile-filter-toggle';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '▾ Diğer filtreler';
    toggle.addEventListener('click', () => {
      const collapsed = filtersEl.classList.toggle('mobile-filters-collapsed');
      const expanded = !collapsed;
      toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
      toggle.innerHTML = expanded ? '▴ Filtreleri gizle' : '▾ Diğer filtreler';
    });
    filtersEl.parentNode?.insertBefore(toggle, filtersEl.nextSibling);
  }

  function shortenActionButtons(root, map) {
    if (!root) return;
    $$('button', root).forEach((btn) => {
      const t = (btn.textContent || '').trim();
      Object.entries(map).forEach(([needle, label]) => {
        if (t.includes(needle)) {
          if (!btn.dataset.fullLabel) btn.dataset.fullLabel = t;
          btn.textContent = label;
          btn.title = btn.dataset.fullLabel;
        }
      });
    });
  }

  /** Kart görünümü uygula; localStorage / prefs kalıcı yazılmasın */
  function forceMobileCardViews() {
    const skipPersist = (fn) => {
      if (typeof fn !== 'function') return;
      const p1 = window.persistUiPrefsToLocal;
      const p2 = window.persistUiPrefs;
      const noop = () => {};
      try {
        if (typeof p1 === 'function') window.persistUiPrefsToLocal = noop;
        if (typeof p2 === 'function') window.persistUiPrefs = noop;
        fn('card');
      } catch (_) {
        /* ignore */
      } finally {
        if (typeof p1 === 'function') window.persistUiPrefsToLocal = p1;
        if (typeof p2 === 'function') window.persistUiPrefs = p2;
      }
    };
    skipPersist(window.setHistoryView);
    skipPersist(window.setCustomerView);
  }

  function enhanceHistoryMobile() {
    const panel = $('#tab-history');
    if (!panel || panel.dataset.mobileUi === '1') return;
    panel.dataset.mobileUi = '1';
    attachFilterToggle(panel.querySelector('.history-filters'), 'mobileHistoryFilterToggle');
    shortenActionButtons(panel.querySelector('.history-header-actions'), {
      'Müşteri Grupla': 'Grupla',
    });
  }

  function enhanceScheduleMobile() {
    const panel = $('#tab-schedule');
    if (!panel || panel.dataset.mobileUi === '1') return;
    panel.dataset.mobileUi = '1';
  }

  function enhanceProfitMobile() {
    const panel = $('#tab-profit');
    if (!panel || panel.dataset.mobileUi === '1') return;
    panel.dataset.mobileUi = '1';
    attachFilterToggle(panel.querySelector('.history-filters'), 'mobileProfitFilterToggle');
  }

  function enhanceWorkersMobile() {
    const panel = $('#tab-workers');
    if (!panel || panel.dataset.mobileUi === '1') return;
    panel.dataset.mobileUi = '1';
  }

  function enhanceCustomersMobile() {
    const panel = $('#tab-customers');
    if (!panel || panel.dataset.mobileUi === '1') return;
    panel.dataset.mobileUi = '1';
    attachFilterToggle(panel.querySelector('.cust-filters, .history-filters'), 'mobileCustFilterToggle');
    shortenActionButtons(panel.querySelector('.history-header-actions'), {
      'Tekliflerden Aktar': 'Aktar',
      'Yinelenenleri Birleştir': 'Birleştir',
      'Yinelenenler': 'Birleştir',
      'İçe Aktar': 'İçe Aktar',
      'Yeni Müşteri': '+ Müşteri',
    });
  }

  function enhanceSettingsMobile() {
    const panel = $('#tab-settings');
    if (!panel || panel.dataset.mobileUi === '1') return;
    panel.dataset.mobileUi = '1';
    const nav = panel.querySelector('.settings-nav');
    nav?.addEventListener('click', (e) => {
      const btn = e.target.closest('.settings-nav-btn');
      if (!btn) return;
      setTimeout(() => {
        btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }, 30);
    });
  }

  function enhanceDomChrome() {
    enhanceDashboardMobile();
    enhanceCreateMobile();
    enhanceHistoryMobile();
    enhanceScheduleMobile();
    enhanceProfitMobile();
    enhanceWorkersMobile();
    enhanceCustomersMobile();
    enhanceSettingsMobile();
  }

  function enhanceAfterRenderer() {
    syncBottomNavWithShowTab();
    patchPdfLibsPath();
    forceMobileCardViews();
    enhanceDomChrome();
    syncMobileHeaderFromDesktop();
    openDeepLinkTab();
  }

  const DEFAULT_PIN = '1986';
  const PIN_PLAIN_KEY = 'zv_app_pin';
  const PIN_HASH_KEY = 'zv_app_pin_hash';
  const UNLOCK_KEY = 'zv_session_unlocked';
  let appBooted = false;
  let lockBusy = false;
  let backgroundAt = 0;

  async function sha256Hex(text) {
    const raw = String(text);
    try {
      if (!crypto?.subtle?.digest) throw new Error('no-subtle');
      const data = new TextEncoder().encode(raw);
      const digest = await crypto.subtle.digest('SHA-256', data);
      return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch (_) {
      // Capacitor dışı / WebCrypto yoksa unlock kırılmasın
      return `fallback:${raw}`;
    }
  }

  async function ensurePinHashMigrated() {
    try {
      const existingHash = localStorage.getItem(PIN_HASH_KEY);
      const plain = localStorage.getItem(PIN_PLAIN_KEY);
      if (!existingHash) {
        const seed = plain && plain.trim() ? plain.trim() : DEFAULT_PIN;
        localStorage.setItem(PIN_HASH_KEY, await sha256Hex(seed));
      }
      if (plain != null) localStorage.removeItem(PIN_PLAIN_KEY);
    } catch (_) {
      /* ignore */
    }
  }

  async function verifyAppPin(pin) {
    await ensurePinHashMigrated();
    const expected = localStorage.getItem(PIN_HASH_KEY);
    if (!expected) return String(pin) === DEFAULT_PIN;
    return (await sha256Hex(pin)) === expected;
  }

  async function saveAppPinHashed(pin) {
    localStorage.setItem(PIN_HASH_KEY, await sha256Hex(pin));
    localStorage.removeItem(PIN_PLAIN_KEY);
  }

  function isSessionUnlocked() {
    try {
      return sessionStorage.getItem(UNLOCK_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function markSessionUnlocked() {
    try {
      sessionStorage.setItem(UNLOCK_KEY, '1');
    } catch (_) {
      /* ignore */
    }
  }

  function clearSessionUnlock() {
    try {
      sessionStorage.removeItem(UNLOCK_KEY);
    } catch (_) {
      /* ignore */
    }
  }

  async function changeAppPin() {
    const current = String(document.getElementById('pinCurrent')?.value || '').trim();
    const next = String(document.getElementById('pinNew')?.value || '').trim();
    const confirmPin = String(document.getElementById('pinNewConfirm')?.value || '').trim();
    const toast = typeof window.showToast === 'function' ? window.showToast : (m) => alert(m);

    if (!current || !next || !confirmPin) {
      toast('Tüm şifre alanlarını doldurun');
      return false;
    }
    if (!(await verifyAppPin(current))) {
      toast('❌ Mevcut şifre hatalı');
      return false;
    }
    if (!/^\d{4,12}$/.test(next)) {
      toast('Yeni şifre 4–12 haneli rakam olmalı');
      return false;
    }
    if (next !== confirmPin) {
      toast('Yeni şifreler eşleşmiyor');
      return false;
    }
    if (next === current) {
      toast('Yeni şifre mevcut şifreyle aynı');
      return false;
    }

    await saveAppPinHashed(next);
    ['pinCurrent', 'pinNew', 'pinNewConfirm'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });
    toast('✅ Şifre güncellendi');
    return true;
  }

  window.verifyAppPin = verifyAppPin;
  window.changeAppPin = changeAppPin;

  function shouldPauseRelock() {
    const share = window.__zvShareLockPause || 0;
    if (share && Date.now() - share < 120000) return true;
    const bio = window.__zvBioLockPause || 0;
    if (bio && Date.now() - bio < 45000) return true;
    return false;
  }

  function pauseRelockForBio() {
    window.__zvBioLockPause = Date.now();
  }

  function mountLockScreen(onUnlock) {
    if (isSessionUnlocked()) {
      document.body.classList.remove('app-locked');
      onUnlock();
      return;
    }
    if (lockBusy && $('#appLockGate')) return;
    lockBusy = true;

    document.body.classList.add('app-locked');
    $('#appLockGate')?.remove();

    const gate = document.createElement('div');
    gate.id = 'appLockGate';
    gate.className = 'app-lock-gate';
    gate.setAttribute('role', 'dialog');
    gate.setAttribute('aria-modal', 'true');
    gate.setAttribute('aria-label', 'Uygulama kilidi');
    gate.innerHTML = `
      <div class="app-lock-card">
        <div class="app-lock-brand">
          <p class="app-lock-brand-name">Zümrüt Vadi</p>
          <p class="app-lock-brand-line">Temizlik</p>
        </div>
        <p class="app-lock-sub">Devam etmek için doğrulayın</p>
        <button type="button" class="app-lock-btn app-lock-bio" id="appLockBio" hidden>Face ID / Touch ID</button>
        <label class="app-lock-label" for="appLockPin">Şifre</label>
        <input
          id="appLockPin"
          class="app-lock-input"
          type="password"
          inputmode="numeric"
          pattern="[0-9]*"
          autocomplete="current-password"
          maxlength="12"
          placeholder="••••"
          enterkeyhint="done"
        />
        <p class="app-lock-error" id="appLockError" hidden>Şifre hatalı</p>
        <button type="button" class="app-lock-btn" id="appLockSubmit">Giriş</button>
      </div>
    `;
    document.body.appendChild(gate);

    const input = $('#appLockPin', gate);
    const err = $('#appLockError', gate);
    const btn = $('#appLockSubmit', gate);
    const bioBtn = $('#appLockBio', gate);

    const finishUnlock = () => {
      pauseRelockForBio();
      backgroundAt = 0;
      markSessionUnlocked();
      document.body.classList.remove('app-locked');
      gate.remove();
      lockBusy = false;
      try {
        window.zvHaptic?.('success');
      } catch (_) {
        /* ignore */
      }
      onUnlock();
      try {
        window.ZVEnhance?.flushPendingDeepLinks?.();
      } catch (_) {
        /* ignore */
      }
    };

    const fail = () => {
      if (err) err.hidden = false;
      gate.classList.remove('shake');
      void gate.offsetWidth;
      gate.classList.add('shake');
      try {
        window.zvHaptic?.('error');
      } catch (_) {
        /* ignore */
      }
      if (input) {
        input.value = '';
        input.focus();
      }
    };

    const tryUnlock = async () => {
      const pin = String(input?.value || '').trim();
      btn.disabled = true;
      try {
        if (await verifyAppPin(pin)) {
          finishUnlock();
          return;
        }
        fail();
      } finally {
        btn.disabled = false;
      }
    };

    const tryBiometric = async () => {
      const verify = window.ZVBiometric?.verify || window.ZVEnhance?.verifyBiometric;
      if (!verify) return false;
      pauseRelockForBio();
      bioBtn.disabled = true;
      try {
        const ok = await verify('Zümrüt Vadi kilidini aç');
        if (ok) {
          finishUnlock();
          return true;
        }
        if (err) {
          err.hidden = false;
          err.textContent = 'Biyometrik başarısız — şifre girin';
        }
        return false;
      } finally {
        bioBtn.disabled = false;
        pauseRelockForBio();
      }
    };

    btn?.addEventListener('click', () => {
      tryUnlock();
    });
    bioBtn?.addEventListener('click', () => {
      tryBiometric();
    });
    input?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        tryUnlock();
      }
    });
    input?.addEventListener('input', () => {
      if (err) {
        err.hidden = true;
        err.textContent = 'Şifre hatalı';
      }
    });

    setTimeout(async () => {
      const enabled = !!(window.ZVBiometric?.isEnabled?.() || window.ZVEnhance?.isBiometricEnabled?.());
      if (!enabled) {
        try {
          input?.focus();
        } catch (_) {
          /* ignore */
        }
        return;
      }
      try {
        const avail = await (window.ZVBiometric?.available?.() || Promise.resolve({ available: false }));
        if (avail?.available && bioBtn) {
          bioBtn.hidden = false;
          bioBtn.textContent =
            avail.biometryType === 2 || avail.biometryType === 'faceId'
              ? 'Face ID ile aç'
              : 'Touch ID ile aç';
          await tryBiometric();
        } else {
          input?.focus();
        }
      } catch (_) {
        try {
          input?.focus();
        } catch (__) {
          /* ignore */
        }
      }
    }, 120);
  }

  function relockApp() {
    if (!appBooted || shouldPauseRelock()) return;
    if ($('#appLockGate') || document.body.classList.contains('app-locked')) return;
    clearSessionUnlock();
    mountLockScreen(() => {
      /* zaten boot edilmiş — sadece kilidi aç */
    });
  }

  function wireAppRelock() {
    if (document.documentElement.dataset.relockWired === '1') return;
    document.documentElement.dataset.relockWired = '1';

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        backgroundAt = Date.now();
        return;
      }
      if (backgroundAt && Date.now() - backgroundAt > 20000) relockApp();
      backgroundAt = 0;
    });

    try {
      const App = window.Capacitor?.Plugins?.App;
      App?.addListener?.('appStateChange', ({ isActive }) => {
        if (!isActive) {
          backgroundAt = Date.now();
          return;
        }
        // Face ID / paylaşım kısa inactive bırakır — 12sn altını yok say
        if (backgroundAt && Date.now() - backgroundAt > 12000) relockApp();
        backgroundAt = 0;
      });
    } catch (_) {
      /* ignore */
    }
  }

  function applyMobilePeriodDefaults() {
    const setPeriod = (id, value, refresh) => {
      const el = document.getElementById(id);
      if (!el || el.dataset.mobileDefaulted === '1') return;
      el.dataset.mobileDefaulted = '1';
      if (el.value === 'month' || el.value === 'today' || el.value === 'week') {
        el.value = value;
        if (typeof refresh === 'function') refresh();
        else el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    setPeriod('dashPeriod', 'year', typeof window.renderDashboard === 'function' ? () => window.renderDashboard() : null);
    setPeriod('historyPeriod', 'year', typeof window.renderHistory === 'function' ? () => window.renderHistory() : null);
    setPeriod('profitPeriod', 'year', typeof window.renderProfitTab === 'function' ? () => window.renderProfitTab() : null);
  }

  function bootApp() {
    if (appBooted) return;
    appBooted = true;
    hideElectronChrome();
    buildBottomNav();
    wireGlobalKeys();
    wireAppRelock();
    enhanceDomChrome();

    const waitRenderer = () => {
      if (typeof window.showTab === 'function') {
        enhanceAfterRenderer();
        applyMobilePeriodDefaults();
        return;
      }
      setTimeout(waitRenderer, 40);
    };
    waitRenderer();

    setTimeout(syncMobileHeaderFromDesktop, 400);
    setTimeout(syncMobileHeaderFromDesktop, 1200);
    setTimeout(applyMobilePeriodDefaults, 600);
  }

  function init() {
    ensurePinHashMigrated().finally(() => {
      try {
        mountLockScreen(bootApp);
      } catch (err) {
        console.error('[boot] lock screen failed', err);
        bootApp();
      }
    });
  }

  window.addEventListener('error', (e) => {
    console.error('[window.error]', e?.error || e?.message || e);
  });
  window.addEventListener('unhandledrejection', (e) => {
    console.error('[unhandledrejection]', e?.reason || e);
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
