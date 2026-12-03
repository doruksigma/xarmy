# 1936 Dünya Seferi — büyük ordu ve yüksek yenileme hızı

Bu güncelleme `/games/dot-front/world` ve `/games/dot-front/world/online` içindir. Klasik oyun, diğer oyunlar, savaş kuralları ve kayıt biçimi değiştirilmez. Her ülkenin 600 ordu sınırı ve ele geçirilenler dahil her uygun şehrin 60 oyun saniyesinde takviye vermesi korunur.

## Yapılan değişiklikler

- Canvas çizimi ekranın sunduğu kareleri kullanarak en fazla 120 FPS hedefler. 60 Hz ekranlarda 60 kare fırsatı kullanılır; 144 Hz ekranlarda çizim 120 ile sınırlanır. Simülasyon saniyede 10 sabit adım olarak kalır. Çizim hızının değişmesi üretimi veya savaşı hızlandırmaz.
- Görüş kurallarından geçmiş birlikler, yalnızca sunum için uzamsal olarak indekslenir. Kameranın dışındaki binlerce birliğin görsel ara konumu her karede yeniden hesaplanmaz. Bütün birlikler simülasyonda, mini haritada ve ilgili toplam sayılarda kalır.
- Aynı 2D birlik simgesi küçük, piksel oranına uygun Canvas yüzeylerinden tekrar kullanılır. Önbellek en fazla 512 simge tutar ve oyun kapanınca temizlenir. Can, moral, seçim, kuşatma ve yön göstergeleri canlı kalır.
- Mini harita, ülke toplamları ve cephe etiketleri değişmeyen görünürlük listesini tekrar kullanır. Savaş sisi, ülke değişimi, kamera hareketi ve yeni online durumlar ilgili önbellekleri yeniler.
- İkmal ve görüş hesapları yalnızca aynı senkron simülasyon aşaması içinde paylaşılır. Hareket ve sahiplik değişimlerinden sonra yeniden hesaplanır; eski düşman bilgisi saklanmaz.
- Saldırılarda aynı ülkenin görebildiği düşmanlar ortak konum indeksinden sorgulanır. Sessiz adımlardaki bütün ordu listesini kopyalama ve ele geçirme alanlarındaki geçici nesne üretimi azaltılır.
- Yapay zekâda yalnızca en iyi hedef gerektiğinde bütün hedefler sıralanmaz. Yakın birlik sorguları küçük/dolu gruplarda doğrusal tarama, büyük/dağınık gruplarda konum indeksi kullanır. Cephe dağıtımı gereksiz geçici konum nesneleri oluşturmaz.
- Manuel emirler, çok cepheli saldırı/savunma, grup görevleri ve mevcut adım başına dört yol planı bütçesi korunur.

## Karşılaştırmalı tarayıcı ölçümü

Önceki sürüm: `c793203ee55d70e57a9314665c7db212cb09c0c8`. Aynı dondurulmuş kayıtlar, aynı başlangıç zamanı ve başlangıçtaki başkent kamerası kullanıldı. Kayıtların SHA-256 değerleri karşılaştırıldı. Ölçümler başka derleme/test çalışmazken alındı.

Ortam: headless Chromium, 834 × 1112 dokunmatik benzetimi, DPR 2 / Canvas oranı 1, 764 × 712 oyun alanı, CPU yavaşlatması yok, 1× oyun hızı, zor yapay zekâ, açık savaş sisi ve ses. Her sahne yaklaşık altı saniye gerçek `requestAnimationFrame` ve gerçek Canvas çizimleriyle ölçüldü. Bu bir fiziksel tablet veya 120 Hz donanım testi değildir.

| Başlangıçtaki dünya ordusu | Önce çizim FPS | Sonra çizim FPS | Artış | Sonra oyun saniyesi / gerçek saniye |
| --- | ---: | ---: | ---: | ---: |
| 1.910 | 50,90 | 53,58 | %5,3 | 0,982 |
| 5.249 | 27,71 | 41,59 | %50,1 | 0,982 |
| 15.000 | 4,89 | 10,83 | %121,4 | 0,952 |

Bu sonuçlar sabit FPS garantisi değildir. Özellikle 15.000 orduluk stres sahnesi hâlâ akıcı değildir; yeni sürümde bu kısa ölçümde 315 ms'ye ulaşan ana iş parçacığı duraklaması görülmüştür. Ortalama iyileşme her tekil karenin daha hızlı olduğu anlamına gelmez. 120 FPS için ekranın yenileme hızı, tarayıcı ve işlemci de yeterli olmalıdır. Fiziksel telefon/tablet, Safari ve gerçek 120 Hz ekran ölçümü yapılmadı.

Ölçüm aracının eski `scale` alanı son iç içe Canvas dönüşümünü kaydediyordu; simge çizimindeki değişiklik bu alanı etkiler. Bu alan kamera ölçeği karşılaştırması olarak kullanılmadı. Her iki ölçümde sabit başkent kamerası ve 12× yakınlaşma korundu.

## Doğrulama

- `npm run test:dot-front`: **806 / 806** geçti.
- `npm run test:dot-front-online`: **68 / 68** geçti (11 + 26 + 31).
- `node node_modules/typescript/bin/tsc --noEmit`: geçti.
- `npm run build`: geçti.
- Değişen 19 TypeScript dosyasında ESLint ve `git diff --check`: geçti.
- 60, 120 ve 144 Hz zamanlamaları otomatik test edildi. 120 Hz çizimde simülasyon/şehir üretim zamanı değişmiyor ve tek animasyon döngüsü çalışıyor.
- Görünüm dışındaki 15.000 birlik için 120 ara karede gereksiz konum okuması yapılmadığı, kamera geçişleri, çizim sırası ve görüş değişimleri test edildi.
- 5.249 ve 15.000 orduluk kayıtların önceki/yeni simülasyonları 1., 20. ve 60. adımlarda tüm oyun durumu ve atış olaylarıyla birebir eşleşti. Yapay zekâ değişiklikleri ayrıca 600, 5.249 ve 15.000 orduda 81. adıma kadar karşılaştırıldı.
- Oyun testleri hareket/emir, üretim, kuşatma, sahiplik, diplomasi, kayıt yükleme ve online eşitlemeyi kapsar. Kare hızı veya yük azaltmak için birlik silinmez, üretim durdurulmaz ve savaş zamanı değiştirilmez.

Kaynak değişiklikleri yalnızca `app/games/dot-front/world/` ve bu performans belgelerindedir. Next.js üretim çıktısı mevcut Git/Vercel yayın akışıyla yayımlanır.
