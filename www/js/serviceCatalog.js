/**
 * Hizmet türüne göre şeffaf finansal kalem şablonları.
 * weight: göreli pay (toplam hedefe ölçeklenir)
 * group: labor | material | operation | special
 */
window.SERVICE_CATALOG = {
  GROUP_LABELS: {
    labor: 'Personel & İşçilik',
    material: 'Ekipman & Malzeme',
    operation: 'Lojistik & Operasyon',
    special: 'Özel / Dış Hizmet',
  },

  DEFAULT_TARGET: 4800,

  presets: {
    'Stüdyo Daire Detaylı Temizlik': {
      staff: 1, duration: '2-3 saat', target: 2800,
      items: [
        { label: 'Kompakt alan detaylı temizlik personeli', group: 'labor', weight: 48 },
        { label: 'Profesyonel temizlik kimyasalları seti', group: 'material', weight: 14 },
        { label: 'Mikrofiber ve sarf malzemeler', group: 'material', weight: 8 },
        { label: 'Elektrikli süpürge & buhar ekipman amortismanı', group: 'material', weight: 10 },
        { label: 'Araç & yakıt (ekip transferi)', group: 'operation', weight: 12 },
        { label: 'Operasyon planlama & kalite kontrol payı', group: 'operation', weight: 8 },
      ],
    },
    '1+1 Detaylı Ev Temizliği': {
      staff: 2, duration: '2-3 saat', target: 3600,
      items: [
        { label: 'Oda bazlı detaylı temizlik personeli (2 kişi)', group: 'labor', weight: 50 },
        { label: 'Profesyonel temizlik kimyasalları seti', group: 'material', weight: 12 },
        { label: 'Mutfak & banyo derin temizlik malzemesi', group: 'material', weight: 10 },
        { label: 'Mikrofiber ve sarf malzemeler', group: 'material', weight: 6 },
        { label: 'Ekipman amortisman payı', group: 'material', weight: 8 },
        { label: 'Ulaşım & bölge operasyon bedeli', group: 'operation', weight: 14 },
      ],
    },
    '2+1 Detaylı Ev Temizliği': {
      staff: 2, duration: '4-6 saat', target: 4800,
      items: [
        { label: 'Oda bazlı detaylı temizlik personeli (2 kişi)', group: 'labor', weight: 46 },
        { label: 'Profesyonel temizlik kimyasalları seti', group: 'material', weight: 11 },
        { label: 'Mutfak & banyo derin temizlik malzemesi', group: 'material', weight: 9 },
        { label: 'Halı / zemin bakım malzemesi', group: 'material', weight: 7 },
        { label: 'Mikrofiber ve sarf malzemeler', group: 'material', weight: 5 },
        { label: 'Ekipman amortisman payı', group: 'material', weight: 7 },
        { label: 'Ulaşım & bölge operasyon bedeli', group: 'operation', weight: 10 },
        { label: 'Kalite kontrol & final denetim', group: 'operation', weight: 5 },
      ],
    },
    '3+1 Detaylı Ev Temizliği': {
      staff: 3, duration: '4-6 saat', target: 6900,
      items: [
        { label: 'Geniş daire detaylı temizlik ekibi (3 kişi)', group: 'labor', weight: 48 },
        { label: 'Profesyonel temizlik kimyasalları seti', group: 'material', weight: 10 },
        { label: 'Mutfak & banyo derin temizlik malzemesi', group: 'material', weight: 9 },
        { label: 'Halı / zemin bakım malzemesi', group: 'material', weight: 8 },
        { label: 'Cam & balkon yüzey malzemesi', group: 'material', weight: 6 },
        { label: 'Ekipman amortisman payı', group: 'material', weight: 6 },
        { label: 'Ulaşım & bölge operasyon bedeli', group: 'operation', weight: 8 },
        { label: 'Kalite kontrol & final denetim', group: 'operation', weight: 5 },
      ],
    },
    '4+1 ve Üzeri Geniş Daire Temizliği': {
      staff: 4, duration: 'Tam gün (8 saat)', target: 9200,
      items: [
        { label: 'Geniş daire profesyonel ekip (4 kişi)', group: 'labor', weight: 50 },
        { label: 'Yoğun kullanım kimyasal seti', group: 'material', weight: 10 },
        { label: 'Zemin & halı bakım malzemeleri', group: 'material', weight: 9 },
        { label: 'Cam / balkon / dolap içi malzemeleri', group: 'material', weight: 7 },
        { label: 'Endüstriyel ekipman amortismanı', group: 'material', weight: 7 },
        { label: 'Ulaşım & lojistik operasyon', group: 'operation', weight: 10 },
        { label: 'Saha koordinasyon & kalite kontrol', group: 'operation', weight: 7 },
      ],
    },
    'Dubleks / Tripleks Ev Temizliği': {
      staff: 4, duration: 'Tam gün (8 saat)', target: 11000,
      items: [
        { label: 'Çok katlı konut temizlik ekibi (4 kişi)', group: 'labor', weight: 48 },
        { label: 'Kat bazlı kimyasal & sarf seti', group: 'material', weight: 12 },
        { label: 'Merdiven & korkuluk özel bakım malzemesi', group: 'material', weight: 8 },
        { label: 'Zemin cilalama / bakım malzemesi', group: 'material', weight: 8 },
        { label: 'Ekipman amortisman payı', group: 'material', weight: 7 },
        { label: 'Ulaşım & ekip lojistiği', group: 'operation', weight: 10 },
        { label: 'Çok katlı alan kalite denetimi', group: 'operation', weight: 7 },
      ],
    },
    'İnşaat Sonrası Daire Temizliği': {
      staff: 3, duration: 'Tam gün (8 saat)', target: 8500,
      items: [
        { label: 'İnşaat sonrası uzman temizlik ekibi', group: 'labor', weight: 42 },
        { label: 'Toz / alçı / boya kalıntı temizleme kimyasalları', group: 'material', weight: 14 },
        { label: 'Endüstriyel vakum & aşındırıcı ekipman', group: 'material', weight: 12 },
        { label: 'Cam & seramik ince temizlik malzemesi', group: 'material', weight: 8 },
        { label: 'Koruyucu ekipman & sarf', group: 'material', weight: 6 },
        { label: 'Hafriyat / atık tahliye lojistiği', group: 'operation', weight: 10 },
        { label: 'Ulaşım & saha operasyon bedeli', group: 'operation', weight: 8 },
      ],
    },
    'İnşaat Sonrası Villa Temizliği': {
      staff: 5, duration: '2 gün', target: 17500,
      items: [
        { label: 'Villa inşaat sonrası uzman ekip (5 kişi)', group: 'labor', weight: 40 },
        { label: 'Ağır kir / alçı / boya kimyasal seti', group: 'material', weight: 12 },
        { label: 'Endüstriyel ekipman & buhar sistemi', group: 'material', weight: 12 },
        { label: 'Cam / cephe / zemin özel malzemeler', group: 'material', weight: 10 },
        { label: 'Atık tahliye & konteyner lojistiği', group: 'operation', weight: 10 },
        { label: 'Ulaşım & çok gün saha operasyonu', group: 'operation', weight: 10 },
        { label: 'Final kalite denetimi & teslim', group: 'operation', weight: 6 },
      ],
    },
    'İnşaat Sonrası Site Geneli Temizliği': {
      staff: 8, duration: '3+ gün', target: 32000,
      items: [
        { label: 'Site geneli profesyonel ekip', group: 'labor', weight: 42 },
        { label: 'Ortak alan & daire kimyasal stok', group: 'material', weight: 12 },
        { label: 'Endüstriyel ekipman filosu amortismanı', group: 'material', weight: 12 },
        { label: 'Atık yönetimi & tahliye hizmeti', group: 'operation', weight: 12 },
        { label: 'Saha lojistiği & ulaşım', group: 'operation', weight: 10 },
        { label: 'Proje koordinasyon & denetim', group: 'operation', weight: 12 },
      ],
    },
    'Tadilat Sonrası İnce Temizlik': {
      staff: 2, duration: '4-6 saat', target: 5200,
      items: [
        { label: 'İnce temizlik uzman personeli', group: 'labor', weight: 45 },
        { label: 'Hassas yüzey & boya leke kimyasalları', group: 'material', weight: 16 },
        { label: 'Detay temizlik ekipmanı', group: 'material', weight: 12 },
        { label: 'Cam & armatür parlatma malzemesi', group: 'material', weight: 8 },
        { label: 'Ulaşım & operasyon bedeli', group: 'operation', weight: 12 },
        { label: 'Final kontrol & teslim', group: 'operation', weight: 7 },
      ],
    },
    'Ofis / Kurumsal Temizlik': {
      staff: 3, duration: '4-6 saat', target: 6400,
      items: [
        { label: 'Kurumsal ofis temizlik ekibi', group: 'labor', weight: 48 },
        { label: 'Ofis hijyen kimyasal seti', group: 'material', weight: 12 },
        { label: 'Masa / elektronik yüzey malzemeleri', group: 'material', weight: 8 },
        { label: 'Zemin & cam bakım malzemesi', group: 'material', weight: 8 },
        { label: 'Ekipman amortisman payı', group: 'material', weight: 7 },
        { label: 'Ulaşım & mesai dışı operasyon', group: 'operation', weight: 12 },
        { label: 'Kurumsal kalite raporlama', group: 'operation', weight: 5 },
      ],
    },
    'Plaza / Bina Ortak Alan Temizliği': {
      staff: 4, duration: 'Tam gün (8 saat)', target: 9800,
      items: [
        { label: 'Ortak alan temizlik ekibi', group: 'labor', weight: 46 },
        { label: 'Lobi / asansör / koridor kimyasalları', group: 'material', weight: 14 },
        { label: 'Zemin bakım & cilalama malzemesi', group: 'material', weight: 12 },
        { label: 'Endüstriyel ekipman kullanımı', group: 'material', weight: 10 },
        { label: 'Ulaşım & bina içi lojistik', group: 'operation', weight: 10 },
        { label: 'Saha denetim & raporlama', group: 'operation', weight: 8 },
      ],
    },
    'Mağaza / AVM Temizliği': {
      staff: 3, duration: '4-6 saat', target: 7200,
      items: [
        { label: 'Mağaza / AVM temizlik ekibi', group: 'labor', weight: 46 },
        { label: 'Vitrin & zemin özel bakım malzemeleri', group: 'material', weight: 16 },
        { label: 'Yoğun trafik alan kimyasal seti', group: 'material', weight: 12 },
        { label: 'Ekipman amortismanı', group: 'material', weight: 8 },
        { label: 'Mesai dışı ulaşım & operasyon', group: 'operation', weight: 12 },
        { label: 'Kalite kontrol', group: 'operation', weight: 6 },
      ],
    },
    'Depo / Fabrika Temizliği': {
      staff: 5, duration: 'Tam gün (8 saat)', target: 14000,
      items: [
        { label: 'Endüstriyel alan temizlik ekibi', group: 'labor', weight: 44 },
        { label: 'Ağır kir & yağ çözücü kimyasallar', group: 'material', weight: 16 },
        { label: 'Endüstriyel süpürme / yıkama ekipmanı', group: 'material', weight: 14 },
        { label: 'İş güvenliği ekipmanı payı', group: 'special', weight: 8 },
        { label: 'Ulaşım & saha lojistiği', group: 'operation', weight: 10 },
        { label: 'Proje operasyon & denetim', group: 'operation', weight: 8 },
      ],
    },
    'Restoran / Mutfak Derin Temizliği': {
      staff: 3, duration: 'Tam gün (8 saat)', target: 7800,
      items: [
        { label: 'Mutfak derin temizlik uzman ekibi', group: 'labor', weight: 44 },
        { label: 'Yağ çözücü & hijyen kimyasal seti', group: 'material', weight: 18 },
        { label: 'Davluğaz / ekipman özel malzemeleri', group: 'material', weight: 12 },
        { label: 'Özel mutfak ekipman kullanımı', group: 'material', weight: 8 },
        { label: 'Ulaşım & operasyon', group: 'operation', weight: 10 },
        { label: 'Hijyen denetim & teslim', group: 'operation', weight: 8 },
      ],
    },
    'Halı & Koltuk Yıkama': {
      staff: 2, duration: '4-6 saat', target: 4200,
      items: [
        { label: 'Halı & koltuk yıkama uzmanı', group: 'labor', weight: 40 },
        { label: 'Kumaş tipi özel yıkama kimyasalları', group: 'material', weight: 18 },
        { label: 'Enjeksiyon / ekstraksiyon makinesi kullanımı', group: 'material', weight: 20 },
        { label: 'Kuruma hızlandırıcı & koruyucu', group: 'material', weight: 8 },
        { label: 'Ulaşım & ekipman lojistiği', group: 'operation', weight: 14 },
      ],
    },
    'Cam & Cephe Silme': {
      staff: 3, duration: 'Tam gün (8 saat)', target: 12500,
      items: [
        { label: 'Yüksekte çalışma uzman personeli', group: 'labor', weight: 28 },
        { label: 'Endüstriyel cam temizlik kimyasalları', group: 'material', weight: 10 },
        { label: 'Teleskopik / platform ekipman kullanımı', group: 'material', weight: 12 },
        { label: 'Vinç / platform kiralama bedeli', group: 'special', weight: 28 },
        { label: 'Emniyet ekipmanı & sigorta payı', group: 'special', weight: 8 },
        { label: 'Araç & yakıt (ekip transferi)', group: 'operation', weight: 8 },
        { label: 'Saha güvenlik koordinasyonu', group: 'operation', weight: 6 },
      ],
    },
    'Zemin Cilalama / Parlatma': {
      staff: 2, duration: '4-6 saat', target: 5500,
      items: [
        { label: 'Zemin cilalama uzman personeli', group: 'labor', weight: 38 },
        { label: 'Cila / parlatma kimyasal seti', group: 'material', weight: 20 },
        { label: 'Disk / pad & makine amortismanı', group: 'material', weight: 22 },
        { label: 'Ulaşım & operasyon', group: 'operation', weight: 12 },
        { label: 'Final parlatma kontrolü', group: 'operation', weight: 8 },
      ],
    },
    'Klima & Havalandırma Temizliği': {
      staff: 2, duration: '4-6 saat', target: 4800,
      items: [
        { label: 'Klima / HVAC temizlik teknisyeni', group: 'labor', weight: 42 },
        { label: 'Antibakteriyel temizlik kimyasalları', group: 'material', weight: 16 },
        { label: 'Özel klima yıkama ekipmanı', group: 'material', weight: 20 },
        { label: 'Filtre / ünite bakımı sarf malzemesi', group: 'material', weight: 8 },
        { label: 'Ulaşım & operasyon', group: 'operation', weight: 14 },
      ],
    },
    'Dezenfeksiyon & Sterilizasyon Hizmeti': {
      staff: 2, duration: '2-3 saat', target: 3900,
      items: [
        { label: 'Dezenfeksiyon uzman personeli', group: 'labor', weight: 40 },
        { label: 'TSE uyumlu dezenfektan kimyasallar', group: 'material', weight: 22 },
        { label: 'ULV / sisleme ekipman kullanımı', group: 'material', weight: 18 },
        { label: 'Koruyucu ekipman seti', group: 'special', weight: 8 },
        { label: 'Ulaşım & operasyon', group: 'operation', weight: 12 },
      ],
    },
    'Taşınma Öncesi Temizlik': {
      staff: 2, duration: '4-6 saat', target: 4500,
      items: [
        { label: 'Taşınma öncesi detay temizlik ekibi', group: 'labor', weight: 48 },
        { label: 'Dolap içi & yüzey kimyasal seti', group: 'material', weight: 14 },
        { label: 'Zemin & cam bakım malzemesi', group: 'material', weight: 12 },
        { label: 'Ekipman amortismanı', group: 'material', weight: 8 },
        { label: 'Ulaşım & operasyon', group: 'operation', weight: 18 },
      ],
    },
    'Taşınma Sonrası Temizlik': {
      staff: 2, duration: '4-6 saat', target: 4800,
      items: [
        { label: 'Taşınma sonrası detay temizlik ekibi', group: 'labor', weight: 46 },
        { label: 'İlk kullanım hijyen kimyasal seti', group: 'material', weight: 14 },
        { label: 'Mutfak / banyo / dolap malzemeleri', group: 'material', weight: 14 },
        { label: 'Ekipman amortismanı', group: 'material', weight: 8 },
        { label: 'Ulaşım & operasyon', group: 'operation', weight: 12 },
        { label: 'Teslim öncesi kalite kontrol', group: 'operation', weight: 6 },
      ],
    },
    'Etkinlik / Organizasyon Sonrası Temizlik': {
      staff: 4, duration: '4-6 saat', target: 8600,
      items: [
        { label: 'Etkinlik sonrası hızlı temizlik ekibi', group: 'labor', weight: 48 },
        { label: 'Yoğun kir & leke kimyasal seti', group: 'material', weight: 14 },
        { label: 'Atık toplama malzemeleri', group: 'material', weight: 10 },
        { label: 'Ekipman amortismanı', group: 'material', weight: 8 },
        { label: 'Acil lojistik & ulaşım', group: 'operation', weight: 14 },
        { label: 'Saha koordinasyon', group: 'operation', weight: 6 },
      ],
    },
    'Haftalık Periyodik Bakım Temizliği': {
      staff: 2, duration: '2-3 saat', target: 3200,
      items: [
        { label: 'Haftalık ziyaret personeli (2 kişi)', group: 'labor', weight: 52 },
        { label: 'Periyodik bakım kimyasal seti', group: 'material', weight: 12 },
        { label: 'Sarf malzeme & mikrofiber', group: 'material', weight: 8 },
        { label: 'Ekipman amortisman payı', group: 'material', weight: 8 },
        { label: 'Düzenli ziyaret ulaşım bedeli', group: 'operation', weight: 14 },
        { label: 'Rota planlama & takip', group: 'operation', weight: 6 },
      ],
    },
    'Aylık Periyodik Bakım Temizliği': {
      staff: 2, duration: '4-6 saat', target: 4500,
      items: [
        { label: 'Aylık derin bakım personeli (2 kişi)', group: 'labor', weight: 50 },
        { label: 'Aylık bakım kimyasal seti', group: 'material', weight: 14 },
        { label: 'Zemin & yüzey bakım malzemesi', group: 'material', weight: 10 },
        { label: 'Ekipman amortisman payı', group: 'material', weight: 8 },
        { label: 'Ziyaret ulaşım bedeli', group: 'operation', weight: 12 },
        { label: 'Planlama & kalite takibi', group: 'operation', weight: 6 },
      ],
    },
    'Yangın / Su Hasarı Sonrası Temizlik': {
      staff: 4, duration: '2 gün', target: 16000,
      items: [
        { label: 'Hasar sonrası restorasyon ekibi', group: 'labor', weight: 36 },
        { label: 'Küf / is / su hasarı özel kimyasallar', group: 'material', weight: 16 },
        { label: 'Endüstriyel kurutma & vakum ekipmanı', group: 'material', weight: 16 },
        { label: 'Atık tahliye & bertaraf', group: 'special', weight: 12 },
        { label: 'Ulaşım & acil operasyon', group: 'operation', weight: 12 },
        { label: 'Hasar alanı güvenlik & denetim', group: 'operation', weight: 8 },
      ],
    },
    'Acil / Aynı Gün Temizlik Hizmeti': {
      staff: 2, duration: '2-3 saat', target: 5200,
      items: [
        { label: 'Acil müdahale ekibi (aynı gün)', group: 'labor', weight: 42 },
        { label: 'Acil temizlik kimyasal seti', group: 'material', weight: 12 },
        { label: 'Hızlı ekipman hazırlık payı', group: 'material', weight: 10 },
        { label: 'Aynı gün öncelikli sevk ücreti', group: 'special', weight: 18 },
        { label: 'Acil ulaşım & yakıt', group: 'operation', weight: 12 },
        { label: 'Operasyon koordinasyon', group: 'operation', weight: 6 },
      ],
    },
  },

  /** Periyodik anlaşma için ek kalem önerileri (mevcut setin üzerine) */
  periodicExtras: [
    { label: 'Periyodik anlaşma planlama & takip bedeli', group: 'operation', weight: 6 },
    { label: 'Sabit ekipman rezervasyon payı', group: 'material', weight: 5 },
  ],

  getPreset(serviceName) {
    return this.presets[serviceName] || null;
  },

  buildLineItems(serviceName, options = {}) {
    const preset = this.getPreset(serviceName);
    const target = options.target ?? preset?.target ?? this.DEFAULT_TARGET;
    const staff = options.staff ?? preset?.staff ?? 2;
    let items = preset ? preset.items.map(i => ({ ...i })) : [
      { label: 'Uzman işçilik bedeli', group: 'labor', weight: 55 },
      { label: 'Ekipman & malzeme gideri', group: 'material', weight: 25 },
      { label: 'Ulaşım & operasyon bedeli', group: 'operation', weight: 20 },
    ];

    if (options.periodic) {
      items = items.concat(this.periodicExtras.map(i => ({ ...i })));
    }

    // Personel sayısına göre işçilik ağırlığını hafif ölçekle
    const staffFactor = Math.max(0.75, Math.min(1.6, staff / (preset?.staff || 2)));
    items = items.map(i => {
      if (i.group === 'labor') return { ...i, weight: i.weight * staffFactor };
      return i;
    });

    const totalWeight = items.reduce((s, i) => s + i.weight, 0) || 1;
    let allocated = 0;
    const result = items.map((i, idx) => {
      let amount;
      if (idx === items.length - 1) {
        amount = Math.max(0, Math.round(target - allocated));
      } else {
        amount = Math.round((target * i.weight) / totalWeight);
        allocated += amount;
      }
      return {
        id: 'li-' + Date.now() + '-' + idx + '-' + Math.random().toString(36).slice(2, 6),
        label: i.label,
        amount,
        group: i.group || 'operation',
      };
    });
    return result;
  },

  redistributeToTarget(lineItems, target) {
    const current = lineItems.reduce((s, i) => s + (parseFloat(i.amount) || 0), 0);
    if (current <= 0 || !target || target <= 0) return lineItems;
    let allocated = 0;
    return lineItems.map((item, idx) => {
      let amount;
      if (idx === lineItems.length - 1) {
        amount = Math.max(0, Math.round(target - allocated));
      } else {
        amount = Math.round((target * (parseFloat(item.amount) || 0)) / current);
        allocated += amount;
      }
      return { ...item, amount };
    });
  },

  fromLegacy(labor, material, operation) {
    const items = [];
    if (labor > 0) items.push({ id: 'li-leg-labor', label: 'Uzman İşçilik Bedeli', amount: labor, group: 'labor' });
    if (material > 0) items.push({ id: 'li-leg-mat', label: 'Ekipman & Malzeme Gideri', amount: material, group: 'material' });
    if (operation > 0) items.push({ id: 'li-leg-op', label: 'Ulaşım & Operasyon Bedeli', amount: operation, group: 'operation' });
    if (!items.length) {
      return this.buildLineItems('2+1 Detaylı Ev Temizliği');
    }
    return items;
  },
};
