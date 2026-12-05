# 1936 savaş ilanlarında komşuluk

Yeni savaş gerekçeleri ve ilanları güncel kontrol edilen topraklara göre kara veya yakın deniz komşuluğu gerektirir. Umman–Bulgaristan eşleşmesi reddedilir; Almanya–Polonya kara, Almanya–İngiltere deniz komşusudur. Koloniler de kontrol edilen topraklara dahildir; bu nedenle atlas İngiltere–Fransa arasında koloniler üzerinden kara komşuluğu içerir.

Deniz ölçütü, iki kıyı arasında yalnız su hücrelerinden geçen en fazla 12 harita birimlik yoldur. Aynı okyanusta olmak veya üçüncü ülkenin karası üzerinden kısa görünmek yeterli değildir. Ortak kara sınırı gerçek hücre kenarı gerektirir; çapraz köşe teması sayılmaz.

Bu zorunluluk aylık yapay zekâ seçimine, oyuncunun gerekçe ve ilanına, online emir uygulamasına ve müttefik savunmasına katılıma bağlanmıştır. Yabancı birlik bulunması ve askerî geçiş izni uzak savaşa istisna oluşturmaz. Aylık en fazla 10 çift kuralı sürer; yeterli komşu çift bulunmazsa daha az savaş başlar.

Komşuluk fetihlerle değişir ve ilan anında yeniden kontrol edilir. Eski kayıtlar ve hazır gerekçeler yüklenebilir; uzak hedefe ilan düğmesi açıklamayla kapalıdır. Önceden başlamış savaşlar yalnız komşuluk değiştiği için kendiliğinden silinmez. Diplomasi panelinde barışçıl teklifler kullanılabilir.

`world/war-neighbors.ts` sınırlı, ortak tamponlu kıyı araması ve güncel sahiplik önbelleği kullanır. Kısa bağlantı kanıtları yeniden doğrulanır; açık diplomasi paneli her toprak değişiminde aynı olumlu ilişki için bütün dünyayı taramaz. Yeni kayıt alanı veya ağ mesajı türü gerekmez.

## Doğrulama

- `npm run test:dot-front`: 913/913 başarılı.
- `npm run test:dot-front-online`: 68/68 başarılı, 15.000 ordulu eşitleme dahil.
- `npm run build` ve `node node_modules/typescript/bin/tsc --noEmit`: başarılı.
- Dünya klasörünün ESLint kontrolü ve `git diff --check`: temiz.
- Üretim derlemesinde Chromium ile 390 px dokunmatik emülasyon ve 1440 px fare görünümünde 12/12 kontrol başarılı. Umman–Bulgaristan engeli, kara/deniz seçenekleri, eski hazır gerekçenin yüklenmesi ve 30 simülasyon saniyesinden sonra gerçek savaş ilanı doğrulandı. Sayfa/worker hatası ve yatay taşma görülmedi. Fiziksel tablet ve Safari denenmedi.

Bu ortamda ilk tam komşuluk hesabı yaklaşık 51 ms; farklı toprak sürümlerindeki 1.000 geçerli olumlu bağlantı kontrolü toplam 0,56 ms sürdü. Bunlar fiziksel cihaz veya FPS garantisi değildir.
