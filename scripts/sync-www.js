/**
 * Masaüstü kaynaklarından www güncellemesi (isteğe bağlı).
 * Electron chrome / API yolları mobile-bridge ile sağlanır; bu script sadece kopyalar.
 */
const fs = require('fs');
const path = require('path');

const desktop = path.resolve(__dirname, '..', '..', 'fiyat teklif sihirbazı');
const www = path.resolve(__dirname, '..', 'www');

const map = [
  ['serviceCatalog.js', 'js/serviceCatalog.js'],
  ['renderer.js', 'js/renderer.js'],
  ['styles.css', 'css/styles.css'],
];

for (const [src, dest] of map) {
  const from = path.join(desktop, src);
  const to = path.join(www, dest);
  if (!fs.existsSync(from)) {
    console.warn('Atlandı (yok):', from);
    continue;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  console.log('OK', dest);
}

console.log('www senkron tamam. index.html / mobile-* dosyalarına dokunulmadı.');
