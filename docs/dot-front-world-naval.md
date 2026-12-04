# 1936 Dünya Seferi: deniz nakliyatı ve uçak dengesi

Mevcut `/games/dot-front/world` ve `/games/dot-front/world/online` geliştirilmiştir. Klasik haritalar ve diğer oyunlar değiştirilmemiştir. Şehir başına 60 saniyelik üretim ve ülke başına 600 ordu sınırı korunur.

## Kullanım

Kara ordusunu seçip denizde bir hedef göster: bilgisayarda sağ tık, dokunmatik cihazda dokunma. Birlik önce ulaşabildiği en yakın sahip olunan kıyı şehrine, sonra kıyıya yürür; aynı birlik tekneye dönüşür. Ele geçirilen şehirler de kullanılabilir. Tekneye yeni bir deniz hedefi veya “Konumu koru” emri verilebilir.

Kendi, geçiş izni olan veya savaşta olunan ülkenin uygun kıyısına hareket emri çıkarma başlatır. Birlik karaya fiziksel olarak ulaştığında eski hafif/zırhlı/topçu türünü korur. Tarafsız kıyıya izinsiz çıkılamaz. Şehir simgesine dokunmak şehir panelini açar; panelde “Buraya gönder” kullanılır.

Tekneler ateş edemez, mevzilenemez, şehir veya toprak ele geçiremez. Kara kuşatması denizdeki tekneyi silmez. İkmal çıkış şehrinin sahipliğine ve bağlantısına bağlıdır. Binişten önce şehir kaybedilirse yolculuk durur; denizdeki birlik ışınlanmaz. Uçaklar tekneye dönüşmez. Otomatik kara cephe emirleri deniz yolculuğunu değiştirmez.

## Uçaklar

| Değer | Önce | Şimdi |
| --- | ---: | ---: |
| Tam can | 100 | 30 |
| Temel hasar | 24 | 6 |
| Atış aralığı | 8 sn | 16 sn |
| Menzil | 3,2 | 2,6 |
| Kara ateşinden alınan hasar çarpanı | 0,35 | 0,8 |

Bir bombardıman en fazla iki kara ordusunu vurur. Doğal uçuş ömrü korunur: saniyede 0,03 can, başka kayıp yokken yaklaşık 1.000 oyun saniyesi. Uçak destek üretimi yine 10 saniyedir. Eski uçakların kalan can oranı yalnızca bir kez yeni ölçeğe çevrilir. Tam güçlü uçak yine 10.000 kişilik oyun gücü olarak sayılır.

## Kayıt, eşitleme ve performans

Şehre yaklaşma, kıyıya yürüme, denizde seyir, çıkarma ve denizde bekleme ayrı nakliyat durumlarıdır. Kayıt, kompakt online paketler ve worker değişiklikleri bunları taşır. Geçersiz kıyı çiftleri ve uçak nakliyatı reddedilir. Online paket çözümleme kayıpsızdır; eski can ölçeği kayıt yükleme veya otorite başlatma aşamasında dönüştürülür.

Deniz yolları köşelerden karayı kesmez. A* bütçesini aşan uzun okyanus yolları sınırlı BFS kullanır. Yakın filo hedefleri, iki bağlantı segmenti de su üzerinde doğrulandığında ortak koridoru kullanır; gerçek hedef konumları korunur. Olumlu ve başarısız rota önbellekleri sınırlıdır.

Bu ortamda 600 Kiel ordusuna uzak deniz hedefi: 600/600 emir kabul edildi; ilk hesap 1.579 ms, sıcak önbellekle 20,7 ms. Sonraki 60 sabit adım ortalama 3,73 ms, p95 5,99 ms; ilk soğuk adım 82,75 ms. Hesaplama worker içindedir. Bu ölçümler gerçek tablet ölçümü veya bütün cihazlarda FPS garantisi değildir.

## Doğrulama

- `npm run test:dot-front`: 891/891 başarılı.
- `npm run test:dot-front-online`: 68/68 başarılı; 15.000 ordulu kayıt/eşitleme dahil.
- `npm run build`: başarılı.
- `node node_modules/typescript/bin/tsc --noEmit`: başarılı.
- Dünya klasörü ve değişen oda testi üzerinde ESLint; `git diff --check`: temiz.
- Üretim derlemesinde gerçek Chromium: 390 piksel dokunmatik emülasyon ve 1440 piksel fare görünümünde 12/12 kontrol başarılı. Biniş, tekne çizimi, denizde durma, IndexedDB kaydından devam, çıkarma ve uçakların ayrı uçuşu doğrulandı. Worker/sayfa hatası ve yatay taşma görülmedi. Fiziksel tablet ve Safari denenmedi.

Testler gerçek atlas üzerinde yolculuk, şehir ziyareti, çıkarma, ele geçirilmiş kıyı şehri, şehir kaybı, manuel emir, uçak istisnası, her nakliyat aşamasında kayıt/online/worker devamlılığı ve 600 farklı filo hedefinde arama sayısını kapsar.
