# Mobil özellik paritesi

Tüm masaüstü sekmeleri `www/index.html` + `www/js/renderer.js` üzerinden taşındı. Depolama `storage-adapter.js` ile IPC kanallarını karşılar.

| Sekme | Durum | Not |
|-------|--------|-----|
| Panel | Taşındı | Mobil grid CSS |
| Teklif | Taşındı | Form + satır kalemleri + KDV |
| Geçmiş | Taşındı | Tablo yatay kaydırma |
| Takvim | Taşındı | |
| Kârlılık | Taşındı | |
| Gündelikçiler | Taşındı | |
| Müşteriler | Taşındı | |
| Ayarlar | Taşındı | Yedek içe/dışa mobil file picker / share |
| PDF | Taşındı | CDN libs + Share Sheet / indirme |

Electron-only (kasıtlı yok):
- Frameless titlebar / traffic lights / true fullscreen
- `open-data-folder` (stub mesajı)

Mac’te `npx cap add ios` sonrası native sarmalayıcı eklenir.
