# 1936 Dünya Seferi — ayrı simülasyon ve yoğun sahne çizimi

Bu çalışma mevcut `/games/dot-front/world` ve `/games/dot-front/world/online` akışlarını geliştirir. Klasik oyun, diğer site oyunları, savaş kuralları, şehirlerin 60 oyun saniyesinde takviyesi ve ülke başına 600 ordu sınırı korunur. Önceki ölçümler [performans raporundadır](dot-front-world-performance.md).

## Uygulama

- Tek oyunculu maç ve online ev sahibi, sabit 0,1 saniyelik simülasyonu yerel Web Worker içinde yürütür. Ana iş parçacığı giriş, Canvas ve sesle ilgilenir; misafir ikinci bir simülasyon başlatmaz. Hesaplama için yeni sunucu veya hizmet kullanılmaz.
- Worker aynı motoru ve komut doğrulamasını kullanır. Tek istek işlenirken yeni bir simülasyon isteği gönderilmez; emirler, kayıt bariyerleri ve online paketleme sırayla işlenir. Simülasyon zamanı kare hızına bağlı değildir.
- Float64 sayısal durum ve değişen emir/yol/sahiplik verileri aktarılır. Ana iş parçacığındaki hayatta kalan varlık kimlikleri korunur. Bu taşıma biçimi mevcut kayıt veya online ağ biçiminin yerine geçmez.
- Görüş listesi, ikmal bilgileri ve üst panel özeti worker tarafından hesaplanır. Aynı noktadaki veya daha geniş bir görüş dairesinin tamamen içinde kalan gereksiz görüş kaynakları birleştirilir; görüş alanının birleşimi değişmez. Duran birlikler için ara konum/görüş kontrolü her karede tekrarlanmaz.
- Sahiplik rasteri doğrulanmış worker değişiklikleriyle güncellenir. Atlanan sürüm, yeni sahiplik dizisi veya renk katmanı değişimi güvenli tam taramaya döner.
- Yoğun görünümde duran kara birlikleri, duran uçaklar ve göstergeleri en fazla üç Canvas yüzeyinde tutulur. Toplam sınır 8 Mi piksel; kapanışta temizlenir. Değişen 128 piksellik bölgeler, kenarlarını aşan simgelerle birlikte yenilenir. Hareketli birlikler kendi kara/hava katmanındaki duran birliklerin üzerinde çizilir; bütün birlikler temsil edilir.
- Can, seçim, kuşatma, ikmal ve kritik moral değişiklikleri aynı çizimde görünür. 600'den fazla ekrandaki birlik olduğunda sıradan moral çubukları gizlenir; seçili birliklerin ayrıntıları, yaralıların canı ve kritik uyarılar korunur.
- Görünürlükten geçmiş görünüm listesi 2.400 birliği aşınca harita Canvas çözünürlüğü dokunmatik cihazda CSS boyutunun %75'ine, masaüstünde en fazla 1×'e düşer. Liste 1.800'ün altına indiğinde normal çözünürlük geri gelir. Bu eşik aralığı sürekli yeniden boyutlandırmayı engeller. HTML paneller, kamera/işaretçi koordinatları ve simülasyon değişmez; yoğun haritada bir miktar netlik karşılığında çizim yükü azalır.
- Duraklatma ve menüye çıkış, bekleyen emirleri kayda geçiren bariyeri bekler. Sekme gizlenince süre birikmez. Yeniden başlatma, rollback ve kapanış eski worker yanıtlarını reddeder. Worker hatasında son onaylanan durum kaydedilir ve oyun açıklamayla duraklatılır; kullanıcı standart hesaplamayla devam edebilir.

## Ölçüm ve doğrulama

Önceki yayın: `f7d417cf1ff6e669b43e6375bf54e088dc94962e`. Üretim derlemesi: `GS4XLHXmuX58vgxEBAAf2`. Aynı dondurulmuş kayıtlar, başkent kamerası, 12× yakınlaşma, 1× oyun hızı, zor yapay zekâ, açık savaş sisi ve ses kullanıldı. Her sahne yaklaşık altı saniye gerçek Chromium RAF/Canvas çizimiyle, başka derleme veya test çalışmadan ölçüldü.

Ortam: headless Chromium, 834 × 1112 dokunmatik benzetimi, DPR 2, 764 × 712 CSS oyun alanı, CPU yavaşlatması yok. Normal Canvas oranı 1; 15.000 orduluk sahnede otomatik yoğun görünüm oranı 0,75 (573 × 534 fiziksel piksel) devrede. Bu son satır çözünürlük karşılığında hız kazanımını da içerir.

| Başlangıç dünya ordusu | Önce FPS | Sonra FPS | Oyun saniyesi / gerçek saniye |
| --- | ---: | ---: | ---: |
| 1.910 | 53,58 | 59,89 | 0,982 |
| 5.249 | 41,59 | 58,54 | 0,981 |
| 15.000 | 10,83 | 56,07 | 0,979 |

**Bütün sahnelerde sabit 60 FPS sağlandığı iddia edilmez.** En ağır kısa test 56,07 FPS ortalamasında kaldı; en uzun RAF geri çağrısı 55,4 ms oldu. Oyun zamanı yavaşlatılmadı, birlik silinmedi veya üretim sınırı değiştirilmedi. Fiziksel tablet/telefon, Safari ve gerçek 120 Hz ekran testi yapılmadı. İkmal harita katmanının tamamının ilk açılış hesabı ana iş parçacığında kalır; ölçülen sahneler siyasi katmandadır.

Doğrulamalar:

- `npm run test:dot-front`: **853/853**. Hareket/emir, şehir sahipliği, kuşatma, bütün şehirlerin üretimi, diplomasi, kayıt ve worker/online yaşam döngüsü dahildir.
- `npm run test:dot-front-online`: **68/68** (11 + 26 + 31 sunucu testi).
- `npm run build`, son derlemeden sonra `tsc --noEmit`, değişen/yeni 22 TypeScript dosyasında ESLint ve `git diff --check`: başarılı.
- Gerçek Chromium worker ile tek oyunculu dokunmatik kontrol/kayıt/Devam Et: **10/10**; iki ayrı tarayıcı bağlamıyla gerçek oda sunucusu, misafir emirleri, worker paketlemesi, aynı durum ve iki tarafta yenileme: **6/6**. Bu akışlar son çözünürlük ayarından önceki build9 üzerinde; son build10 yoğun görünüm/picking değişikliği ayrıca kontrollü DOM testinde ve üç gerçek tarayıcı ölçümünde doğrulandı.
- 59,8 saniyelik gerçek worker kaydı 60 saniyeyi geçtiğinde 909 şehirden ordu sınırına takılmayan **880 şehrin tamamı** üretti; ele geçirilmiş şehir dahil. 600 sınırındaki ABD 599 olduğunda bekleyen kuyruktan tekrar 600 oldu.
- Yeniden başlatma eski workerı kapattı; kayıt bariyeri aynı UI turundaki emri de sakladı; Devam Et tam durumu süre ilerletmeden geri getirdi. Gerçek arka plan sekmesi görünürlüğü headless ortamda doğrulanmadı; kontrollü yaşam döngüsü testleri gizlenme/durma/geri dönüşü kapsar.
- Görüş sadeleştirmesi özgün sorguyla 15.000’den fazla noktada karşılaştırıldı; sınır/tanjant, ittifak sonu, şehir kaybı ve kaynak hareketi korundu.

Sabit girdilerin SHA-256 değerleri:

- 1910: `5cfb24074411576272343845a567b34a4195a62e3a257f9b08096c87e45f0155`
- 5249: `2f2aec7b565ab5687f78af183f74d0f653088328881e162924a4e64cc1ea0471`
- 15000: `1fa948afe052d96b353bb7b125bd1739c41beeb0d125d7b41ff645cc610dc1bb`

## Çalıştırma

```sh
npm run dev
npm run test:dot-front
npm run test:dot-front-online
npm run build
node node_modules/typescript/bin/tsc --noEmit
npm run start
```

TypeScript kontrolü Next derlemesiyle eşzamanlı çalıştırılmaz. Yayın mevcut Git/Vercel akışını kullanır; worker giriş dosyası ve bağımlı parçaları Next üretim çıktısının içindedir. Oyun ve worker parçaları yalnızca Dünya Seferi açıldığında yüklenir.
