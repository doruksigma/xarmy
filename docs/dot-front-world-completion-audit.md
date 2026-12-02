# 1936 Dünya Seferi — kapsam tamamlama denetimi

Bu sürüm mevcut `/games/dot-front/world` ve `/games/dot-front/world/online` oyunlarını geliştirir. Önceki taktik özelliklerin kullanım ayrıntıları `dot-front-world-tactics.md`, 60 Hz çizim düzeni `dot-front-world-mobile-performance.md` içindedir. Bu belge son denetimde bulunan eksikleri, düzeltmeleri ve yeni doğrulamayı kaydeder.

## Korunan kapsam

Üstten görünüşlü 2D Canvas, Next.js ve TypeScript kullanılır. Tek dünya başlangıcı 1936'dır; 92 ülke seçilebilir. Yeni dönem, 3D, para, malzeme, vergi, fabrika, satın alma veya harcanabilir insan gücü eklenmez. Eski kayıtların inert ekonomi alanları yalnız uyumluluk amacıyla kalır. Mevcut dört birlik rolü yeterli olduğundan yeni tür veya hava olayı eklenmez. Klasik motor, diğer oyunlar, atlas ve bağımlılıklar değiştirilmez.

## Gereksinimlerin uygulanması

| Alan | Çalışan davranış ve son denetimin katkısı |
| --- | --- |
| Otomatik takviye | Şehir türü seçilir; 60 simülasyon saniyesinde ücretsiz takviye hazırlanır. Mevcut ülke topçu/uçak aralıkları, kapasite ve adil bekleme sırası korunur. Barışta da üretim vardır. Duraklatma tüm sayaçları durdurur. |
| Taktik ikmal ve kuşatma | Dost kara, ittifak ve yönlü geçiş bağlantıları kullanılır. Yeni savaş ve geçiş değişimleri aynı arazi üzerinde kuşatmayı yeniden değerlendirir. Asıl ikmal şehrinin kaybı, kopmuş bölgeyi yanlışlıkla korumaz. Kuşatılan askerler silinir; toprak ve şehirler kuşatan tarafa geçer. |
| Yapay zekâ | Başkent/şehir savunması, yedekler, arka topçu, zayıf hedef, geri çekilme ve kuşatma kararları korunur. Üstün görünür garnizona hazırlıksız saldırı yerine yakın kuvvetlerin güvenli ayrı konumlarda toplanması eklendi. Uzak ordular yerel saldırı gücü sayılmaz; takviye ulaşınca karar değişir. Zorluk stat bonusu vermez. |
| Ordu grupları | İsim, renk, tek üyelik, beş emir, açık çizgi, harekât oku ve manuel askıya alma çalışır. Otomatik gruplar gerçek düşman sınırlarını paylaşır; deniz/kapalı tarafsız kara yüzünden ulaşılamayan cepheye gönderilmez. Küçük hareketlerde sürekli yeniden emir verilmez. Gizli düşman konumları hedef rezervasyonunu etkilemez. |
| Savaş dengesi | Hafif alan kontrolü, araziye bağlı zırhlı, kırılgan uzun menzilli topçu ve sınırlı uçak desteği korunur. Topçu tek atışta beş tam orduyu yok etmez; uçak en fazla iki kara hedefini vurur. Tecrübe avantajı %15, mevzi koruması %25 ile sınırlıdır. Moral dinlenerek düzelir; kayıp askerler geri gelmez. |
| Diplomasi | İttifak, saldırmazlık, yönlü askerî geçiş, ateşkes, barış ve ittifaktan ayrılma gerçek hareket/görüş/ikmal/savaş kurallarını değiştirir. Bot gerekçeli kabul/ret verir. Online insan oyuncu teklifine kendisi yanıt verir. İttifak savunma savaşı mevcut saldırmazlık yükümlülüklerine uyar. Eski kayıtta ateşkesle birlikte kalmış savaş, saldırı ve işgal emirleri temizlenir; süre dolunca eski savaş canlanmaz. |
| Savaş sisi | Başlangıçta seçilir; AI, hedefleme, ana harita, mini harita, beyaz toplamlar ve cephe kartları aynı görüşü kullanır. Kendi gerçek şehir kaybı/ele geçirme ve kuşatma olayları sis altında da gösterilir; ilgisiz gizli olaylar açığa çıkarılmaz. Eski kayıtlardaki taraf bilgisi olmayan olaylardan bilgi uydurulmaz. |
| Harita ve arayüz | Siyasi/askerî/ikmal/arazi katmanları korunur. Üstte ülke, asker/kayıp, şehir, tarih, hız ve duraklatma vardır. Harita kontrollerden önce gelir. Diplomasi kapalı başlayabilir. Seçili grubun gücü, morali, deneyimi, mevzisi ve manuel emir sayısı görünür. Ele geçirme gerçek oransal halka; kendi ikmalsiz orduları uyarı ile gösterilir. Uzak görünümde gerçek cephe kesimlerinin yerel sayıları okunur. |
| Kayıt ve online | Eski sürüm-1 kayıtlar varsayılanlarla yüklenir. Yeni olay tarafları doğrulanır, IndexedDB ve online pakette korunur. Grup/çizgi/emir/anlaşma ve üretim tercihleri mevcut yetki kontrolleriyle eşitlenir. Sonuç sayaçları gerçek olaylardan gelir. |
| Performans | 600 ordu sınırı ve adım başına dört otomatik plan bütçesi değişmez. Sınır çizimi ve grup yönetimi aynı önbellekli geometriyi kullanır. Normal işgalde yalnız değişen hücreler ve komşuları güncellenir; diplomasi değişimi atlası yeniden taramaz. Sabit simülasyon adımları ve 60 Hz hedefli ara konum çizimi korunur. |

## Dosyalar

- `world/ai.ts`, `army-groups.ts`, yeni `fronts.ts`: kararlar, kuvvet toplama, ortak gerçek cephe geometrisi ve dağılım.
- `logistics.ts`, `pockets.ts`, yeni `supply-anchors.ts`: tek ikmal tanımı, kara bağlantısı, kuşatma geçersizleştirmesi.
- `render.ts`, yeni `front-labels.ts`, `army-total-labels.ts`: gerçek ilerleme halkası, ikmal uyarısı, yerel cephe ve savaş toplamları.
- `client.tsx`, `strategy-panels.tsx`, `copy.ts`, `world.module.css`: harita önceliği, üst kontroller, seçili grup bilgileri ve mobil kullanım.
- `engine.ts`, `types.ts`, `storage.ts`, `treaties.ts`, yeni `visible-events.ts`: olay tarafları, kayıt uyumu, eski ateşkes temizliği ve sis altında doğru geçmiş.
- Aynı klasördeki ilgili testler: gerçek motor, kayıt, online kodlama, diplomasi, bağlantı, çizim ve arayüz regresyonları.

## Doğrulama ve yayın

751 oyun testi ve 67 oda/depolama testi geçti: toplam **818 başarılı test**, sıfır başarısızlık. TypeScript kontrolü ve Next.js üretim derlemesi (lint dahil) başarılıdır. Oyun paketi klasik motor regresyonlarını da içerir.

Üretim derlemesinde **16/16 gerçek Chromium akışı** geçti; yakalanmamış sayfa hatası yoktur. 834 piksel tablet, 390 piksel dikey telefon ve 844 piksel yatay telefon benzetimlerinde üst HUD, grup adı/rengi ve beş emri, çizgi çizme/iki parmakla iptal, hareket eden tek birliği seçme, manuel askıya alma, mevzilenme, duraklatma, kayıt yükleme, sisin Canvas/mini harita/panel denetimi, seçili şehirde topçu üretimi, bot ve insan diplomatik teklifleri, zafer/yenilgi, grup sınırı ve birleştirme kontrol edildi. İki gerçek oda katılımcısında host hız ayarı, grup emirleri, 26 ordunun ortak harekât ekseni, konuk yenileme, duraklatıp sürdürme ve teslim olma doğrulandı. Tarayıcı turunun bulduğu kapalı diplomasiye rağmen tablette kalan boş sütun CSS önceliği düzeltilerek giderildi. Sonrasında gerçek Avrupa haritasında şehir yoğunluğunun cephe kartlarını tamamen gizlediği bulundu; şehirler için ağırlıklı esnek yerleşim eklendi. Bu son çizim değişikliğinden sonra tam oyun testi ve üretim derlemesi tekrar geçti. Yeni derlemede üç ek gerçek tarayıcı kontrolü, 390/834 pikselde cephe kartlarının büyük toplamlar ve mini haritayla çakışmadığını, sis altında yalnız görülen düşmanı saydığını ve sis kapalı pozitif kontrolünü doğruladı. Önceki 16 kontrolün arayüz/emir/kayıt kodu bu son değişiklikte değiştirilmedi.

### Güncel performans ölçümü

Yerel üretim Chromium'unda 834 × 1112 dokunmatik görünüm, cihaz piksel oranı 2 / Canvas oranı 1, **764 × 712 Canvas**, 1× oyun hızı ve etkin ses kullanıldı. Stres kaydı 600 ordu, 24 grup, dört savaş ve iki anlaşmayla başladı; her ölçüm altı saniyedir. Savaş gerçekten ilerledi, atışlar ve kayıplar oluştu. Dört normal CPU örneğinde sayfa/console hatası ve yatay taşma yoktur. Bunlar fiziksel cihaz ölçümleri değildir.

| Koşul | Ölçülen çizim FPS |
| --- | ---: |
| Normal CPU, yakın görünüm, sis kapalı | 59,57 |
| Normal CPU, grup görünümü, sis kapalı | 59,41 |
| Normal CPU, yakın görünüm, sis açık | 59,42 |
| Normal CPU, grup görünümü, sis açık | 58,63 |
| CPU 2× yavaşlatılmış, yakın görünüm, sis açık | 43,64 |
| CPU 4× yavaşlatılmış, yakın görünüm, sis açık | 14,67 |

**Ağır CPU stresinde sabit 60 FPS sağlanmıyor.** Bu en yavaş örnekte P95 çizim aralığı 123,3 ms, simülasyon ilerlemesi gerçek zamanın yaklaşık 0,98'i oldu. Fiziksel telefon/tablet, Safari, uzun maç ve 2×/3× hızda aynı FPS iddiası yoktur. Önceki sürümden farklı Canvas boyutu ve yakınlık kullanıldığı için yüzdesel performans kazanımı iddiası yapılmaz.

Aynı 600 orduluk gerçek motor örneğinin 100 sıcak simülasyon adımı ortalaması sis kapalı 4,98 ms, sis açık 4,49 ms oldu. Her iki durumda 387 atış, 556 kalan ordu ve adım başına en fazla dört otomatik yol/uçuş planı doğrulandı. Yeni sınır indeksi testinde tek hücre işgali en fazla 32 raster okumasıyla tam yeniden hesaplamayla aynı sonucu verdi; diplomasi değişimi sıfır raster okuması kullandı.

```sh
npm run test:dot-front
npm run test:dot-front-online
npm exec tsc -- --noEmit --incremental false
npm run build
npm start -- --hostname 127.0.0.1 --port 3100
```

Mevcut Next.js uygulaması ve oda API'leri birlikte, mevcut GitHub/Vercel akışından yayımlanır; yalnız oyun klasörünü statik sunucuya kopyalamak yeterli değildir. Fiziksel tablet/telefon ve Safari testi bu Cloud ortamındaki Chromium benzetimiyle eşdeğer değildir. 60 FPS hedeftir; her cihazda garanti değildir. Deniz taşıması ve online ev sahibi devri eklenmemiştir; mevcut iki saatlik oda ve paket boyutu sınırları korunur.
