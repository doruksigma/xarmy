# 1936 Dünya Seferi — taktik yönetim

Bu güncelleme mevcut `/games/dot-front/world` ve `/games/dot-front/world/online` yollarını geliştirir. Harita, birlikler ve efektler üstten görünüşlü 2D Canvas çizimidir. Tek senaryo 1936'dır. Para, malzeme, gelir, satın alma, fabrika veya harcanabilir insan gücü yoktur. Klasik haritaların motoru ve diğer oyunlar değiştirilmedi.

## Ordu grupları

Birlikleri seçip **Ordu grupları** panelini açın; isim ve renk vererek grup kurun. Bir ülke en fazla 12, bir maç toplam 24 grup barındırır. Bir ordu yalnız bir gruba aittir. **Seçilenleri gruba ekle** mevcut üyeleri korur; başka gruptan seçilenleri taşır.

- **Savunma hattı çiz:** Birlikleri çizdiğiniz savunma hattındaki ayrı, geçilebilir konumlara yerleştirir.
- **Gruba ilerleme çiz:** Çizdiğiniz bölüme doğru ilerlemeyi ve birliklerin ayrı mevzilere dağılımını yönetir.
- **Konumu koru:** Grubun yürüyüşünü durdurur.
- **Geri çekil:** Yakındaki daha güvenli kendi şehirlerine çekilir.
- **Yedekte bekle:** Birlikleri güvenli geri bölgede toplar.

Çizilmemiş savunma grupları ulaşılabilir gerçek düşman sınırlarını bulur ve bu cephe bölümlerini diğer gruplarla paylaşır. Deniz veya izinsiz tarafsız kara üzerinden ulaşılamayan cepheler seçilmez. Emirler küçük konum değişimlerinde yeniden yol hesaplatılmaz; güncellemeler aralıklıdır. Topçular arkada konumlanır. Tek birliğe hareket veya harekât oku emri vermek o birliğin grup otomasyonunu askıya alır; diğer üyeler görevine devam eder. **Grup emrini sürdür** ile yeniden gruba uyabilir. Harekât oku ve savunma hattı ayrı çizim kipleridir; ikinci parmakla kaydırma/yakınlaştırma çizimi iptal eder.

## Yapay zekâ

Kolay, Normal ve Zor seçenekleri tepki aralığını, savunma rezervini, hedef çeşitliliğini ve risk değerlendirmesini değiştirir. Hiçbir zorluk üretim, can, hız veya hasar bonusu almaz.

Botlar başkent ve tehdit altındaki şehirler için savunma ayırır; kalan kuvvetleri birden fazla uygun hedefe dağıtır. Topçu bataryalarını korur, aşırı baskı veya düşük moral/ikmalde geri çekilme arar. Normal ve Zor seviyeleri uygun, görünür bir kuşatma açıklığına küçük kuvvetler yönlendirebilir. Aylık yeni savaş seçimi komşuluk, mevcut cepheler, başkent tehlikesi ve görülen kuvvet dengesini kullanır; uygun hedef yoksa on savaş başlatmaya zorlanmaz. Bir ay 120 simülasyon saniyesidir.

## Üretim ve ikmal

Şehir panelinden otomatik, hafif, zırhlı, topçu veya uçak seçilebilir. Şehirler her 60 simülasyon saniyesinde seçilen türü hazırlar; tür değişimi mevcut süreyi korur. Ülke başına otomatik topçu 60, uçak 10 saniye aralıklarını korur. Sayaç dolduğunda yetersiz kapasite nedeniyle hazır üretim kaybolmaz; sırada bekler. Ele geçirilen şehir eski sahibinin üretim ilerlemesini ve tür seçimini devretmez.

Her ülke ayrı 600 yaşayan ordu hakkına sahiptir; diğer ülkelerin üretimi bu hakkı tüketmez. Bütün sahip olunan ve ele geçirilen şehirler 60 saniyede bir ordu çıkarır. Eski şehir başına 5 puanlık üretim bütçesi kaldırılmıştır. Ülke sınırında hazır şehirler bekler ve kendi orduları azalınca sırayla devam eder. Otomatik destek şehirlerin sıradaki dalgası için gereken yerleri tüketmez.

Bağlantı ikmali, başlangıçtaki ulusal/sömürge dayanaklarına dost kara üzerinden ulaşmaktır. İttifak veya askerî geçiş izni bu bağlantıda kullanılabilir. Deniz tek başına kara bağlantısı oluşturmaz; ada ve sömürgelerin kendi başlangıç dayanakları korunur. Bağlantısı kesik şehir kendi kontrolündeki yerel kara üzerinde ordu üretmeye devam eder; yeni garnizon ikmal kaynağı oluşturmaz ve ikmalsizlik/kuşatma kurallarına uyar. Otomatik ülke desteği için bağlı bir arka üs gerekir. Stok veya taşınabilir kaynak yoktur. **İkmal** harita katmanı bağlantıları gösterir.

## Dört birlik rolü

Mevcut dört tür korunur; ek türler veya dönemler eklenmez.

| Tür | Rol ve sınır |
| --- | --- |
| Hafif | Hızlı hareket, şehir ele geçirme ve alan kontrolü |
| Zırhlı | Açık alanda güçlü; orman, dağ ve bataklıkta daha yavaş ve daha düşük hasar |
| Topçu | 22 can, 14 menzil; 12 saniyede bir en fazla 5 kara hedefine 18 temel hasar. Tam güçlü orduları tek salvoda yok etmez; korunmalıdır. |
| Uçak | Araziyi aşar, bombardımanda en fazla 2 kara hedefine vurur. Uçuşta canı azalır; tek başına şehir veya toprak ele geçirmez. |

Deneyim 0–100 arasında kalır ve hasarı en fazla %15 artırır. Moral de 0–100'dür; hasar, uzun çatışma ve ikmalsizlikten etkilenir. Düşük moral ateş gücünü azaltır. Güvenli ve ikmalli bölgede dinlenmek yalnız morali toparlar; can veya asker sayısı yenilenmez.

**Kara birliklerini mevzile** emri hareketsiz birliklere 20 saniyede en fazla %25 hasar azaltma sağlar. Hareket bu avantajı sıfırlar. Yeni grup hareket emri mevzilenme niyetini iptal eder. Bütün süreler aynı simülasyon saatine bağlıdır; duraklatma ve sekme gizlenmesi bunları da durdurur.

## Diplomasi

- **İttifak:** Dost geçişi ve ortak görüş sağlar. Bir müttefike yeni saldırı yapılınca saldırganla kara veya yakın deniz komşuluğu olan yaşayan doğrudan müttefikleri, mevcut saldırmazlık yükümlülüklerine uyarak savunmasına katılır. Uzak bir ittifak yeni uzak savaş ilanına yol açmaz.
- **Saldırmazlık:** 120 saniye boyunca karşılıklı savaş gerekçesini ve ilanını engeller.
- **Askerî geçiş:** Tek yönlüdür; teklif edilen ülke istekte bulunan ülkeye geçiş verir. Geçiş düşmanlık veya toprak ele geçirme hakkı değildir.
- **Ateşkes:** Çatışmayı bitirir ve 120 saniyelik koruma sağlar. Süre dolunca kendiliğinden savaş başlamaz.
- **Barış:** Mevcut çatışmayı bitirir, mevcut toprakları korur ve 120 saniyelik saldırmazlık ekler.
- **İttifaktan ayrılma:** İttifakın ortak görüş ve geçiş haklarını sona erdirir.

Botlar teklifi askerî durum, ortak düşman ve sınır ilişkilerine göre gerekçeli kabul veya reddeder. Online insan oyuncuya gelen teklif 120 saniye bekler; yalnız alıcı kabul veya reddedebilir. Barış eski saldırı ve geçersiz işgal emirlerini temizler. Geçiş izni bitince içerideki birlikler kendi/dost toprağa çekilebilir; eski emirle tarafsız ülkenin içine yürümeyi sürdüremez.

## Görüş ve harita

Savaş sisi sefer kurulurken seçilir; varsayılan kapalıdır. Online odada başlangıç ayarlarını yalnız ev sahibi, maç başlamadan değiştirebilir. Dost ve müttefik birlikler ile kendi/müttefik şehirler görüş sağlar. Görüş dışına çıkan yabancı orduların güncel konumu, canı ve emri çizilmez; son görülen konum işareti kullanılmaz. Botların hedef ve diplomatik kuvvet değerlendirmeleri aynı görüş filtresini kullanır.

Siyasi şehir sahipliği kamuya açıktır. Sis açıkken düşman beyaz toplamı yalnız görülen orduları içerir ve **(görülen)** diye belirtilir; barıştayken eski davranışa uygun biçimde beyaz toplamlar gizlidir. Yabancı üretim panelleri ve gizli birlikleri açığa çıkaran dünya toplamı gizlenir. Mini harita, çatışma efektleri ve yakalama çubukları da görüşe uyar.

Siyasi, askerî, ikmal ve arazi katmanları bulunur. Diplomasi ve grup panelleri kapatılarak haritaya yer açılabilir. Masaüstü ve dokunmatik girişler mevcut Pointer Events sistemiyle çalışır.

## Kayıt, sonuç ve online

Eski sürüm-1 sefer kayıtları açılır. Eksik yeni alanlar normal zorluk, kapalı sis, sıfır deneyim/mevzi, tam moral ve boş grup/anlaşma listeleri gibi uygun varsayılanlar kullanır. Yeni alanlar bozuksa kayıt sessizce değiştirilmez; mevcut kayıt hatası akışı kullanılır. Seçili şehir türü eski beş elemanlı şehir kodlamasının isteğe bağlı altıncı alanıyla taşınır. Online komutlarda ülke, grup, şehir ve teklif sahipliği doğrulanır.

Online aktarımda tekrarlanan harekât eksenleri kayıpsız ortaklaştırılır; birliğe özel yol, şerit, ilerleme ve sayaçlar korunur. Eski, ekseni her emirde saklayan paketler de okunur. Yeni paketler ayrı dizi kopyalarıyla açılır; bir ordunun çizgisini değiştirmek diğerini değiştirmez. Eski bir yetkili duruma geri dönüldüğünde onda bulunmayan iyimser grup/anlaşma alanları temizlenir.

Sonuç ekranındaki süre, alınan/kaybedilen şehirler, asker kayıpları ve başarılı kuşatmalar gerçek simülasyon olaylarından hesaplanır. Yeni şehir/kuşatma sayaçları eski kayıtlarda geçmişi tahmin etmez; bu sürümle devam edilen andan itibaren sayar. Başkent düşmesi, %70 toprak kaybı ve biten savaşların temizlenmesi korunur.

## Çalıştırma

```sh
npm run test:dot-front
npm run test:dot-front-online
npm exec tsc -- --noEmit --incremental false
npm run build
npm start -- --hostname 127.0.0.1 --port 3100
```

Dağıtım mevcut Next.js/Vercel akışındadır; ayrı oyun sunucusu veya yeni bağımlılık gerekmez. Dünya Seferi mevcut oda servisinden yararlanır, maç simülasyonu ev sahibinin tarayıcısında hesaplanır.

## Dosya kapsamı

- `app/games/dot-front/world/ai.ts`, `army-groups.ts`: ülke kararları ve ordu gruplarının emirleri.
- `combat.ts`, `logistics.ts`, `treaties.ts`, `visibility.ts`: savaş dengesi, ikmal, anlaşmalar ve ortak görüş kuralları.
- `engine.ts`, `tactical-state.ts`, `commands.ts`, `storage.ts`: simülasyon bağlantıları, sahiplik doğrulaması ve eski kayıt uyumluluğu.
- `client.tsx`, `strategy-panels.tsx`, `battle.ts`, `input.ts`, `render.ts`, `copy.ts`, `world.module.css`: 2D harita, dokunmatik kontroller ve Türkçe paneller.
- Aynı klasördeki `online-*` dosyaları, `lib/dot-front-world-room.ts` ve Dünya odası API'si: ayar ve emir eşitlemesi.
- İlgili `*.test.ts` dosyaları: gerçek motor, kayıt, çizim, kontrol ve oda regresyonları.

Harita atlası, klasik oyun motoru, diğer oyunlar ve paket bağımlılıkları değiştirilmedi. Mevcut Next.js projesi bütün olarak derlenip yayımlanır; yalnız oyun klasörünü statik sunucuya kopyalamak online oda API'sini yayımlamaz.

## Ölçülen performans ve sınırlar

Aşağıdaki sayılar ilk taktik sürümün tarihsel ölçümleridir. Son denetimin kapsamı ve doğrulaması `dot-front-world-completion-audit.md`, aradaki 60 Hz çizim güncellemesi `dot-front-world-mobile-performance.md` içindedir.

Şehir güvenliği sıralamasında aynı tehdit puanını tekrar hesaplamak kaldırıldı. İkmal sorguları, değişmeyen bağlantı sonuçlarını yeniden kullanır; şehir, anlaşma, savaş ve toprak değişimleri geciktirilmez. Gerçek 600 birlikli motor örneğinde sis açık ortalama simülasyon adımı **9,51 ms → 4,75 ms** oldu. Önce ve sonra 367 atış, 229 otomatik yol/uçuş planı, 24 grup ve 558 kalan birlik aynıydı. Otomatik yol bütçesi adım başına en fazla dört olarak kaldı.

Yerel üretim Chromium'unda 834 × 1112 dokunmatik görünüm, 534 × 712 Canvas, açık ses, 1× oyun hızı ve **4× CPU yavaşlatma** kullanıldı. Stres kaydı 600 ordu, 24 grup, dört savaş ve iki anlaşmayla başladı. Aynı geniş kamerada sis kapalı **13,70 → 20,35 FPS**, sis açık **12,96 → 17,33 FPS** ölçüldü. Yakın görünümde moral/mevzi çizimleri doğrulandı; son sürüm sis kapalı 21,03 FPS, sis açık 12,95 FPS verdi. Oyun saati yaklaşık 0,98× gerçek zamanda ilerledi. Önceki yakın kamera ölçeği farklı olduğu için yakın görünümde yüzde iyileşme iddiası yoktur.

**Yoğun ve yakın sisli savaş, bu ağır CPU stresinde 30 FPS'ye ulaşmıyor.** Altı saniyelik yerel örnekler fiziksel tablet, Safari, uzun maç veya 2×/3× hız garantisi değildir. Ordu sınırı yükseltilmedi; birlikler performans amacıyla silinmedi ve görüş doğruluğu azaltılmadı.

Son üretim derlemesindeki aynı yakın, sisli 600 birlik/24 grup örneği CPU yavaşlatması olmadan **29,95 FPS** verdi; uzun ana iş parçacığı görevi, sayfa hatası veya yatay taşma görülmedi. Bu yalnız kullanılan Cloud bilgisayarını tanımlar; ağır 4× CPU testindeki sınırı ve gerçek cihaz testi gereğini ortadan kaldırmaz.

Gerçek oda testinde 600 planlı ordu, 24 grubun 32 noktalı çizgileri, tüm moral/tecrübe/mevzi alanları, 512 anlaşma ve 64 teklif kayıpsız eşitlendi. Ortak eksen kodlamasıyla paket 391.538 bayt, kaçışlı sunucu yazımı ve ayrılmış ek pay birlikte 914.557 bayt oldu; mevcut 1 MiB sınırına sığdı. Çok parçalı arazi veya aşırı uzun bağımsız yollar mevcut güvenlik sınırını aşarsa kayıt sessizce kırpılmaz; hata ve geri alma yolu korunur.

## Doğrulama kapsamı

Son oyun test turu **673/673** geçti. Klasik oyun regresyonları da bu sayıya dahildir. Testler gerçek hareket, dar geçit, kuşatma ve başkent teslimiyetini; şehir bağlantısı ve ücretsiz üretimi; grup üyeliği ve manuel emri; deneyim/moral/mevzi dengesini; anlaşma etkilerini; görüş ve harita çizimini; eski kayıtları, komut yetkilerini ve kayıpsız online paketleri kapsar.

Oda/depolama komutu da **67/67** geçti (11 + 26 + 30); iki komutun toplamı **740 başarılı test**, sıfır başarısızlıktır. Son `npm exec tsc -- --noEmit --incremental false` ve `npm run build` başarılıdır. Üretim derlemesinin lint kontrolü de geçti.

Yerel üretim tarayıcısında 834 piksel tablet ve 390 piksel telefon benzetimiyle 14 işlevsel akış geçti: dokunmatik hat çizme, iki parmakla çizimi iptal etme, tek orduya emir, grup adı/rengi, mevzilenme, duraklatma, Devam Et, görünmez düşmanın Canvas/mini haritada gizlenmesi, şehirde topçu seçip üretme, gerekçeli bot anlaşmaları, sonuç ekranları ve iki gerçek oda katılımcısının grup/anlaşma/kayıt/yeniden bağlanma akışları. Yakalanmamış JavaScript hatası görülmedi.

Son üretim derlemesinden sonra yedi ek tarayıcı kontrolü de geçti. Bunlar 390 pikselde grup sınırı uyarısını ve geçerli grup birleştirmeyi, etkin anlaşma düğmelerini, iki oyuncunun gerçek harekât çizimini ve 26 ordunun tek ortak eksenle aktarılmasını kapsar. Misafir sayfası duraklatılmış odada yenilenince bireysel rota noktaları ve ortak eksen aynen döndü. Teslim olma doğru galibiyet ve tamamlanmış oda durumunu gösterdi. Bu son turda da JavaScript hatası yoktu.

Fiziksel tablet, telefon ve Safari denenmedi; bu testler Chromium dokunmatik benzetimidir. Online maçlar mevcut ev sahibi simülasyonu modelini korur. Savaş sisi oyunun arayüz ve AI görüş kuralıdır; yetkili ev sahibinin tam durumunu gizleyen yeni bir hile önleme sunucusu eklenmedi.
