/**
 * Zümrüt Vadi — sunucusuz geliştirmeler
 * Kapora, CRM, tahsilat, iş foto, yedek, haptic, biyometrik, offline, kısayollar
 */
(function () {
  const LAST_SYNC_KEY = 'zv_last_sync_at';
  const WEEKLY_BACKUP_KEY = 'zv_weekly_backup_at';
  const BIOMETRIC_KEY = 'zv_biometric_enabled';

  let pendingDeepLink = '';

  function toast(msg) {
    if (typeof window.showToast === 'function') window.showToast(msg);
  }

  async function haptic(style) {
    try {
      const H = window.Capacitor?.Plugins?.Haptics;
      if (!H) return;
      if (style === 'success') await H.notification({ type: 'SUCCESS' });
      else if (style === 'warning') await H.notification({ type: 'WARNING' });
      else if (style === 'error') await H.notification({ type: 'ERROR' });
      else {
        const map = {
          Light: 'LIGHT',
          Medium: 'MEDIUM',
          Heavy: 'HEAVY',
          LIGHT: 'LIGHT',
          MEDIUM: 'MEDIUM',
          HEAVY: 'HEAVY',
        };
        await H.impact({ style: map[style] || 'MEDIUM' });
      }
    } catch (_) {
      /* ignore */
    }
  }
  window.zvHaptic = haptic;

  function markSynced() {
    const iso = new Date().toISOString();
    try {
      localStorage.setItem(LAST_SYNC_KEY, iso);
    } catch (_) {
      /* ignore */
    }
    updateOfflineBanner();
    return iso;
  }

  function getLastSync() {
    try {
      return localStorage.getItem(LAST_SYNC_KEY) || '';
    } catch (_) {
      return '';
    }
  }

  function updateOfflineBanner() {
    let bar = document.getElementById('zvOfflineBanner');
    if (!bar) {
      bar = document.createElement('div');
      bar.id = 'zvOfflineBanner';
      bar.className = 'zv-status-banner';
      bar.setAttribute('role', 'status');
      const top = document.getElementById('mobileTopBar');
      if (top && top.parentNode) top.insertAdjacentElement('afterend', bar);
      else document.body.appendChild(bar);
    }
    const online = navigator.onLine !== false;
    const last = getLastSync();
    let lastLabel = '—';
    if (last) {
      try {
        lastLabel = new Date(last).toLocaleString('tr-TR', {
          day: 'numeric',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        });
      } catch (_) {
        lastLabel = last;
      }
    }
    if (online) {
      bar.className = 'zv-status-banner is-online is-hidden';
      bar.hidden = true;
      bar.innerHTML = '';
      return;
    }
    bar.hidden = false;
    bar.className = 'zv-status-banner is-offline';
    bar.innerHTML = `<span>İnternet yok — uygulama çalışmaya devam eder</span><span>Son kayıt: ${lastLabel}</span>`;
  }

  function wireConnectivity() {
    window.addEventListener('online', () => {
      updateOfflineBanner();
      haptic('success');
    });
    window.addEventListener('offline', () => {
      updateOfflineBanner();
      haptic('warning');
    });
    updateOfflineBanner();
  }

  /* —— Biyometrik —— */
  function isBiometricEnabled() {
    try {
      return localStorage.getItem(BIOMETRIC_KEY) === '1';
    } catch (_) {
      return false;
    }
  }

  function setBiometricEnabled(on) {
    localStorage.setItem(BIOMETRIC_KEY, on ? '1' : '0');
  }

  async function biometricAvailable() {
    const B = window.Capacitor?.Plugins?.NativeBiometric;
    if (!B) return { available: false };
    try {
      const r = await B.isAvailable();
      return { available: !!(r?.isAvailable), biometryType: r?.biometryType };
    } catch (_) {
      return { available: false };
    }
  }

  async function verifyBiometric(reason) {
    const B = window.Capacitor?.Plugins?.NativeBiometric;
    if (!B) return false;
    try {
      await B.verifyIdentity({
        reason: reason || 'Zümrüt Vadi kilidini aç',
        title: 'Zümrüt Vadi',
        subtitle: 'Face ID / Touch ID',
        description: 'Devam etmek için doğrulayın',
        negativeButtonText: 'İptal',
        maxAttempts: 3,
        useFallback: true,
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  window.ZVBiometric = {
    isEnabled: isBiometricEnabled,
    setEnabled: setBiometricEnabled,
    available: biometricAvailable,
    verify: verifyBiometric,
  };

  /* —— Haftalık yedek —— */
  async function maybeWeeklyBackup() {
    try {
      const last = localStorage.getItem(WEEKLY_BACKUP_KEY);
      const now = Date.now();
      if (last && now - Number(last) < 6.5 * 24 * 3600 * 1000) return;
      localStorage.setItem(WEEKLY_BACKUP_KEY, String(now));
      toast('Haftalık yedek zamanı — Ayarlar → Veri & Yedek');
      haptic('warning');
      const LN = window.Capacitor?.Plugins?.LocalNotifications;
      if (LN && window.Capacitor?.isNativePlatform?.()) {
        try {
          const at = new Date(Date.now() + 8000);
          await LN.schedule({
            notifications: [
              {
                id: 880011,
                title: 'Haftalık yedek',
                body: 'Verilerinizi Ayarlar → Veri & Yedek’ten dışa aktarın.',
                schedule: { at, allowWhileIdle: true },
                extra: { tab: 'settings' },
              },
            ],
          });
        } catch (_) {
          /* ignore */
        }
      }
    } catch (_) {
      /* ignore */
    }
  }

  /* —— Tahsilat özeti —— */
  function parseMoney(text) {
    if (typeof text === 'number') return text;
    const n = String(text || '')
      .replace(/[^\d,.-]/g, '')
      .replace(/\./g, '')
      .replace(',', '.');
    const v = parseFloat(n);
    return Number.isFinite(v) ? v : 0;
  }

  function computeCollections(quotes) {
    const list = Array.isArray(quotes) ? quotes : [];
    let approved = 0;
    let depositDue = 0;
    let depositPaid = 0;
    let balanceDue = 0;
    let balancePaid = 0;
    list.forEach((q) => {
      if (q.archived) return;
      if (String(q.status) !== 'Onaylandı') return;
      const total = parseMoney(q.total);
      approved += total;
      const pct = Math.min(100, Math.max(0, parseFloat(q.depositPct) || 0));
      const dep = (total * pct) / 100;
      const rem = total - dep;
      if (q.depositPaid) depositPaid += dep;
      else depositDue += dep;
      if (q.balancePaid) balancePaid += rem;
      else balanceDue += rem;
    });
    return { approved, depositDue, depositPaid, balanceDue, balancePaid };
  }

  function renderCollectionsCard() {
    const host = document.getElementById('dashCollectionsModule');
    if (!host) return;
    const c = computeCollections(window.__zvGetNotifContext?.().quotes || []);
    const fmt =
      typeof window.formatMoneyShort === 'function'
        ? window.formatMoneyShort
        : (n) => `₺${Math.round(n).toLocaleString('tr-TR')}`;
    host.innerHTML = `
      <h3>Tahsilat Özeti</h3>
      <div class="zv-collect-grid">
        <div><span>Onaylı ciro</span><b>${fmt(c.approved)}</b></div>
        <div><span>Kapora alındı</span><b class="ok">${fmt(c.depositPaid)}</b></div>
        <div><span>Kapora bekleyen</span><b class="warn">${fmt(c.depositDue)}</b></div>
        <div><span>Bakiye alındı</span><b class="ok">${fmt(c.balancePaid)}</b></div>
        <div><span>Bakiye bekleyen</span><b class="warn">${fmt(c.balanceDue)}</b></div>
      </div>
    `;
  }

  function localTodayIso() {
    const n = new Date();
    return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
  }

  /* —— Bugün özeti (widget tarzı) —— */
  function renderTodayStrip() {
    let el = document.getElementById('zvTodayStrip');
    if (!el) {
      const dash = document.getElementById('tab-dashboard');
      if (!dash) return;
      el = document.createElement('div');
      el.id = 'zvTodayStrip';
      el.className = 'zv-today-strip card';
      const toolbar = dash.querySelector('.dash-toolbar');
      if (toolbar) toolbar.insertAdjacentElement('afterend', el);
      else dash.prepend(el);
    }
    const ctx = typeof window.__zvGetNotifContext === 'function' ? window.__zvGetNotifContext() : {};
    const todayIso = localTodayIso();
    const jobs = (ctx.jobs || []).filter(
      (j) => String(j.date || '').startsWith(todayIso) && j.status !== 'Tamamlandı' && j.status !== 'İptal'
    );
    const pendingQuotes = (ctx.quotes || []).filter(
      (q) => !q.archived && ['Gönderildi', 'Taslak', 'PDF Hazır'].includes(String(q.status || ''))
    ).length;
    const visits = (ctx.visits || []).filter((v) => String(v.date || '').startsWith(todayIso)).length;
    el.innerHTML = `
      <div class="zv-today-head">
        <div>
          <div class="zv-today-kicker">Bugün</div>
          <div class="zv-today-title">${new Date().toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
        </div>
        <button type="button" class="mini-btn accent-mini" id="zvQuickNewQuote">Yeni teklif</button>
      </div>
      <div class="zv-today-metrics">
        <div><b>${jobs.length}</b><span>İş</span></div>
        <div><b>${visits}</b><span>Ekip</span></div>
        <div><b>${pendingQuotes}</b><span>Bekleyen teklif</span></div>
      </div>
    `;
    el.querySelector('#zvQuickNewQuote')?.addEventListener('click', () => {
      haptic('LIGHT');
      if (typeof window.newQuote === 'function') window.newQuote();
      if (typeof window.showTab === 'function') window.showTab('create');
    });
  }

  function isAppLocked() {
    return document.body.classList.contains('app-locked');
  }

  /* —— URL / Spotlight kısayolları —— */
  function handleDeepLink(url, opts = {}) {
    try {
      const raw = String(url || '').trim();
      if (!raw) return;
      if (!opts.force && isAppLocked()) {
        pendingDeepLink = raw;
        return;
      }
      const u = raw.toLowerCase();
      let path = u;
      try {
        if (u.includes('://')) {
          const parsed = new URL(raw);
          path = `${parsed.host}${parsed.pathname}${parsed.search}`.toLowerCase();
        }
      } catch (_) {
        path = u;
      }

      const go = (tab, extra) => {
        if (typeof window.showTab === 'function') window.showTab(tab);
        if (extra) extra();
        haptic('LIGHT');
      };

      if (path.includes('history') || path.includes('gecmis') || path.includes('geçmiş')) {
        go('history');
        return;
      }
      if (path.includes('create') || path.includes('yeni-teklif') || /(?:^|[\/?#])teklif(?:$|[\/?#])/.test(path)) {
        go('create', () => {
          if (typeof window.newQuote === 'function') window.newQuote();
        });
        return;
      }
      if (path.includes('schedule') || path.includes('takvim')) {
        go('schedule');
        return;
      }
      if (path.includes('customers') || path.includes('crm') || path.includes('musteri') || path.includes('müşteri')) {
        go('customers');
        return;
      }
      if (path.includes('settings') || path.includes('ayar')) {
        go('settings');
        return;
      }
      if (path.includes('panel') || path.includes('dashboard') || path.includes('bugun') || path.includes('bugün')) {
        go('dashboard');
      }
    } catch (_) {
      /* ignore */
    }
  }

  function flushPendingDeepLinks() {
    if (!pendingDeepLink) return;
    const url = pendingDeepLink;
    pendingDeepLink = '';
    setTimeout(() => handleDeepLink(url, { force: true }), 80);
  }

  async function wireAppUrls() {
    const App = window.Capacitor?.Plugins?.App;
    if (!App) return;
    try {
      const launch = await App.getLaunchUrl?.();
      if (launch?.url) handleDeepLink(launch.url);
    } catch (_) {
      /* ignore */
    }
    try {
      App.addListener?.('appUrlOpen', (data) => handleDeepLink(data?.url));
    } catch (_) {
      /* ignore */
    }
  }

  /* —— Güvenlik ayarı UI yenile —— */
  async function renderBiometricSettings() {
    const row = document.getElementById('biometricToggleRow');
    if (!row) return;
    const avail = await biometricAvailable();
    const input = document.getElementById('biometricEnabledInput');
    const hint = document.getElementById('biometricHint');
    if (!avail.available) {
      if (hint) hint.textContent = 'Bu cihazda Face ID / Touch ID yok veya kapalı.';
      if (input) {
        input.disabled = true;
        input.checked = false;
      }
      return;
    }
    if (hint) hint.textContent = 'PIN yerine veya PIN ile birlikte biyometrik açılış.';
    if (input) {
      input.disabled = false;
      input.checked = isBiometricEnabled();
      input.onchange = () => {
        setBiometricEnabled(!!input.checked);
        haptic('success');
        toast(input.checked ? '✅ Biyometrik kilit açıldı' : 'Biyometrik kilit kapandı');
      };
    }
  }

  function boot() {
    wireConnectivity();
    wireAppUrls();
    updateOfflineBanner();
    setTimeout(() => {
      renderTodayStrip();
      renderCollectionsCard();
      renderBiometricSettings();
      maybeWeeklyBackup();
    }, 1200);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        updateOfflineBanner();
        renderTodayStrip();
        renderCollectionsCard();
      }
    });
  }

  window.ZVEnhance = {
    haptic,
    markSynced,
    updateOfflineBanner,
    renderCollectionsCard,
    renderTodayStrip,
    renderBiometricSettings,
    computeCollections,
    handleDeepLink,
    flushPendingDeepLinks,
    verifyBiometric,
    isBiometricEnabled,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
