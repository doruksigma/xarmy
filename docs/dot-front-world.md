# Dot Front · Dünya Cephesi 1936

Adres **`/games/dot-front/world`**. Dot Front menüsündeki dünya modu bağlantısından veya doğrudan bu adresten açılır; sayfayı yenilemek çalışır. Next.js / React / TypeScript içinde, yalnız bu rotada yüklenen istemci bileşeni ve HTML5 Canvas kullanılır. Sefer tek oyunculudur ve tarayıcıda hesaplanır. Mevcut [klasik bot ve oda kodlu Dot Front](dot-front.md), ana sayfa ve diğer oyunlar korunur.

## Harita ve kaynaklar

Harita **92 ülke/yönetim**, **909 şehir kaydı** ve **540 × 330 oyun birimi** içerir. Kontrol ve kara hareketi 0,5 birimlik hücrelerle, **1080 × 660 = 712.800 hücre** üzerinde hesaplanır. Ülke seçimi haritadan, arama alanından veya listeden yapılır; ülke adı, bayrağı ve başkenti gösterilir. Harita tamamıyla açıktır.

Bu görünüm **yaklaşık bir 1936 oyun uyarlamasıdır**. Güncel kıyı geometrisine tarihsel ülke, koloni ve bağlı yönetim atamaları uygulanmıştır; 909 şehir kaydı gerçek tarihsel il sınırları değildir. Başlangıçta bütün ülkelerin barışta olması da bir oyun kuralıdır. Ayrıntılı kapsam, kaynak ve lisanslar [WORLD-MAP-SOURCES.md](../public/dot-front/WORLD-MAP-SOURCES.md) dosyasında ve oyundaki **Harita kaynakları** bağlantısındadır.

Yerel `world-data.json`, depodaki Europa War atlasından ayrı bir dosya olarak üretilir. Europa War kaynakları ve çalışma zamanı değiştirilmez. Temel kıyı geometrisi kamu malı Natural Earth verisidir; kaynak bağlantıları ve SHA-256 bilgileri atıf dosyasında bulunur. Küçük devletler ve bazı ada şehirleri için yalnız birer asgari kontrol hücresi ayrılır; vektör ülke sınırları veya şehir koordinatları büyütülmez. Süveyş, Panama Kanal Bölgesi ve Cebelitarık gibi kontrol atamaları kaynak atlasına uygun korunur.

Deniz kara hareketine kapalıdır. **Bu sürümde deniz taşımacılığı veya çıkarma sistemi yoktur.** Kara birlikleri kıtalar arasında denizden yürüyemez; uçaklar denizi geçebilir fakat şehir veya toprak ele geçiremez. Dünya haritasındaki dağlar geçilebilirdir ve hareketi yavaşlatır; açık alan, şehir, orman, dağ, çöl ve bataklığın ayrı hareket maliyetleri vardır. Bu arazi kuralı klasik haritalardaki geçilemez dağlardan farklıdır.

## Başlangıç, takvim ve diplomasi

Sefer **1 Ocak 1936** tarihinde ve bütün ülkeler barıştayken başlar. Seçilen ülkenin başlangıç ordusu sahip olduğu şehir sayısına göre 3–25, diğer ülkelerinki 2–7 birlik arasında belirlenir; birlikler ülkenin gerçek kontrolündeki kara üzerinde, sınır boyunca oluşturulur. Hafif ve zırhlı ordular birlikte kullanılır. Tam güçlü her birlik noktası 10.000 kişilik oyun gücünü temsil eder; hasar aldıkça gösterilen toplam azalır.

Oyuncu bir hedef ülkeyi seçip **Savaş gerekçesi hazırla** düğmesine basar. Hazırlık **30 oyun saniyesi** sürer. Sayaç tamamlandığında savaş kendiliğinden başlamaz; **Savaş ilan et** düğmesine ayrıca basmak gerekir. Savaş ilişkisi oluşmadan tarafsız ülkeye ateş edilmez, toprağı veya şehri ele geçirilmez; kara yolları yalnız kendi ve savaşta olunan ülkelerin kontrol alanlarından geçebilir.

**Bir ay 120 oyun saniyesidir.** Takvim bu süreyi gerçek ay günlerine bölerek ilerletir. Her yeni ay, yaşayan ve aralarında henüz savaş bulunmayan ülkelerden **en fazla 10 ayrı savaş çifti** seçilir. Aynı ülke o ayın yeni savaş dalgasında ikinci bir çiftte kullanılamaz; 10 uygun çift bulunabiliyorsa **20 farklı ülke** katılır. Yeterli çift kalmamışsa sayı azalır. Komşuluk tercih edilir; seçimin rastgelelik durumu kaydedilir.

Otomatik aylık dalgada saldıran ülke oyuncunun ülkesi olamaz. Yapay zekâ oyuncuya savaş ilan edebilir; oyuncu adına gizlice bir savaş ilanı yapılmaz. Oyuncunun kendi başlattığı savaş yine hazırlık ve açık ilan gerektirir. Mevcut savaşlar sonraki ayda silinmez. Haberler paneli savaş ve şehir değişimlerini gösterir.

## Ordular, üretim ve bütçe

Dünya genelinde bütün ülkelerin toplamı için **600 yaşayan birlik sınırı** vardır; ülke başına 600 değildir. Her kontrol edilen şehir 5 ikmal sağlar. Hafif birlik 1, zırhlı 2, topçu ve uçak ayrı ayrı 3 ikmal kullanır. Üretim hem ülkenin ikmal kapasitesine hem dünya sınırına uyar. Hazır sayaç kapasite açılana kadar bekler; kaçırılan süre birden fazla toplu takviyeye dönüşmez.

**Oyuncu barışta da üretir.** Yapay zekâ ülkelerinin yeni birlik üretimi en az bir savaşa girdiklerinde etkinleşir. Barıştaki ülkelerin gelir ve mevcut birlik bakım hesapları devam eder. Böylece bütün taraflar daha ilk dakikada dünya birim sınırını doldurmaz.

| Üretim | Süre | Kapsam |
| --- | ---: | --- |
| Hafif/zırhlı ordu | 60 oyun saniyesi | Her etkin, sahip olunan şehir kendi sayacıyla |
| Topçu | 60 oyun saniyesi | Ülke başına bir |
| Uçak | 10 oyun saniyesi | Ülke başına bir |

Şehirlerin hafif/zırhlı türü atlas sırasına göre belirlenir; her beş şehirden biri zırhlı çıkarır. Destekler arka şehirden doğar. Barışta başkent veya uygun ilk şehir kullanılır; savaşta mümkünse düşmandan en az 8 birim uzaklıktaki, cepheye yakın güvenli şehir seçilir. Böyle bir şehir yoksa düşmandan en uzak sahip olunan şehir kullanılır. Şehrin hemen yakınında ülkenin kontrol ettiği kara kalmamışsa asker başka kıtaya taşınarak doğmaz; üretim bekler.

Temel birlik değerleri klasik Dot Front ile aynı `config.ts` dosyasından gelir:

- **Topçu:** 22 can, 14 birim menzil ve 24 saniye atış aralığı. Bir salvo, 3 birimlik patlama alanındaki en fazla beş geçerli düşman kara birliğini tamamen yok eder. Dostlar ve uçaklar etkilenmez. Otomatik hareketinde arka mevzi arar.
- **Uçak:** 100 can, 3,2 birim menzil ve 8 saniye atış aralığı. Otomatik bombardımanı 1,8 birimlik alanda en fazla üç düşman kara hedefine ayrı ayrı 24 hasar verir. Doğal kayıp saniyede 0,1 candır; başka hasar veya bütçe açığı yoksa yaklaşık 1.000 oyun saniyesi, yani 16 dakika 40 saniye dayanır. Hafif/zırhlı atışların uçaksavar hasarı normalin %35'idir.
- **Hafif/zırhlı ordular:** Şehir ele geçirmeyi yürütür; topçu ve uçak bu ele geçirme sayacını ilerletmez. Hafif, ağır ve topçu fiziksel kara işgali yapabilir; uçak araziyi boyamaz.

Her ülke **1.000 para** ile başlar. Kontrol edilen her şehir oyun saniyesi başına 1 para getirir. Birlik başına saniyelik bakım hafifte **0,18**, zırhlıda **0,35**, topçuda **2**, uçakta **3,5** paradır. Para sıfıra düşüp gelir gideri karşılayamazsa birlikler kademeli can kaybeder. Tamamen karşılanamayan bakımda azami canın saniyede %0,5'i kaybedilir; kısmi gelir bu kaybı karşılanamayan gider oranına indirir. Bakiye eksiye düşmez, gelir yeterli olduğunda bu kayıp durur. Üretimde ayrıca peşin satın alma bedeli yoktur.

## Fiziksel işgal, kuşatma ve sonuç

Sınır yaşayan kara birliklerinin gerçekten ilerlediği konumlarda değişir. Birlik geri çekilince kazanılmış arazi silinmez; rakip tekrar o konuma ulaşarak geri alır. Şehir için hafif/zırhlı birliklerin **1 birimlik alanına** ulaşması ve yaklaşık **24 oyun saniyesi** tutması gerekir. Savunmacı veya birden fazla saldıran ülke aynı alandaysa ilerleme durur. Saldıran tamamen ayrılınca tamamlanmamış ilerleme sıfırlanır. Sahiplik değiştiğinde eski üretim süresi sıfırlanır.

Tamamlanmış bir cep, kendi başlangıç dayanağıyla bağlantısı kesilmiş ve tek bir savaş düşmanının bağlı toprağıyla çevrilmiş bölgedir. Arazi değiştiğinde kuşatma çözümü en fazla oyun saniyesinde bir değerlendirilir. Onaylanan cebin toprağı ve içindeki şehirler kuşatan tarafa geçer; düşman kara birlikleri, topçu dahil, kaldırılır ve kayıp sayılır. **Askerler taraf değiştirmez.** Uçaklar ve tarafsız üçüncü ülkeler bundan etkilenmez. Kıyıdaki cep yalnız denize dayandığı için korunmaz; açık kara koridoru ise kuşatmayı engeller.

Başlangıçtaki ayrı ülke parçaları kendi dayanaklarına sahiptir. Denizaşırı koloniler, Doğu Prusya veya küçük ada işaretleri sırf ana karaya bağlı olmadıkları için kuşatılmış sayılmaz. Birden fazla farklı ülkenin sınırı veya bağlantısız kuşatıcı taraf, gelişigüzel bir kazanana arazi devrine yol açmaz. Şehir merkezi önceden kuşatan renge boyanmışsa da çevresindeki tamamlanmış cep hesaba katılır; eski üretim ve ele geçirme ilerlemesi temizlenir.

Oyuncunun hem şehri hem yaşayan birliği kalmazsa sefer kaybedilir. Şehirsiz fakat yaşayan ordusu olan ülke mücadeleye devam edebilir. **909 şehrin tamamını kontrol etmek** dünya seferini kazandırır. Sonuç mevcut dünya kaydında saklanır; klasik botun istatistiklerine eklenmez.

## Kontroller ve arayüz

Kendi ordusuna tıklamak/dokunmak tek birliği seçer. Seçim kutusu, çoklu seçim ve **Tüm ordularımı seç** grup kurar. Sağ tık hareket emri verir; dokunmatikte seçili ordu boş zemine dokunarak gönderilir. Şehir panelinde **Buraya gönder** bulunur. Seçili gruba Saldırı, Savunma veya Konumu koru emri verilebilir.

**Harekât çiz** ile bir ok çizildiğinde birlikler okun başında toplanmaz. Kendi hizalarından ayrı şeritlere katılır ve okun sonuna dik hedef cephede yan yana yayılır. Büyük gruplar ek sıralara yerleşir; birliğe sonradan ayrı emir vermek yalnız onun planını değiştirir. Kara birliği denizi veya tarafsız ülkeyi aşan çizgiyi doğrudan izleyemez; geçerli yol bulunmalıdır. Harita ve sınırlar görüntüden değil gerçek birlik hareketinden güncellenir.

Fare tekerleği yakınlaştırır. WASD/yön tuşları, orta tuş veya Alt + sürükleme kamerayı kaydırır; dokunmatikte iki parmakla kaydırma ve sıkıştırma kullanılır. Mini harita, ülkeye odaklanma ve dünya görünümüne dönme düğmeleri vardır. Oyun hızları **0,5×, 1×, 2×, 3×** olup takvimi, üretimi, bütçeyi ve uçak ömrünü birlikte etkiler. Tam ekran desteklenmezse sayfa içinde genişleme kullanılır; portre görünümde oynama engellenmez.

Üst panel tarih, para, gelir/bakım, ikmal, şehir ve ordu sayısı ile toplam yaşayan/ölen gücü gösterir. Diplomasi ve destek panelleri seçilen ülkeyi, savaşları ve sonraki üretim sürelerini açıklar. Mevcut yerel savaş sesleri ve ses seviyeleri kullanılır; ses kullanıcı etkileşimiyle açılır. Ses tercihleri klasik Dot Front ayar alanını paylaşır; dünya seferi kaydı ayrıdır.

## Kayıt ve yaşam döngüsü

Dünya biçimi **sürüm 1**'dir; klasik sürüm 8 ile ayrı bir şemadır:

- IndexedDB: **`xarmy:dot-front:world-1936`**, veritabanı sürümü 1.
- Nesne deposu: `data`; sefer anahtarı: `current`.
- Arazi: doğrudan `Uint16Array`, 712.800 hücre / **1.425.600 bayt**. JSON sayı listesine dönüştürülmez.

Ülke seçimi, takvim, rastgelelik tohumu, savaşlar, gerekçe süreleri, haberler, şehir sahiplikleri/üretimi, ülke bütçeleri, destek saatleri, birlik canları/emirleri/yolları, taarruz planları ve sonuç saklanır. Kara koordinatları başlangıç atlasının karasında olmalıdır; uçaklar harita içinde denizin üzerinde olabilir. Şehir kimlikleri ve sabit coğrafi bilgileri, 92 ülke kaydı, sahiplik değerleri, 600 birlik sınırı ve sayaçlar yüklenmeden önce doğrulanır. Gerçek yollar birlik başına en fazla 4.096 nokta taşır.

Kayıt çağrısı anında bağımsız bir kopya alınır; yazmalar sıraya girer, sonraki okumalar önceki yazmaları bekler. Böylece yavaş eski yazma daha yeni seferin üzerine sonradan geçemez. Açılış ve işlem için ortak **10 saniyelik** etkin işlem sınırı vardır; hata/zaman aşımında işlem iptal edilip bağlantı kapatılır. Kota veya izin hatası sonraki kayıtları kalıcı olarak bozmaz. Bozuk veya uyumsuz kayıt hata gösterir ve silinmez. Klasik `xarmy:dot-front:matches` kaydı, sonuçları ve diğer oyun kayıtları açılıp değiştirilmez.

Sefer yaklaşık **15 saniyede bir**, duraklatıldığında ve sekme gizlendiğinde kaydedilir; ayrıca **Seferi kaydet** düğmesi vardır. Gizlenme savaşı ve sesi durdurur. Geri dönünce geçen süre topluca uygulanmaz; kullanıcı devam ettirir. Sayfadan çıkışta çizim, olay dinleyicileri ve ses temizlenir. Depolama kapalıysa oyun bellekte oynanabilir, arayüz kayıt uyarısını gösterir.

## Kaynak yapısı ve çalıştırma

`app/games/dot-front/world/` altında sayfa/istemci girişi, sözlük ve stiller; `geography.ts` ile yerel atlas; `engine.ts`, `monthly-matching.ts`, `pockets.ts` ile kurallar; `battle.ts`, `input.ts`, `render.ts` ile Canvas yaşam döngüsü; `storage.ts` ve ilgili testler bulunur. Ortak denge, taarruz geometrisi ve ses modülleri Dot Front'tan kullanılır. Dünya sayfası gerektiğinde yüklenir; harita servisi, yeni çalışma zamanı paketi veya yeni oyun sunucusu gerektirmez.

Mevcut Node.js 24 ve npm kilit dosyasıyla:

```sh
npm ci
npm run dev
npm run test:dot-front
npm run test:dot-front-online
npm exec tsc -- --noEmit --incremental false
npm run build
npm start
```

`test:dot-front` dünya alt klasöründeki testleri de tarar ve atlas JSON'unu derler. Atlası kaynak veriden yeniden üretmek gerekirse `python3 scripts/dot-front/generate-world-map.py` çalıştırılır; normal derlemede gerekli değildir. Mevcut Next.js dağıtım akışı, `public/dot-front/WORLD-MAP-SOURCES.md` ve ses lisans dosyalarıyla birlikte kullanılır. Yeni statik ana sayfa veya diğer oyun dosyalarının değiştirilmesi gerekmez.

## Hesaplama yükünü azaltan düzenlemeler

Yakın birlik aramaları sayısal hücre anahtarları kullanan bir uzamsal indeks üzerinden yapılır; aynı indeks çatışma ve işgal aşamalarında paylaşılır, ölen birlikler sonraki sorgularda atlanır. Barıştaki taraflar için gereksiz hedef/şehir mesafe taramaları çalıştırılmaz; saldırı bekleme süreleri yine ilerler. Birlik ve şehirlerin ülkeye göre grupları aynı simülasyon adımında AI ile ekonomi/üretim tarafından paylaşılır. Gelir, bakım ve savaş kuralları bu nedenle atlanmaz.

A* her aramada büyük nesne kümeleri oluşturmak yerine sınırlı, yeniden kullanılan sayısal çalışma dizileri kullanır. Deniz/kara maskesi değişmeyecek sefer dizileri, atlasla doğrulandıktan sonra açıkça kaydedilir; ayrı kara parçaları arasındaki imkânsız yollar aramaya başlanmadan elenir. Bu önbelleğe katılmayan değiştirilebilir test/özel haritalar eski davranışını korur: sonradan eklenen geçit görmezden gelinmez. Cephe çiziminde savaş ilişkileri sayısal bir tabloda, sınır geometrisi ise arazi sürümüne göre önbelleklenir; diplomasi değişikliği ayrıca tabloyu yeniler. Bu düzenlemeler daha az tekrar hesaplama amaçlar; aşağıdaki işlev kontrolleri tek başına FPS ölçümü değildir.

Haritanın değişmeyen görünümü ekran boyutuyla sınırlı **üç önbellek katmanında** tutulur: zemin, ülke çizgileri/seçimi ve şehir/ülke etiketleri. Kamera, yakınlaştırma veya ilgili görsel bilgi değişince gereken katman yenilenir; yalnız ordular hareket ettiğinde yazılar ve ülke çizgileri yeniden çizilmez. Canlı arazi sahipliği, savaş cephesi, ele geçirme ilerlemesi, birlikler ve atışlar ayrıca güncellenir; önbellek bunları dondurmaz. Ana Canvas piksel oranı dokunmatik cihazlarda en fazla **1**, masaüstünde en fazla **1,5** tutulur. Giriş koordinatları CSS boyutları ve dünya kamerasından hesaplanır.

## Doğrulama kapsamı

Güncel oyun/istemci paketi **418/418**, çevrim içi oda/depolama paketi **37/37** test geçti; toplam **455** test ve son iyileştirmeleri içeren Next.js üretim derlemesi başarılıdır. Dünya testleri atlasın 92/909 kimliğini, ada işaretlerini, kara yollarını, tarafsız toprak kısıtını, 30 saniyelik gerekçeyi, aylık ayrı çift seçimini, fiziksel işgali, kuşatmayı, üretim/bütçeyi ve sonuçları kapsar. Dünya motoru/iş yükü grubunun **26**, dünya kaydının **14**, dünya çiziminin **8** testi ve **yedi yeni optimizasyon regresyonu** bu genel sayının içindedir. Yeni regresyonlar ilgili gruplarla örtüşür; bu alt sayılar ayrıca toplamın üstüne eklenmez.

Optimizasyon öncesi ve sonrası motorlar, 180 oyun saniyelik seferde ve 600 birlikli durumdan sonraki 30 oyun saniyesinde aynı durum ve atış efektlerini üretti. Bu eşdeğerlik karşılaştırması son kıyı erken-eleme bağlantısı eklenmeden önce yapıldı. Son bağlantı ayrıca atlas kıyısının açık kaydı, adalara erişilemezlik ve değiştirilebilir haritaya sonradan geçit ekleme regresyonuyla doğrulandı. Diğer yeni kontroller barışta gereksiz taramaları, ölen savunmacının işgali engellememesini, tarafsız birlik etkisini, A* yol tercihlerini, savaş/işgal değişimlerinde aynı cephe geometrisini ve üç görünüm katmanının doğru yenilenmesini sınar.

Gerçek Chromium'daki sekiz dünya akışı grubu geçti: menüden/doğrudan rota ve yenileme; arama/liste/haritadan ülke seçimi; barış başlangıcı ve açık savaş ilanı; ayrı taarruz şeritleri; aynı ülke, savaş, bütçe, arazi ve planlarla Devam Et; 120. saniyede 20 farklı katılımcıyla 10 yeni savaş; dokunmatik kamera/tek birlik seçimi ve tam ekran alternatifi; depolama engelliyken oynamaya devam etme. Yakalanmamış sayfa hatası görülmedi. Masaüstü ve 390 × 844, 844 × 390, 834 × 1112 dokunmatik benzetiminde kontroller taşmadı; ilgili ekran görüntüleri ayrıca incelendi.

Gizli sekme kontrolü gerçek tarayıcıdaki `document.hidden` değeri ve `visibilitychange` işleyicisi denetlenerek yapıldı; fiziksel sekme değiştirme ölçümü değildir. Dokunmatik kontroller tarayıcı benzetimidir. **Fiziksel tablet ve Safari testi yapılmadı.** Klasik oyunun eski FPS tabloları bu daha büyük dünya haritasının performans ölçümü değildir.

Son çizim önbelleği ve dokunmatik DPR değişikliğinden sonra üç ek Chromium akışı geçti: savaş/ülke seçimi ve kamera kaydırmada katmanların yenilenmesi; doğal dokunmatik sıkıştırma sonrasında tek ordu seçimi ve üç ayrı şeritli ok çizimi; 390 piksel genişliğe geçince doğru seçim ve taşmayan sayfa. Bu akışlarda tarayıcı hatası görülmedi.

## Dünya performansı ölçümü

28 Kasım 2026 tarihinde aynı 180 oyun saniyelik Almanya kaydı, 600 birlikle başlayan yaklaşık 10 gerçek saniyelik bağımsız örneklerde ölçüldü. Chromium 1024 × 768 dokunmatik görünüm, cihaz DPR 2 ve 4× işlemci yavaşlatması kullandı; ses açıktı. Canvas dokunmatik sınırı nedeniyle 724 × 492 CSS/bellek pikselinde çizildi. Ölçüm sırasında başka tarayıcı veya test çalışmadı.

| Oyun hızı | İlk sürüm | Motor iyileştirmesi sonrası | Son çizim önbelleğiyle | Gerçekleşen simülasyon hızı |
| --- | ---: | ---: | ---: | ---: |
| 1× | Ölçülmedi | 12,52 FPS | 28,45 FPS | 0,995× |
| 3× | 4,16 FPS | 7,16 FPS | 19,56 FPS | 2,969× |

Birlikler hız kazanmak için silinmedi; aynı kayıt savaş ve üretim kurallarıyla ilerledi. Son ölçümlerde hata veya yatay taşma yoktu, sesler gerçekten çalındı ve eşzamanlı ses sınırı 12'de kaldı. Son görüntü sayacı ana Canvas'ın kare başındaki `setTransform` çağrısını sayar; önceki sayaç aynı karedeki tam ekran `fillRect` çağrısını sayıyordu. Her ikisi de çizilen kare başına bir çağrıdır.

3× stres örneğinde ortalama çizim hâlâ 30 FPS altında ve en uzun ana iş parçacığı görevi 229 ms idi; zayıf cihazlarda 1× tercih edilebilir. Bu sonuçlar fiziksel tablet, Safari veya bütün cihazlar için akıcılık garantisi değildir.
