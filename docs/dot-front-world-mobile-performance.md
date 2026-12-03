# 1936 Dünya Seferi — mobil akıcılık güncellemesi

Bu belge önceki 60 FPS sürümünün tarihsel ölçümleridir. Güncel 120 FPS çizim hedefi, ülke başına 600 ordu sınırı ve büyük ordu karşılaştırmaları için [güncel performans raporuna](dot-front-world-performance.md) bakın.

Kapsam `/games/dot-front/world` ve `/games/dot-front/world/online` ile sınırlıdır. Klasik oyun motoru ve diğer oyunlar değiştirilmez. 2D Canvas, 1936 senaryosu, ekonomisiz üretim ve 600 ordu sınırı korunur.

## Çizim ve mobil kullanım

- Önceki 30 FPS çizim sınırı kaldırılır. Çizim, ekranın yenileme zamanına bağlı olarak 60 FPS hedefler; 120 Hz ekranlarda gereksiz çift çizim yapılmaz.
- Savaş simülasyonu saniyede 10 sabit adım kullanmaya devam eder. Aradaki karelerde birliklerin bilinen konumları arasında yalnızca görsel geçiş yapılır. Üretim, can, hareket emirleri, kayıt ve online durum değiştirilmez.
- Online konuk, alınmış iki durum arasında güncellemelerin geliş sıklığına uygun geçiş yapar; henüz alınmamış hareketi tahmin etmez. Duraklatma, geri alma, yeni doğum ve görüşe yeni giren birlikler için konumlar sıfırlanır.
- Birliğe dokunma ve seçim kutusu ekranda çizilen konumu kullanır. Aynı dokunma olayındaki birleştirilmiş hareket örnekleri için ekran ölçüsü tekrar tekrar okunmaz.
- Dokunmatik cihazlarda Canvas piksel oranı 1 ile sınırlı kalır. Giriş metinleri ve düğmeler mobil kullanım için büyütülür.
- Ekran boyutu her karede ölçülmez. Ekran döndürme, pencere/Canvas boyut değişimi ve görünür sekmeye dönüş önbelleği yeniler; dokunmatik giriş güncel konumu ayrıca kontrol eder.
- Harita katmanlarının mevcut önbellekleri korunur. Hareketli birlikler, moral/can göstergeleri, grup etiketleri ve efektler canlı çizilir. Savaş sisinin yenilenme sıklığı azaltılmaz.

## Hesaplama ve hata düzeltmeleri

- Yapay zekâ yalnızca karar zamanı gelen birlikleri inceler; bir karar turundaki şehir tehlikesi ve uçak hedef kümeleri ortak hesaplanır.
- Grup planı zamanı gelmedikçe hedef rezervasyonları oluşturulmaz. Değişmeyen grup listeleri her adımda yeniden ayrılmaz.
- Grup ve yapay zekâ planlayıcılarının önceliği üç saniyelik bloklarla dönüşür. Başarısız grup yolları aynı botun karar sırasını sürekli tüketmez; ortak sınır adım başına dört plan olarak kalır.
- Dost ülke bağlantıları yalnızca ittifak/geçiş gerektiğinde hesaplanır. İkmal, şehir ve diplomasi değişimlerinde hemen yenilenir.
- Etkin olmayan veya ekran dışındaki şehirler için her çizim karesinde ele geçirme görüş sorgusu yapılmaz.
- Ulaşılamayan manuel hareket/harekât emri mevcut geçerli emri ve grup görevini bozmaz. Karma seçimde yalnızca emri kabul eden birliklerin grup otomasyonu askıya alınır.
- Çizilen harekât ekseni geçerliyken geniş formasyonun kapalı yan hedefleri mevcut bekleme/yeniden deneme davranışını korur. Bu, 600 orduluk kayıt ve online aktarım uyumunu korur.
- Birlik yeni savunma yerine zaten ulaşmışsa eski otomatik yürüyüş emri onu yeniden uzağa götürmez.
- Online ev sahibi duraklatmadan veya hızı değiştirmeden önce son emirlerini kaydeder. Uzak oyuncudan gelen değişikliklerde yetkili oda durumuna geri dönme korunur.
- Moral sınırlarında farklı zaman adımlarının tutarlılığı ve uçaklara karşı ateşte yanlış kara arazisi cezası düzeltilir.

## Doğrulama

Yerel üretim derlemesinde Chromium, 834 × 1112 dokunmatik benzetimi, cihaz piksel oranı 2 / oyun Canvas oranı 1 kullanıldı. Sahne 600 ordu, 24 grup, dört savaş, iki anlaşma ve etkin sesle başlatıldı. Ölçüm başlangıcında savaş kayıplarıyla 571 ordu vardı; altı saniyelik ölçümler boyunca simülasyon ilerledi. Bunlar fiziksel tablet veya Safari ölçümleri değildir.

| Koşul | Ölçülen çizim FPS |
| --- | ---: |
| Normal CPU, yakın görünüm, sis kapalı | 59,1 |
| Normal CPU, grup görünümü, sis kapalı | 59,4 |
| Normal CPU, yakın görünüm, sis açık | 59,0 |
| Normal CPU, grup görünümü, sis açık | 59,6 |
| CPU 2× yavaşlatılmış, yakın görünüm, sis açık | 36,7 |
| CPU 4× yavaşlatılmış, yakın görünüm, sis açık | 13,6 |

60 FPS bir çizim hedefidir; ağır savaşlarda ve yavaş cihazlarda sabit 60 FPS garanti edilmez. Yavaşlatılmış stres testlerinde uzun kareler devam eder. Fiziksel telefon/tablet ve Safari testi yapılmadı. Denenen ek Canvas kopyalama önbelleği net bir kazanım göstermediği için sürümden çıkarıldı; daha küçük ve basit çizim akışı korundu.

707 oyun testi, 67 oda/depolama testi, TypeScript kontrolü ve Next.js üretim derlemesi geçti. Sürümün tarayıcı ve canlı yayın kontrolleri ayrıca teslim raporunda kaydedilir.

Önceki sürümün diğer sınırları korunur: toplam 600 ordu dolunca takviyeler sırada bekler; denizden birlik taşıma yoktur; online odalar iki saatliktir ve ev sahibi devri yapılmaz. Aşırı büyük veya doğrulanamayan online durumda sessiz veri kaybı yerine maç duraklar.

```sh
npm run test:dot-front
npm run test:dot-front-online
npm exec tsc -- --noEmit --incremental false
npm run build
```
