# Veri şeması (masaüstü ↔ mobil)

Aynı anahtarlar / dosya isimleri. Masaüstü: Electron `userData` JSON. Mobil: Capacitor Preferences / localStorage (`zv_teklif_` öneki).

| Anahtar | Tip | Açıklama |
|---------|-----|----------|
| quotes.json | array | Teklifler |
| customers.json | array | Müşteriler |
| expenses.json | array | İş giderleri |
| jobs.json | array | Takvim işleri |
| overheads.json | array | Sabit giderler |
| workers.json | array | Gündelikçiler |
| worker-visits.json | array | Ziyaret / görev |
| templates.json | array | Şablonlar |
| settings.json | object \| null | Firma / PDF / dashboard |
| logo.png | base64 string \| null | Logo |
| invoices.json | [] | Kullanılmıyor (stub) |

Yedek formatı: masaüstü `export-backup` ile aynı (`version: 7`). Mobil içe/dışa aktarma bu formatı kullanır.
