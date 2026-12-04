# Zümrüt Vadi Teklif Sihirbazı — iOS (Capacitor)

Masaüstü Electron uygulamasından ayrı mobil port. Hedef: tüm sekmelerde özellik eşitliği.

## Gereksinimler

| Ortam | Ne yapılır |
|-------|------------|
| Windows / herhangi | `npm install` + `npm start` → tarayıcıda mobil web önizleme |
| macOS + Xcode (güncel) | `npx cap add ios` → `npx cap sync` → Xcode / TestFlight |

**Not:** iOS native build Yosemite’de yapılamaz. Güncel macOS + Xcode gerekir.

## Kurulum (web önizleme)

```bash
cd fiyat-teklif-sihirbazi-ios
npm install
npm start
```

Tarayıcı: http://localhost:5173

## iOS native (Mac)

`ios/` Xcode projesi repoda hazır (Windows’ta CocoaPods/xcodebuild atlanır).

```bash
npm install
sudo gem install cocoapods   # bir kez, Mac
cd ios/App && pod install && cd ../..
npx cap sync
npx cap open ios             # Xcode
```

Xcode’da signing team seçip Simulator / cihaz çalıştırın.

## Mimari

- `www/` — mobil UI (HTML/CSS/JS)
- `www/js/storage-adapter.js` — Electron `window.api.invoke` uyumlu yerel depolama
- `www/js/mobile-bridge.js` — alt navigasyon, safe-area, PDF CDN
- `src/shared/schema.md` — masaüstü ile ortak JSON şema
- Masaüstü klasörü (`fiyat teklif sihirbazı`) **değiştirilmez**

## Veri

- Cihazda local-first (Preferences / localStorage)
- Masaüstü yedeği JSON ile içe/dışa aktarma (Ayarlar → Veri & Yedek)
- Canlı senkron sonraki faz

## Komutlar

| Komut | Açıklama |
|-------|----------|
| `npm start` | Web sunucu (önizleme) |
| `npm run build:web` | Masaüstü `renderer`/`styles`/`serviceCatalog` kopyala |
| `npx cap sync` | www → native proje |
| `npx cap open ios` | Xcode aç |

## App Store (özet)

Ayrıntı: [docs/APP_STORE_CHECKLIST.md](docs/APP_STORE_CHECKLIST.md)
