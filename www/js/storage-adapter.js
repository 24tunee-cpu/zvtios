/**
 * Electron IPC uyumlu storage adapter — Capacitor Preferences / localStorage.
 * Masaüstü main.js ile aynı JSON şema anahtarları.
 */
(function () {
  const APP_VERSION = '1.0.0-ios';
  const PREFIX = 'zv_teklif_';

  const DEFAULT_TEMPLATES = [
    { id: 'tpl-2plus1', name: '2+1 Detaylı Ev Temizliği', service: '2+1 Detaylı Ev Temizliği', labor: 3500, material: 850, operation: 450, staff: 2 },
    { id: 'tpl-3plus1', name: '3+1 Detaylı Ev Temizliği', service: '3+1 Detaylı Ev Temizliği', labor: 5200, material: 1100, operation: 600, staff: 3 },
    { id: 'tpl-villa', name: 'İnşaat Sonrası Villa Temizliği', service: 'İnşaat Sonrası Villa Temizliği', labor: 12500, material: 3200, operation: 1800, staff: 5 },
    { id: 'tpl-ofis', name: 'Ofis / Kurumsal Temizlik', service: 'Ofis / Kurumsal Temizlik', labor: 4800, material: 900, operation: 700, staff: 3 },
  ];

  const KEYS = {
    quotes: 'quotes.json',
    customers: 'customers.json',
    expenses: 'expenses.json',
    jobs: 'jobs.json',
    overheads: 'overheads.json',
    workers: 'workers.json',
    workerVisits: 'worker-visits.json',
    templates: 'templates.json',
    settings: 'settings.json',
    logo: 'logo.png',
    invoices: 'invoices.json',
  };

  let memory = {};
  let ready = false;
  let readyPromise = null;

  function isNative() {
    return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
  }

  async function getPreferences() {
    if (!isNative()) return null;
    try {
      return window.Capacitor?.Plugins?.Preferences || null;
    } catch {
      return null;
    }
  }

  async function rawGet(key) {
    const Prefs = await getPreferences();
    if (Prefs) {
      const { value } = await Prefs.get({ key: PREFIX + key });
      return value;
    }
    return localStorage.getItem(PREFIX + key);
  }

  async function rawSet(key, value) {
    const Prefs = await getPreferences();
    if (Prefs) {
      await Prefs.set({ key: PREFIX + key, value });
      return;
    }
    localStorage.setItem(PREFIX + key, value);
  }

  async function rawRemove(key) {
    const Prefs = await getPreferences();
    if (Prefs) {
      await Prefs.remove({ key: PREFIX + key });
      return;
    }
    localStorage.removeItem(PREFIX + key);
  }

  async function loadKey(key, fallback) {
    try {
      const raw = await rawGet(key);
      if (raw == null || raw === '') return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  async function saveKey(key, data) {
    await rawSet(key, JSON.stringify(data));
    memory[key] = data;
    return true;
  }

  function upsertInList(list, item, idField = 'id') {
    const index = list.findIndex((entry) => String(entry[idField]) === String(item[idField]));
    if (index >= 0) {
      list[index] = item;
      return { list, updated: true, index };
    }
    list.unshift(item);
    return { list, updated: false, index: 0 };
  }

  async function waitForNativeBridge(maxMs = 4000) {
    if (!window.Capacitor) return false;
    const start = Date.now();
    while (Date.now() - start < maxMs) {
      if (window.Capacitor?.Plugins?.Preferences) return true;
      await new Promise((r) => setTimeout(r, 40));
    }
    return !!(window.Capacitor?.Plugins?.Preferences);
  }

  async function ensureBoot() {
    if (ready) return;
    if (readyPromise) return readyPromise;
    readyPromise = (async () => {
      try {
        await waitForNativeBridge();
      } catch (_) {
        /* web / bridge yok — localStorage */
      }
      memory[KEYS.quotes] = await loadKey(KEYS.quotes, []);
      memory[KEYS.customers] = await loadKey(KEYS.customers, []);
      memory[KEYS.expenses] = await loadKey(KEYS.expenses, []);
      memory[KEYS.jobs] = await loadKey(KEYS.jobs, []);
      memory[KEYS.overheads] = await loadKey(KEYS.overheads, []);
      memory[KEYS.workers] = await loadKey(KEYS.workers, []);
      memory[KEYS.workerVisits] = await loadKey(KEYS.workerVisits, []);
      memory[KEYS.templates] = await loadKey(KEYS.templates, DEFAULT_TEMPLATES);
      memory[KEYS.settings] = await loadKey(KEYS.settings, null);
      memory[KEYS.logo] = await rawGet(KEYS.logo);
      memory[KEYS.invoices] = [];
      if (!Array.isArray(memory[KEYS.templates]) || !memory[KEYS.templates].length) {
        memory[KEYS.templates] = DEFAULT_TEMPLATES;
        await saveKey(KEYS.templates, DEFAULT_TEMPLATES);
      }
      ready = true;
    })();
    return readyPromise;
  }

  function listOf(key) {
    const v = memory[key];
    return Array.isArray(v) ? v : [];
  }

  async function downloadText(filename, content, mime = 'application/json') {
    if (isNative()) {
      try {
        const Filesystem = window.Capacitor?.Plugins?.Filesystem;
        const Share = window.Capacitor?.Plugins?.Share;
        const Directory = { Cache: 'CACHE' };
        if (Filesystem && Share) {
          await Filesystem.writeFile({
            path: filename,
            data: btoa(unescape(encodeURIComponent(content))),
            directory: Directory.Cache,
          });
          const uri = await Filesystem.getUri({ path: filename, directory: Directory.Cache });
          window.__zvShareLockPause = Date.now();
          try {
            await Share.share({ title: filename, url: uri.uri, dialogTitle: filename });
          } finally {
            window.__zvShareLockPause = Date.now();
          }
          return { success: true, path: uri.uri };
        }
      } catch (err) {
        console.warn('[share]', err);
      }
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return { success: true, path: filename };
  }

  function sanitizePdfFilename(name) {
    const raw = String(name || 'teklif.pdf').trim() || 'teklif.pdf';
    const withExt = /\.pdf$/i.test(raw) ? raw : `${raw}.pdf`;
    const ascii = withExt
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/ğ/g, 'g').replace(/Ğ/g, 'G')
      .replace(/ü/g, 'u').replace(/Ü/g, 'U')
      .replace(/ş/g, 's').replace(/Ş/g, 'S')
      .replace(/ı/g, 'i').replace(/İ/g, 'I')
      .replace(/ö/g, 'o').replace(/Ö/g, 'O')
      .replace(/ç/g, 'c').replace(/Ç/g, 'C')
      .replace(/[^a-zA-Z0-9._-]+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '');
    return ascii || 'teklif.pdf';
  }

  function base64ToUint8Array(pdfData) {
    const bin = atob(pdfData);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function rememberLastPdf(base64, filename) {
    window.__zvLastPdf = { base64, filename, at: Date.now() };
  }

  async function sharePdfNative(pdfData, filename) {
    const Filesystem = window.Capacitor?.Plugins?.Filesystem;
    const Share = window.Capacitor?.Plugins?.Share;
    if (!Filesystem || !Share) {
      throw new Error('Share / Filesystem eklentisi yok');
    }
    const Directory = { Cache: 'CACHE' };
    const safeName = sanitizePdfFilename(filename);
    const b64 = String(pdfData || '').replace(/^data:application\/pdf;base64,/i, '');
    await Filesystem.writeFile({
      path: safeName,
      data: b64,
      directory: Directory.Cache,
    });
    const uriResult = await Filesystem.getUri({ path: safeName, directory: Directory.Cache });
    const fileUrl = uriResult?.uri;
    if (!fileUrl) throw new Error('PDF dosya URI alınamadı');

    window.__zvShareLockPause = Date.now();
    try {
      await Share.share({
        title: 'Zümrüt Vadi Teklif',
        text: 'Teklif PDF dosyası',
        url: fileUrl,
        dialogTitle: 'PDF Paylaş · WhatsApp / Mail / Dosyalar',
      });
    } finally {
      window.__zvShareLockPause = Date.now();
    }
    return { success: true, shared: true, path: fileUrl, filename: safeName };
  }

  async function sharePdfWeb(pdfData, filename) {
    const safeName = sanitizePdfFilename(filename);
    const bytes = base64ToUint8Array(pdfData);
    const file = new File([bytes], safeName, { type: 'application/pdf' });

    if (navigator.canShare) {
      try {
        if (navigator.canShare({ files: [file] })) {
          window.__zvShareLockPause = Date.now();
          try {
            await navigator.share({
              files: [file],
              title: 'Zümrüt Vadi Teklif',
              text: 'Teklif PDF',
            });
          } finally {
            window.__zvShareLockPause = Date.now();
          }
          return { success: true, shared: true, path: safeName, filename: safeName };
        }
      } catch (err) {
        if (err?.name === 'AbortError') {
          return { success: true, shared: false, cancelled: true, path: safeName, filename: safeName };
        }
      }
    }

    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = safeName;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    return { success: true, shared: false, downloaded: true, path: safeName, filename: safeName };
  }

  async function savePdfBase64(pdfData, filename) {
    const safeName = sanitizePdfFilename(filename);
    rememberLastPdf(pdfData, safeName);
    try {
      if (isNative()) {
        try {
          return await sharePdfNative(pdfData, safeName);
        } catch (err) {
          // Native share iptali kullanıcı için hata değil
          if (/cancel|abort|dismiss/i.test(String(err?.message || err))) {
            return { success: true, shared: false, cancelled: true, path: safeName, filename: safeName };
          }
          // Native başarısızsa web share / indirme dene
          console.warn('[save-pdf native]', err);
          return await sharePdfWeb(pdfData, safeName);
        }
      }
      return await sharePdfWeb(pdfData, safeName);
    } catch (err) {
      return { success: false, error: err?.message || String(err) };
    }
  }

  async function pickAndReadJson() {
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = 'application/json,.json';
      input.onchange = async () => {
        const file = input.files && input.files[0];
        if (!file) return resolve(null);
        try {
          const text = await file.text();
          resolve(JSON.parse(text));
        } catch (err) {
          resolve({ __error: err.message });
        }
      };
      input.click();
    });
  }

  const handlers = {
    'window-minimize': async () => ({ success: true }),
    'window-maximize-toggle': async () => ({ success: true, maximized: false }),
    'window-close': async () => ({ success: true }),
    'window-is-maximized': async () => ({ success: true, maximized: false }),

    'save-pdf': async (_e, pdfData, filename) => savePdfBase64(pdfData, filename || 'teklif.pdf'),

    'share-last-pdf': async () => {
      const last = window.__zvLastPdf;
      if (!last?.base64) return { success: false, error: 'Henüz oluşturulmuş PDF yok' };
      return savePdfBase64(last.base64, last.filename || 'teklif.pdf');
    },

    'load-quotes': async () => listOf(KEYS.quotes),
    'save-quote': async (_e, quoteData) => {
      const quotes = [...listOf(KEYS.quotes)];
      const { list, updated } = upsertInList(quotes, quoteData);
      await saveKey(KEYS.quotes, list);
      return { success: true, updated };
    },
    'delete-quote': async (_e, quoteId) => {
      const filtered = listOf(KEYS.quotes).filter((q) => String(q.id) !== String(quoteId));
      await saveKey(KEYS.quotes, filtered);
      return { success: true };
    },

    'load-settings': async () => memory[KEYS.settings],
    'save-settings': async (_e, settingsData) => {
      await saveKey(KEYS.settings, settingsData);
      return { success: true };
    },

    'save-logo': async (_e, logoData) => {
      await rawSet(KEYS.logo, logoData);
      memory[KEYS.logo] = logoData;
      return { success: true };
    },
    'load-logo': async () => memory[KEYS.logo] || null,
    'delete-logo': async () => {
      await rawRemove(KEYS.logo);
      memory[KEYS.logo] = null;
      return { success: true };
    },

    'load-templates': async () => {
      const t = listOf(KEYS.templates);
      return t.length ? t : DEFAULT_TEMPLATES;
    },
    'save-templates': async (_e, templates) => {
      await saveKey(KEYS.templates, templates);
      return { success: true };
    },

    'load-customers': async () => listOf(KEYS.customers),
    'save-customer': async (_e, customerData) => {
      const customers = [...listOf(KEYS.customers)];
      const { list, updated } = upsertInList(customers, customerData);
      await saveKey(KEYS.customers, list);
      return { success: true, updated };
    },
    'delete-customer': async (_e, customerId) => {
      const filtered = listOf(KEYS.customers).filter((c) => String(c.id) !== String(customerId));
      await saveKey(KEYS.customers, filtered);
      return { success: true };
    },

    'load-invoices': async () => [],
    'save-invoice': async () => ({ success: false, error: 'Fatura sistemi kaldırıldı' }),
    'delete-invoice': async () => ({ success: false, error: 'Fatura sistemi kaldırıldı' }),

    'load-expenses': async () => listOf(KEYS.expenses),
    'save-expense': async (_e, expenseData) => {
      const expenses = [...listOf(KEYS.expenses)];
      const { list, updated } = upsertInList(expenses, expenseData);
      await saveKey(KEYS.expenses, list);
      return { success: true, updated };
    },
    'delete-expense': async (_e, expenseId) => {
      const filtered = listOf(KEYS.expenses).filter((e) => String(e.id) !== String(expenseId));
      await saveKey(KEYS.expenses, filtered);
      return { success: true };
    },
    'delete-expenses-by-quote': async (_e, quoteId) => {
      const filtered = listOf(KEYS.expenses).filter((e) => String(e.quoteId) !== String(quoteId));
      await saveKey(KEYS.expenses, filtered);
      return { success: true };
    },

    'load-jobs': async () => listOf(KEYS.jobs),
    'save-job': async (_e, jobData) => {
      const jobs = [...listOf(KEYS.jobs)];
      const { list, updated } = upsertInList(jobs, jobData);
      await saveKey(KEYS.jobs, list);
      return { success: true, updated };
    },
    'delete-job': async (_e, jobId) => {
      const filtered = listOf(KEYS.jobs).filter((j) => String(j.id) !== String(jobId));
      await saveKey(KEYS.jobs, filtered);
      return { success: true };
    },
    'delete-jobs-by-quote': async (_e, quoteId) => {
      const filtered = listOf(KEYS.jobs).filter((j) => String(j.quoteId) !== String(quoteId));
      await saveKey(KEYS.jobs, filtered);
      return { success: true };
    },

    'load-overheads': async () => listOf(KEYS.overheads),
    'save-overhead': async (_e, overheadData) => {
      const list = [...listOf(KEYS.overheads)];
      const { list: next, updated } = upsertInList(list, overheadData);
      await saveKey(KEYS.overheads, next);
      return { success: true, updated };
    },
    'delete-overhead': async (_e, overheadId) => {
      const filtered = listOf(KEYS.overheads).filter((o) => String(o.id) !== String(overheadId));
      await saveKey(KEYS.overheads, filtered);
      return { success: true };
    },

    'load-workers': async () => listOf(KEYS.workers),
    'save-worker': async (_e, workerData) => {
      const list = [...listOf(KEYS.workers)];
      const { list: next, updated } = upsertInList(list, workerData);
      await saveKey(KEYS.workers, next);
      return { success: true, updated };
    },
    'delete-worker': async (_e, workerId) => {
      const filtered = listOf(KEYS.workers).filter((w) => String(w.id) !== String(workerId));
      await saveKey(KEYS.workers, filtered);
      return { success: true };
    },

    'load-worker-visits': async () => listOf(KEYS.workerVisits),
    'save-worker-visit': async (_e, visitData) => {
      const list = [...listOf(KEYS.workerVisits)];
      const { list: next, updated } = upsertInList(list, visitData);
      await saveKey(KEYS.workerVisits, next);
      return { success: true, updated };
    },
    'delete-worker-visit': async (_e, visitId) => {
      const filtered = listOf(KEYS.workerVisits).filter((v) => String(v.id) !== String(visitId));
      await saveKey(KEYS.workerVisits, filtered);
      return { success: true };
    },

    'save-text-file': async (_e, content, defaultName) =>
      downloadText(defaultName || 'export.txt', content, 'text/plain'),

    'export-backup': async () => {
      const backup = {
        version: 7,
        app: 'zumrut-vadi-tekilif-sihirbazi',
        appVersion: APP_VERSION,
        exportedAt: new Date().toISOString(),
        quotes: listOf(KEYS.quotes),
        customers: listOf(KEYS.customers),
        expenses: listOf(KEYS.expenses),
        jobs: listOf(KEYS.jobs),
        overheads: listOf(KEYS.overheads),
        workers: listOf(KEYS.workers),
        workerVisits: listOf(KEYS.workerVisits),
        templates: listOf(KEYS.templates),
        settings: memory[KEYS.settings],
        logo: memory[KEYS.logo] || null,
      };
      const filename = `ZumrutVadi_Yedek_${new Date().toISOString().slice(0, 10)}.json`;
      const result = await downloadText(filename, JSON.stringify(backup), 'application/json');
      if (memory[KEYS.settings] && typeof memory[KEYS.settings] === 'object') {
        memory[KEYS.settings].lastBackupAt = backup.exportedAt;
        await saveKey(KEYS.settings, memory[KEYS.settings]);
      }
      return {
        success: !!result.success,
        path: result.path,
        quoteCount: backup.quotes.length,
        customerCount: backup.customers.length,
        expenseCount: backup.expenses.length,
        jobCount: backup.jobs.length,
        overheadCount: backup.overheads.length,
        workerCount: backup.workers.length,
        workerVisitCount: backup.workerVisits.length,
      };
    },

    'import-backup': async () => {
      const backup = await pickAndReadJson();
      if (!backup) return { success: false };
      if (backup.__error) return { success: false, error: backup.__error };
      if (!backup || !Array.isArray(backup.quotes)) {
        return { success: false, error: 'Geçersiz yedek dosyası formatı' };
      }
      await saveKey(KEYS.quotes, backup.quotes);
      await saveKey(KEYS.invoices, []);
      if (backup.customers) await saveKey(KEYS.customers, backup.customers);
      if (backup.expenses) await saveKey(KEYS.expenses, backup.expenses);
      if (backup.jobs) await saveKey(KEYS.jobs, backup.jobs);
      if (backup.overheads) await saveKey(KEYS.overheads, backup.overheads);
      if (backup.workers) await saveKey(KEYS.workers, backup.workers);
      if (backup.workerVisits) await saveKey(KEYS.workerVisits, backup.workerVisits);
      if (backup.templates) await saveKey(KEYS.templates, backup.templates);
      if (backup.settings) await saveKey(KEYS.settings, backup.settings);
      if (backup.logo) {
        await rawSet(KEYS.logo, backup.logo);
        memory[KEYS.logo] = backup.logo;
      }
      return {
        success: true,
        quoteCount: backup.quotes.length,
        customerCount: backup.customers?.length || 0,
        expenseCount: backup.expenses?.length || 0,
        jobCount: backup.jobs?.length || 0,
        overheadCount: backup.overheads?.length || 0,
        workerCount: backup.workers?.length || 0,
        workerVisitCount: backup.workerVisits?.length || 0,
        hasSettings: !!backup.settings,
        hasLogo: !!backup.logo,
      };
    },

    'open-data-folder': async () => ({
      success: true,
      path: isNative() ? 'Uygulama depolama (Preferences)' : 'localStorage',
    }),

    'get-app-info': async () => ({
      success: true,
      version: APP_VERSION,
      name: 'Zümrüt Vadi Teklif Sihirbazı (iOS)',
      electron: 'capacitor',
      chrome: navigator.userAgent,
      node: 'n/a',
      platform: isNative() ? 'ios' : 'web',
      arch: 'n/a',
      userData: isNative() ? 'Preferences' : 'localStorage',
      locale: navigator.language || 'tr',
    }),

    'get-data-stats': async () => {
      const files = Object.values(KEYS);
      const stats = {};
      let totalBytes = 0;
      for (const f of files) {
        const raw = await rawGet(f);
        const bytes = raw ? new Blob([raw]).size : 0;
        stats[f] = { exists: !!raw, bytes };
        totalBytes += bytes;
      }
      return {
        success: true,
        path: isNative() ? 'Preferences' : 'localStorage',
        totalBytes,
        files: stats,
        counts: {
          quotes: listOf(KEYS.quotes).length,
          customers: listOf(KEYS.customers).length,
          expenses: listOf(KEYS.expenses).length,
          jobs: listOf(KEYS.jobs).length,
          overheads: listOf(KEYS.overheads).length,
          workers: listOf(KEYS.workers).length,
          workerVisits: listOf(KEYS.workerVisits).length,
          templates: listOf(KEYS.templates).length,
        },
        lastBackupAt: memory[KEYS.settings]?.lastBackupAt || null,
        issues: [],
        version: APP_VERSION,
      };
    },

    'reset-all-data': async () => {
      for (const key of Object.values(KEYS)) {
        await rawRemove(key);
        memory[key] = key === KEYS.templates ? DEFAULT_TEMPLATES : key === KEYS.settings || key === KEYS.logo ? null : [];
      }
      await saveKey(KEYS.templates, DEFAULT_TEMPLATES);
      return { success: true };
    },
  };

  window.api = {
    invoke: async (channel, ...args) => {
      await ensureBoot();
      const fn = handlers[channel];
      if (!fn) {
        console.warn('[storage-adapter] bilinmeyen kanal:', channel);
        return { success: false, error: 'unknown channel: ' + channel };
      }
      // Electron handler imzası: (event, ...args) — event yok, null geç
      return fn(null, ...args);
    },
    onWindowMaximized: () => () => {},
  };

  window.__zvStorageReady = ensureBoot();
})();
