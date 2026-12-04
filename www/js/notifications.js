/**
 * Zümrüt Vadi — yerel bildirim motoru (Apple HIG / Capacitor LocalNotifications)
 * Tüm zamanlamalar cihaz üzerinde; sunucu gerekmez.
 */
(function () {
  const PREFS_KEY = 'zv_notif_prefs_v1';
  const MAX_PENDING = 56;
  const CHANNEL_ID = 'zv_teklif_alerts';

  const DEFAULT_PREFS = {
    master: true,
    quoteValidity: true,
    quoteFollowup: true,
    quoteDraft: true,
    jobTomorrow: true,
    jobToday: true,
    periodic: true,
    deposit: true,
    balance: true,
    workerTomorrow: true,
    workerToday: true,
    quietStart: 21,
    quietEnd: 8,
  };

  let prefs = { ...DEFAULT_PREFS };
  let bootDone = false;
  let syncTimer = null;

  function plugin() {
    return window.Capacitor?.Plugins?.LocalNotifications || null;
  }

  function isNative() {
    return !!(window.Capacitor?.isNativePlatform && window.Capacitor.isNativePlatform());
  }

  function loadPrefs() {
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) prefs = { ...DEFAULT_PREFS, ...JSON.parse(raw) };
    } catch (_) {
      prefs = { ...DEFAULT_PREFS };
    }
    return prefs;
  }

  function savePrefs(next) {
    prefs = { ...DEFAULT_PREFS, ...prefs, ...next };
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    return prefs;
  }

  function getPrefs() {
    return { ...prefs };
  }

  /** Kararlı pozitif int id (iOS LocalNotification id) */
  function notifId(key) {
    let h = 2166136261;
    const s = String(key);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 2000000000 || 1;
  }

  function parseDateFlexible(value) {
    if (!value) return null;
    const s = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
      const d = new Date(s.slice(0, 10) + 'T12:00:00');
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const m = s.match(/^(\d{1,2})[./](\d{1,2})[./](\d{4})/);
    if (m) {
      const d = new Date(+m[3], +m[2] - 1, +m[1], 12, 0, 0);
      return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(s);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  function startOfDay(d) {
    const x = new Date(d);
    x.setHours(0, 0, 0, 0);
    return x;
  }

  function atHour(baseDate, hour, minute) {
    const d = new Date(baseDate);
    d.setHours(hour, minute || 0, 0, 0);
    return d;
  }

  /** Sessiz saatlerde bildirim gönderme — bir sonraki izinli saate kaydır */
  function respectQuietHours(when) {
    if (!when || !(when instanceof Date)) return null;
    const d = new Date(when);
    const h = d.getHours();
    const qs = prefs.quietStart ?? 21;
    const qe = prefs.quietEnd ?? 8;
    if (qs > qe) {
      // örn. 21 → 08
      if (h >= qs || h < qe) {
        if (h >= qs) d.setDate(d.getDate() + 1);
        d.setHours(qe, 0, 0, 0);
      }
    } else if (h >= qs && h < qe) {
      d.setHours(qe, 0, 0, 0);
    }
    return d;
  }

  function futureOnly(when, minLeadMs = 45000) {
    if (!when) return null;
    const t = respectQuietHours(when);
    if (!t) return null;
    if (t.getTime() <= Date.now() + minLeadMs) return null;
    return t;
  }

  function fmtTrDate(d) {
    try {
      return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', weekday: 'long' });
    } catch (_) {
      return d.toLocaleDateString('tr-TR');
    }
  }

  async function ensureChannel() {
    const LN = plugin();
    if (!LN?.createChannel) return;
    try {
      await LN.createChannel({
        id: CHANNEL_ID,
        name: 'Zümrüt Vadi Hatırlatmalar',
        description: 'Teklif, iş ve ödeme hatırlatmaları',
        importance: 4,
        visibility: 1,
        sound: 'default',
        vibration: true,
      });
    } catch (_) {
      /* Android dışı veya mevcut kanal */
    }
  }

  async function requestPermission() {
    const LN = plugin();
    if (!LN) return { granted: false, reason: 'plugin-yok' };
    await ensureChannel();
    try {
      let perm = await LN.checkPermissions();
      if (perm.display !== 'granted') {
        perm = await LN.requestPermissions();
      }
      return { granted: perm.display === 'granted', display: perm.display };
    } catch (err) {
      console.warn('[notif] permission', err);
      return { granted: false, reason: String(err?.message || err) };
    }
  }

  async function cancelManaged() {
    const LN = plugin();
    if (!LN) return;
    try {
      const pending = await LN.getPending();
      const all = pending?.notifications || [];
      // Bu uygulama yalnızca ZV hatırlatmaları planlar — hepsini yenile
      if (all.length) {
        await LN.cancel({ notifications: all.map((n) => ({ id: n.id })) });
      }
    } catch (err) {
      console.warn('[notif] cancel', err);
    }
  }

  function buildCandidates(ctx) {
    const quotes = Array.isArray(ctx.quotes) ? ctx.quotes : [];
    const jobs = Array.isArray(ctx.jobs) ? ctx.jobs : [];
    const visits = Array.isArray(ctx.visits) ? ctx.visits : [];
    const list = [];
    const today = startOfDay(new Date());
    const push = (item) => {
      if (!item?.at || !item.title) return;
      const at = futureOnly(item.at);
      if (!at) return;
      list.push({ ...item, at });
    };

    // —— Teklifler ——
    quotes.forEach((q) => {
      if (!q || q.archived) return;
      const status = String(q.status || '');
      const client = q.clientName || 'Müşteri';
      const qNo = q.quoteNo || '';
      const created = parseDateFlexible(q.date) || parseDateFlexible(q.updatedAt);
      const validityDays = Math.max(1, parseInt(q.validity, 10) || 7);

      if (prefs.quoteDraft && status === 'Taslak' && created) {
        push({
          key: `draft:${q.id}`,
          at: atHour(new Date(created.getTime() + 86400000), 10, 0),
          title: 'Taslak teklif bekliyor',
          body: `${client} · ${qNo || 'Taslak'} tamamlanmadı.`,
          thread: 'quotes',
          tab: 'history',
        });
      }

      if (prefs.quoteFollowup && status === 'Gönderildi') {
        const sent = parseDateFlexible(q.sentAt) || created;
        if (sent) {
          let followAt = atHour(new Date(sent.getTime() + 3 * 86400000), 10, 0);
          if (followAt.getTime() <= Date.now() + 60000) {
            const d = new Date();
            d.setDate(d.getDate() + 1);
            followAt = atHour(d, 10, 0);
          }
          push({
            key: `follow:${q.id}`,
            at: followAt,
            title: 'Teklif takibi',
            body: `${client} teklifine (${qNo}) yanıt gelmedi. Aramak ister misin?`,
            thread: 'quotes',
            tab: 'history',
          });
        }
      }

      if (prefs.quoteValidity && created && ['Gönderildi', 'PDF Hazır', 'Taslak'].includes(status)) {
        const end = new Date(created);
        end.setDate(end.getDate() + validityDays);
        push({
          key: `valid2:${q.id}`,
          at: atHour(new Date(end.getTime() - 2 * 86400000), 10, 0),
          title: 'Teklif geçerliliği bitiyor',
          body: `${client} · ${qNo} — 2 gün kaldı.`,
          thread: 'quotes',
          tab: 'history',
        });
        push({
          key: `valid1:${q.id}`,
          at: atHour(new Date(end.getTime() - 86400000), 10, 0),
          title: 'Son gün: teklif geçerliliği',
          body: `${client} · ${qNo} yarın sona eriyor.`,
          thread: 'quotes',
          tab: 'history',
        });
      }

      if (status === 'Onaylandı') {
        const approved =
          parseDateFlexible(q.approvedAt) ||
          parseDateFlexible(q.sentAt) ||
          created ||
          new Date();
        const tomorrow10 = () => {
          const d = new Date();
          d.setDate(d.getDate() + 1);
          return atHour(d, 10, 0);
        };
        if (prefs.deposit && !q.depositPaid) {
          let depAt = atHour(new Date(approved.getTime() + 86400000), 10, 0);
          if (depAt.getTime() <= Date.now() + 60000) depAt = tomorrow10();
          push({
            key: `dep:${q.id}`,
            at: depAt,
            title: 'Kapora hatırlatması',
            body: `${client} · ${qNo} — kapora alındı mı?`,
            thread: 'payments',
            tab: 'history',
          });
        }
        if (prefs.balance && !q.balancePaid) {
          let balAt = atHour(new Date(approved.getTime() + 5 * 86400000), 10, 0);
          if (balAt.getTime() <= Date.now() + 60000) {
            const d = new Date();
            d.setDate(d.getDate() + 2);
            balAt = atHour(d, 10, 0);
          }
          push({
            key: `bal:${q.id}`,
            at: balAt,
            title: 'Kalan bakiye',
            body: `${client} · ${qNo} — kalan tutarı kontrol et.`,
            thread: 'payments',
            tab: 'history',
          });
        }
      }

      // Periyodik: bir sonraki tahmini ziyaret (aylık / haftalık)
      if (prefs.periodic && (q.engagementType || 'once') === 'periodic' && created) {
        const period = q.periodType || 'monthly';
        const next = new Date(created);
        if (period === 'weekly') next.setDate(next.getDate() + 7);
        else if (period === 'biweekly') next.setDate(next.getDate() + 14);
        else next.setMonth(next.getMonth() + 1);
        // Yaklaşan periyot için bir gün önce
        push({
          key: `per:${q.id}:${next.toISOString().slice(0, 10)}`,
          at: atHour(new Date(next.getTime() - 86400000), 18, 0),
          title: 'Periyodik ziyaret yaklaşıyor',
          body: `${client} · ${period === 'weekly' ? 'Haftalık' : period === 'biweekly' ? 'İki haftada bir' : 'Aylık'} hizmet — yarın.`,
          thread: 'schedule',
          tab: 'schedule',
        });
      }
    });

    // —— Takvim işleri ——
    jobs.forEach((j) => {
      if (!j || j.status === 'Tamamlandı' || j.status === 'İptal') return;
      const day = parseDateFlexible(j.date);
      if (!day) return;
      const client = j.clientName || 'İş';
      const label = j.serviceType ? ` · ${j.serviceType}` : '';
      const timeBit = j.startTime ? ` saat ${j.startTime}` : '';

      if (prefs.jobTomorrow) {
        push({
          key: `jobT:${j.id}`,
          at: atHour(new Date(day.getTime() - 86400000), 18, 0),
          title: 'Yarın iş var',
          body: `${client}${label}${timeBit} · ${fmtTrDate(day)}`,
          thread: 'schedule',
          tab: 'schedule',
        });
      }
      if (prefs.jobToday) {
        const hour = j.startTime ? Math.max(6, (parseInt(String(j.startTime).split(':')[0], 10) || 8) - 1) : 7;
        const minute = j.startTime ? (parseInt(String(j.startTime).split(':')[1], 10) || 0) : 30;
        push({
          key: `jobD:${j.id}`,
          at: atHour(day, hour, minute),
          title: 'Bugün iş var',
          body: `${client}${label}${timeBit}`,
          thread: 'schedule',
          tab: 'schedule',
        });
      }
    });

    // —— Gündelikçi görevleri ——
    visits.forEach((v) => {
      if (!v) return;
      const day = parseDateFlexible(v.date);
      if (!day) return;
      if (day < today) return;
      const client = v.clientName || 'Görev';
      if (prefs.workerTomorrow) {
        push({
          key: `wvT:${v.id}`,
          at: atHour(new Date(day.getTime() - 86400000), 18, 0),
          title: 'Yarın gündelikçi görevi',
          body: `${client}${v.serviceType ? ' · ' + v.serviceType : ''}`,
          thread: 'workers',
          tab: 'workers',
        });
      }
      if (prefs.workerToday) {
        push({
          key: `wvD:${v.id}`,
          at: atHour(day, 7, 30),
          title: 'Bugün gündelikçi görevi',
          body: `${client}${v.serviceType ? ' · ' + v.serviceType : ''}`,
          thread: 'workers',
          tab: 'workers',
        });
      }
    });

    list.sort((a, b) => a.at - b.at);
    return list.slice(0, MAX_PENDING);
  }

  async function scheduleList(items) {
    const LN = plugin();
    if (!LN || !items.length) return { scheduled: 0 };

    const notifications = items.map((item) => ({
      id: notifId(item.key),
      title: item.title,
      body: item.body,
      schedule: { at: item.at, allowWhileIdle: true },
      sound: 'default',
      actionTypeId: 'ZV_OPEN',
      extra: { zv: 1, source: 'zv', key: item.key, tab: item.tab || 'dashboard' },
      channelId: CHANNEL_ID,
      threadIdentifier: item.thread || 'zv',
    }));

    // iOS: batch schedule
    const chunk = 20;
    for (let i = 0; i < notifications.length; i += chunk) {
      await LN.schedule({ notifications: notifications.slice(i, i + chunk) });
    }
    return { scheduled: notifications.length };
  }

  async function syncFromAppData(explicit) {
    loadPrefs();
    if (!prefs.master) {
      await cancelManaged();
      return { scheduled: 0, skipped: 'master-off' };
    }
    if (!isNative()) {
      return { scheduled: 0, skipped: 'web' };
    }

    const perm = await requestPermission();
    if (!perm.granted) return { scheduled: 0, skipped: 'permission' };

    const ctx =
      explicit ||
      (typeof window.__zvGetNotifContext === 'function'
        ? window.__zvGetNotifContext()
        : { quotes: [], jobs: [], visits: [] });

    const items = buildCandidates(ctx);
    await cancelManaged();
    const result = await scheduleList(items);
    console.info('[notif] sync', result.scheduled, 'pending');
    return result;
  }

  function scheduleSyncSoon(delayMs) {
    clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncFromAppData().catch((e) => console.warn('[notif] sync fail', e));
    }, delayMs == null ? 700 : delayMs);
  }

  async function registerActions() {
    const LN = plugin();
    if (!LN?.registerActionTypes) return;
    try {
      await LN.registerActionTypes({
        types: [
          {
            id: 'ZV_OPEN',
            actions: [{ id: 'open', title: 'Aç', foreground: true }],
          },
        ],
      });
    } catch (_) {
      /* ignore */
    }
  }

  function openTabFromNotif(tab) {
    try {
      if (!tab) return;
      if (document.body.classList.contains('app-locked')) {
        // Kilit açıkken sekme değiştirme — unlock sonrası deep-link kuyruğu
        if (typeof window.ZVEnhance?.handleDeepLink === 'function') {
          window.ZVEnhance.handleDeepLink(`zumrutvadi://${tab}`);
        }
        return;
      }
      if (typeof window.showTab === 'function') window.showTab(tab);
    } catch (_) {
      /* ignore */
    }
  }

  async function wireListeners() {
    const LN = plugin();
    if (!LN?.addListener) return;
    try {
      await LN.addListener('localNotificationActionPerformed', (event) => {
        const tab = event?.notification?.extra?.tab;
        openTabFromNotif(tab);
      });
      await LN.addListener('localNotificationReceived', () => {
        /* foreground — iOS sessiz olabilir; ek UI yok */
      });
    } catch (_) {
      /* ignore */
    }
  }

  async function boot() {
    if (bootDone) return;
    bootDone = true;
    loadPrefs();
    if (!isNative()) return;
    await registerActions();
    await wireListeners();
    // Veri yüklenmesi bitsin
    scheduleSyncSoon(1800);
  }

  function renderSettingsUI() {
    loadPrefs();
    const root = document.getElementById('notifPrefsRoot');
    if (!root) return;
    const rows = [
      ['master', 'Bildirimler', 'Tüm hatırlatmaları aç / kapat'],
      ['quoteValidity', 'Teklif geçerliliği', '2 gün ve 1 gün kala uyar'],
      ['quoteFollowup', 'Teklif takibi', 'Gönderildi, 3 gün cevap yoksa'],
      ['quoteDraft', 'Taslak hatırlatması', 'Yarım kalan teklifler'],
      ['jobTomorrow', 'Yarın iş var', 'Akşam 18:00 hatırlatma'],
      ['jobToday', 'Bugün iş var', 'Sabah / işten 1 saat önce'],
      ['periodic', 'Periyodik ziyaret', 'Anlaşmalı müşteri turları'],
      ['deposit', 'Kapora', 'Onaylı tekliflerde kapora'],
      ['balance', 'Kalan bakiye', 'Onaydan birkaç gün sonra'],
      ['workerTomorrow', 'Ekip — yarın', 'Gündelikçi görevleri'],
      ['workerToday', 'Ekip — bugün', 'Gündelikçi sabah hatırlatması'],
    ];

    root.innerHTML = rows
      .map(([key, title, sub]) => {
        const on = !!prefs[key];
        return `
        <label class="notif-row">
          <span class="notif-row-copy">
            <b>${title}</b>
            <small>${sub}</small>
          </span>
          <input type="checkbox" data-notif-key="${key}" ${on ? 'checked' : ''} ${key !== 'master' && !prefs.master ? 'disabled' : ''}/>
          <span class="notif-switch" aria-hidden="true"></span>
        </label>`;
      })
      .join('');

    root.querySelectorAll('input[data-notif-key]').forEach((input) => {
      input.addEventListener('change', async () => {
        const key = input.getAttribute('data-notif-key');
        const next = { [key]: !!input.checked };
        savePrefs(next);
        if (key === 'master' && input.checked) {
          const perm = await requestPermission();
          if (!perm.granted) {
            savePrefs({ master: false });
            input.checked = false;
            if (typeof window.showToast === 'function') {
              window.showToast('Bildirim izni gerekli — Ayarlar → Bildirimler');
            }
          }
        }
        renderSettingsUI();
        scheduleSyncSoon(400);
        if (typeof window.showToast === 'function') {
          window.showToast(input.checked ? '✅ Bildirim güncellendi' : 'Bildirim kapatıldı');
        }
      });
    });

    const statusEl = document.getElementById('notifPermStatus');
    if (statusEl) {
      (async () => {
        if (!isNative()) {
          statusEl.textContent = 'Tarayıcıda yerel bildirim planlanmaz; iPhone’da çalışır.';
          return;
        }
        const LN = plugin();
        if (!LN) {
          statusEl.textContent = 'Eklenti yok — yeni build gerekir.';
          return;
        }
        try {
          const p = await LN.checkPermissions();
          statusEl.textContent =
            p.display === 'granted'
              ? 'İzin verildi · hatırlatmalar planlanıyor'
              : p.display === 'denied'
                ? 'İzin kapalı · iOS Ayarlar → Zümrüt Vadi Teklif → Bildirimler'
                : 'İzin bekleniyor';
        } catch (_) {
          statusEl.textContent = 'İzin durumu okunamadı';
        }
      })();
    }
  }

  async function enableFromSettings() {
    savePrefs({ master: true });
    const perm = await requestPermission();
    renderSettingsUI();
    if (perm.granted) {
      await syncFromAppData();
      if (typeof window.showToast === 'function') window.showToast('✅ Bildirimler açıldı');
    } else if (typeof window.showToast === 'function') {
      window.showToast('İzin verilmedi — iOS Ayarlar’dan açabilirsin');
    }
  }

  window.ZVNotifications = {
    boot,
    sync: syncFromAppData,
    scheduleSyncSoon,
    getPrefs,
    savePrefs,
    loadPrefs,
    requestPermission,
    renderSettingsUI,
    enableFromSettings,
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => boot());
  } else {
    boot();
  }
})();
