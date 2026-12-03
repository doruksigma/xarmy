# 1936 Dünya Seferi — şehir takviyesi ve 600 ordu sınırı

> Bu 2 Aralık raporu tarihseldir. Kullanıcı 3 Aralık'ta sınırı **ülke başına 600** olarak netleştirdi. Güncel kurallar için [ülke sınırı ve bütün şehirlerin üretimi](dot-front-world-country-cap.md) belgesine bakın.

İstenen kural: Her şehrin bağımsız 60 oyun saniyelik üretimi vardır. Dünya toplamı 600 orduya ulaşınca yeni ordu çıkmaz. Toplam azaldığında, hazır ve çıkış koşulları uygun şehirler otomatik devam eder. Sınır bütün ülkelerin hafif, zırhlı, topçu ve uçaklarını birlikte sayar; oyuncu başına 600 değildir.

## Düzeltilen hata

Şehir sayaçları zaten 60 saniyeye ulaşıyordu, fakat sıranın başındaki pahalı bir topçu veya zırhlı isteği kapasitesi yeten diğer şehirleri de bekletebiliyordu. Otomatik destek talepleri de hazır şehirlerin önüne geçebiliyordu.

Hazır şehir talepleri artık bütün ülkeler arasında otomatik ülke desteğinden önce değerlendirilir. Bir şehrin gerçek kapasitesi veya çıkış koşulu uygun değilse diğer uygun şehirler değerlendirilir; engellenen şehrin hazırlığı silinmez. Ülkeler ve şehirler arasında kayıtlı sıra korunur.

600'e ulaşıldığında hiçbir üretim sınırı aşmaz. Yer açıldığında hazır şehir varsa bir sonraki simülasyon adımında sıradan takviye çıkar. Hazır olmayan şehir kalan hazırlık süresini tamamlar. Beklerken bir şehir sınırsız ordu biriktirmez; bir hazır çıkışı tutar. Şehir ele geçirilince eski üretim sıfırlanır. Duraklatma sayaçları durdurur; hız ayarı simülasyon zamanını değiştirir.

Şehir panelinde tamamlanan hazırlık artık belirsiz bir “0 sn” yerine **“Hazır · çıkış bekleniyor”** olarak görünür. Hazırlık sürerken kalan süre, dünya sınırı doluyken bekleme nedeni açıklanır.

## Korunan kurallar

- Dünya sınırı 600 olarak kalır; performans sınırı yükseltilmez.
- Uçak için 10, topçu için 60 saniyelik ülke destek sayaçları korunur. Hazır şehirlerin çıkışını engelleyemezler; onlar da aynı sınır ve ikmal kurallarına uyar.
- Şehir üretim türü seçimi, kara ikmal bağlantısı, yerel doğum noktası ve gerçek destek kapasitesi korunur.
- Yeni ekonomi, insan gücü havuzu veya orduları sayısal olarak birleştirme eklenmez.
- Eski kayıt biçimi ve online komut/paket biçimi değişmez. Mevcut hazır kuyruklar yeni kuralla devam eder.
- Klasik oyun ve diğer site oyunları değiştirilmez.

1936 atlasında 909 şehir bulunduğundan, 600 dünya sınırı altında 909 şehrin aynı anda ayrı yeni ordular çıkarması mümkün değildir. Bu sürüm sınırın izin verdiği uygun şehirleri sırayla üretir; kalan hazır şehirleri sonraki boşluklar için korur.

## Dosyalar ve doğrulama

`world/engine.ts` üretim seçim sırasını; `copy.ts` ve `strategy-panels.tsx` açıklamaları ve şehir durumunu düzeltir. `production.test.ts`, `peace-production.test.ts` ve `strategy-panels.test.ts` sınır, boşluk açılması, bağımsız şehirler, barışta üretim, pahalı isteğin sırayı kilitlememesi ve doğru arayüz durumunu doğrular.

```sh
npm run test:dot-front
npm run test:dot-front-online
npm exec tsc -- --noEmit --incremental false
npm run build
```

Yayın mevcut Next.js/Vercel uygulamasıyla `/games/dot-front/world` ve `/games/dot-front/world/online` yollarına yapılır.

## 2 Aralık 2026 doğrulaması

- Oyun testleri: **756/756**; online testleri: **67/67** başarılı. İlk çalıştırmada eski topçu önceliğini bekleyen üç test yeni kuralla uyuşmadı; şehir önceliği, korunmuş destek kuyruğu ve boşlukta yeniden başlama beklentileriyle güncellendikten sonra tam paket yeniden geçti.
- TypeScript tür kontrolü ve Next.js üretim derlemesi başarılı. Değişen dosyalarda lint ve boşluk kontrolleri temiz.
- Yerel üretim sunucusunda Chromium, 390 px telefon ve 834 px tablet dokunmatik görünümü: yatay taşma ve tarayıcı hatası yok.
- 600 ordulu geçerli kayıtla, hazır şehir ve ulusal destek beklerken gerçek çatışma bir orduyu yok etti. Otomatik çıkan tek yeni birlik hazır şehrin seçilmiş zırhlısı oldu; toplam yine 600, bekleyen destek sayaçları dolu kaldı. Duraklatma sırasında şehir ve destek sayaçları ilerlemedi.
- Ayrı yeterli kapasite senaryosunda 35 hazır Alman şehrinin tamamından birer hafif birlik çıktı; toplam 357'den 392'ye yükseldi. Şehir sayaçları yeniden başladı.
- 600 orduyla başlayan, 24 grup ve 4 savaş içeren sahnede; savaş sisi açık, 834 px Chromium dokunmatik emülasyonu, CPU yavaşlatması olmadan 6 saniyelik ölçüm **59,41 çizim FPS** verdi. Çatışma kayıpları nedeniyle ölçüm aralığında 571–564 ordu kaldı; uzun görev kaydedilmedi. Bu sonuç her cihaz için 60 FPS garantisi değildir.
- Bunlar tarayıcı emülasyonu kontrolleridir; fiziksel telefon/tablet veya Safari testi değildir.
