# 1936 — her şehirden takviye, ülke başına 600 ordu

3 Aralık 2026 kullanıcı düzeltmesi: **600 sınırı dünya toplamına değil, her ülkeye ayrı uygulanır.** Bütün başlangıç şehirleri ve ele geçirilen şehirler 60 oyun saniyesinde bir ayrı ordu çıkarır. Önceki dünya toplamı 600 sınırı 92 ülke arasında paylaşıldığı için gerçek yeni Almanya maçında yalnız iki şehirlik boşluk kalıyordu; bu sürüm o ortak engeli kaldırır.

## Oyun kuralı

- Her şehir kendi 60 saniyelik saatini kullanır. Şehrin seçilen türü ücretsiz üretilir; üretmek için savaş ilan etmek gerekmez.
- Ülkenin yaşayan hafif, zırhlı, topçu ve uçakları birlikte en fazla 600 olur. Bir başka ülkenin 600'e ulaşması veya kayıp vermesi bu sayacı değiştirmez.
- 600'e ulaşınca hazır şehirlerin ilerlemesi korunur. Kendi orduları azaldığında hazır şehirler sırayla yeni birlik çıkarır; beklerken sınırsız sayıda ordu biriktirilmez.
- Şehir ele geçirilince eski sahibinin üretimi sıfırlanır; yeni sahibi için 60 saniyelik hazırlık başlar. Şehrin yakınında kontrol edilen geçilebilir kara bulunmalıdır; uzak bir başka şehre ışınlanılmaz.
- Eski şehir başına beş puanlık sayısal üretim bütçesi şehirleri durdurmaz. Bağlantısı kesik veya yeni fethedilmiş şehir de yerel garnizon çıkarabilir.
- Taktik ikmal, moral ve kuşatma sistemi korunur. Yeni garnizon bir ikmal kaynağı yaratmaz; bağlantısız ordular bu kurallara tabi kalır.
- Otomatik ülke desteği (uçak 10, topçu 60 saniye) bağlı bir arka üs kullanır. Şehirlerin sıradaki dalgası için gereken ülke yerleri destek tarafından tüketilmez.
- Duraklatma bütün üretim saatlerini durdurur; oyun hızı aynı simülasyon süresini kullanır. İnsan, misafir ve yapay zekâ için aynı sınır ve üretim kuralı geçerlidir.

## Kayıt ve online oyun

Eski kayıtlar silinmez. Eski dünya toplamı 600'de beklemiş hazır şehirler, kendi ülkelerinde boş yer varsa devam eder. Ülke başına 600 doğrulaması motor, kayıt ve oda eşitlemesinde ortak sabiti kullanır. Yapısal dünya üst sınırı ülke sayısı × 600'dür; ülkelerin birbirinden yer çaldığı bir üretim kotası değildir.

Büyüyen seferlerde bütün birlikleri, yolları ve taktik alanları korumak için büyük online paketler kayıpsız olarak sıkıştırılır. Eski küçük paketler okunmaya devam eder. Bozuk veya teknik boyut sınırını aşan veri sessizce kırpılmaz; mevcut görünür hata ve geri yükleme davranışı korunur. Sıkıştırma yerel, küçük `fflate` kitaplığıyla yapılır; yeni oyun sunucusu veya ücretli hizmet eklenmez.

## Doğrulama komutları

```sh
npm run test:dot-front
npm run test:dot-front-online
npm exec tsc -- --noEmit --incremental false
npm run build
```

Sayfalar `/games/dot-front/world` ve `/games/dot-front/world/online` olarak kalır. Klasik Dot Front ve diğer oyunların motorları değiştirilmez. Önceki raporlardaki 600 dünya toplamı ve o sürüme ait performans sayıları tarihsel ölçümlerdir; bu sürümün kuralını temsil etmez.

## Doğrulanan davranışlar

- **768/768 oyun testi, 68/68 online testi**, TypeScript kontrolü ve Next.js üretim derlemesi geçti.
- Gerçek ve dolu başlangıç dünyasında 60. ve 120. saniyede **909/909 şehir** üretim yapar. Almanya'nın 35, Sovyetler Birliği'nin 76 şehri; insan, bot ve online misafir senaryolarında ayrı ayrı kontrol edilir.
- Eski dünya toplamı 600'de bekleyen kayıt yüklenince uygun 909 şehir gerçekten yeni oyun varlıkları oluşturur. Herhangi bir ülke 600'ü aşmaz; başka ülkelerin kaybı dolu oyuncu ülkesine yeni yer açmaz.
- Gerçek ele geçirme üretimi sıfırlar. Kıyıdaki bağlantısız ele geçirilen şehir yerel garnizon çıkarır; garnizonun ikmalsiz olduğu ve ancak gerçek geçiş bağlantısıyla ikmal aldığı doğrulanır.
- 15.000 ordu, ortak harekât eksenleri, gerçek yüksek hassasiyetli yollar, moral/tecrübe/mevzi ve grup durumları kayıpsız kaydedilip oda üzerinden geri yüklenir. Fazla büyük komut kuyruğunda 413 hatası önceki durumu korur; duraklatma ve ayrılma çalışır.
- Üretim derlemesinde menüden başlatılan gerçek maçlar: 390 px dokunmatik Almanya'da **35/35**, 834 px Sovyetler Birliği'nde **76/76** şehir, 3× hızda ilk dakikada ayrı ordu çıkardı. Dünyanın diğer ülkeleri aktifti; toplam 357'den 1.910 orduya çıktı. Yabancı ordunun gerçek çatışmada ölmesi dolu Almanya'ya yer açmadı; Alman ordusunun ölmesi hazır şehirden tam bir yeni ordu çıkardı. Dört tarayıcı kontrolü geçti; hata ve yatay taşma yoktu. Bunlar Chromium emülasyonudur.

## Performans ve teknik sınırlar

Üretim dalgası için artımlı uzamsal doğum indeksi kullanılır; her yeni ordu bütün dünya listesini tekrar taramaz. 15.000 ordudan başlayan 909 şehirlik dalganın tüm durum/konum/ID eşitliği korunarak tek örnek Node adım süresi yaklaşık 738 ms'den 29 ms'ye düştü. Bu, genel kare hızı ölçümü değildir.

AI hedef seçiminde tekrarlanan sıralama ve mesafe hesapları azaltıldı. Gerçek 600/15.000 birlikli önce/sonra simülasyonlarında aynı durumlar ve atışlar elde edildi. Patlama hedefi sayımı da uzamsal kümelerle hızlandırıldı; hedef önceliği, eşitlik kuralları ve topçu/uçak kurban sınırı değişmedi.

Online durum 3 MiB, HTTP istek 3,5 MiB, yanıt 4 MiB, eski+yeni kaçışlı Redis işlemi 8 MiB ile sınırlıdır. Sıkıştırılmış birliklerin açılmış verisi ayrıca 32 MiB ile sınırlanır. Birlik veya yol atarak sınırı aşmış gibi davranılmaz.

Node'da 15.000 hareketli birlik örneği yaklaşık 1,47 MB paket oluşturdu; medyan kodlama 281 ms, çözme 141 ms ölçüldü. İlk dakika büyüklüğündeki 1.910 hareketli birlik örneğinde yaklaşık 64/21 ms görüldü. Büyük online seferlerde bu işler ana iş parçacığında hissedilir duraklama yaratabilir; **her cihazda ve her ordu sayısında 60 FPS garantisi yoktur**. Fiziksel tablet veya Safari testi yapılmadı.

Son üretim Chromium ölçümü, 834 × 1112 dokunmatik emülasyonu, DPR 2 / Canvas DPR 1, 1× hız, zor AI, sis, ses, 24 grup ve dört savaşla yapıldı. Başlangıçta 1.910 ordulu stres sahnesi altı saniyede **50,08 FPS** verdi (ölçümde 1.850→1.821 yaşayan ordu). Başlangıçta 15.000 ordulu yoğun stres sahnesi **6,08 FPS** verdi (14.549→14.260 yaşayan ordu); simülasyon yaklaşık 0,94× gerçek zamanda ilerledi. **Çok büyük savaşlarda önemli çizim/ana iş parçacığı performans sorunu sürüyor.** Bu sürüm üretim kuralını ve büyük durumların kayıpsız eşitlemesini düzeltir; 15.000 orduda akıcılık sağlandığı iddia edilmez.
