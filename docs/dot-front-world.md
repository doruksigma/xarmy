# Dot Front · Dünya Cephesi 1936

Dünya modu hem **bota karşı tek oyunculu seferi** hem **oda koduyla iki insan oyuncuyu** destekler. Mevcut [klasik bot ve oda kodlu Dot Front](dot-front.md), ana sayfa ve diğer oyunlar korunur. Next.js / React / TypeScript içinde, ilgili rotada gerektiğinde yüklenen istemci bileşenleri ve HTML5 Canvas kullanılır.

Güncel ordu grupları, taktik ikmal, moral/mevzilenme, diplomasi ve isteğe bağlı savaş sisi kuralları için [1936 taktik yönetim rehberine](dot-front-world-tactics.md) bakın. Aşağıdaki önceki sürüm ölçümleri tarihsel kayıttır; güncel doğrulama sonuçları yeni rehberdedir.

| Mod | Sayfa yolu | Simülasyon |
| --- | --- | --- |
| Bota karşı dünya seferi | `/games/dot-front/world` | Oyuncunun tarayıcısı |
| İki oyunculu dünya seferi | `/games/dot-front/world/online` | Oda sahibinin tarayıcısı; misafir aynı durumu görüntüler |

İki adrese de doğrudan erişilebilir ve sayfa yenilenebilir. Dünya menüsünde modlar arasında bağlantı bulunur; üyelik gerekmez.

## Harita ve kaynaklar

Harita **92 ülke/yönetim**, **909 şehir kaydı** ve **540 × 330 oyun birimi** içerir. Kontrol ve kara hareketi 0,5 birimlik hücrelerle, **1080 × 660 = 712.800 hücre** üzerinde hesaplanır. Tek oyunculu açılışta ülke haritadan veya ortak **Ülke ara** seçicisinden seçilir; çevrim içi lobide aynı seçici kullanılır. Arama boşken **92 ülkenin tamamı** kaydırılabilir düğmeler olarak görünür; yalnız kısa bir sonuç dilimi gösterilmez. Türkçe karakterli/karaktersiz adlar, ülke kimlikleri ve İngiltere/ABD/SSCB gibi yaygın adlar aranabilir. Yazmak listeyi süzer; seçim ülke düğmesine basarak, tek uygun sonuçta da Enter ile açıkça yapılır. Seçilen ülkenin adı ve bayrağı görünür; harita tamamıyla açıktır.

Yeni sefer düğmesi seçilen ülkeyi açıkça belirtir: **Almanya · 1936 Seferini Başlat** gibi. Kayıt varsa **Kayıtlı ülke** ve **Dünya Seferine Devam Et · [ülke]** ayrı gösterilir; Devam Et o kaydın ülkesini yükler. Aramada başka ülke yazmak mevcut kaydın ülkesini sessizce değiştirmez.

Bu görünüm **yaklaşık bir 1936 oyun uyarlamasıdır**. Güncel kıyı geometrisine tarihsel ülke, koloni ve bağlı yönetim atamaları uygulanmıştır; 909 şehir kaydı gerçek tarihsel il sınırları değildir. Başlangıçta bütün ülkelerin barışta olması da bir oyun kuralıdır. Ayrıntılı kapsam, kaynak ve lisanslar [WORLD-MAP-SOURCES.md](../public/dot-front/WORLD-MAP-SOURCES.md) dosyasında ve oyundaki **Harita kaynakları** bağlantısındadır.

Yerel `world-data.json`, depodaki Europa War atlasından ayrı bir dosya olarak üretilir. Europa War kaynakları ve çalışma zamanı değiştirilmez. Temel kıyı geometrisi kamu malı Natural Earth verisidir; kaynak bağlantıları ve SHA-256 bilgileri atıf dosyasında bulunur. Küçük devletler ve bazı ada şehirleri için yalnız birer asgari kontrol hücresi ayrılır; vektör ülke sınırları veya şehir koordinatları büyütülmez. Süveyş, Panama Kanal Bölgesi ve Cebelitarık gibi kontrol atamaları kaynak atlasına uygun korunur.

Deniz normal kara hareketine kapalıdır. **Kara ordusunu seçip denizde hedef göstererek nakliyat başlatılır.** Ordu önce ulaşabildiği en yakın sahip olunan kıyı şehrine yürür; kıyıda aynı birlik tekne görünümüne geçer. Tekneler yalnız su üzerinden ilerler, ateş edemez ve şehir/toprak alamaz. Kendi, geçiş izni bulunan veya savaşta olunan kıyıya hareket emri çıkarma başlatır; karaya çıkan birlik eski türünü korur. Ele geçirilen kıyı şehirleri de kullanılabilir. Uçaklar tekneye dönüşmez; deniz üzerinden doğrudan uçar fakat şehir veya toprak ele geçiremez. Dünya haritasındaki dağlar geçilebilirdir ve hareketi yavaşlatır; açık alan, şehir, orman, dağ, çöl ve bataklığın ayrı hareket maliyetleri vardır. Bu arazi kuralı klasik haritalardaki geçilemez dağlardan farklıdır.

## Başlangıç, takvim ve diplomasi

Sefer **1 Ocak 1936** tarihinde ve bütün ülkeler barıştayken başlar. Tek oyunculu modda seçilen ülkenin başlangıç ordusu sahip olduğu şehir sayısına göre 3–25, yapay zekâ ülkelerinki 2–7 birlik arasında belirlenir; birlikler ülkenin gerçek kontrolündeki kara üzerinde, sınır boyunca oluşturulur. Hafif ve zırhlı ordular birlikte kullanılır. Tam güçlü her birlik noktası 10.000 kişilik oyun gücünü temsil eder; hasar aldıkça gösterilen toplam azalır.

Oyuncu kara veya yakın deniz komşusu bir hedef ülkeyi seçip **Savaş gerekçesi hazırla** düğmesine basar. Hazırlık **30 oyun saniyesi** sürer. Sayaç tamamlandığında savaş kendiliğinden başlamaz; **Savaş ilan et** düğmesine ayrıca basmak gerekir. İlan anında güncel komşuluk yeniden kontrol edilir. Savaş ilişkisi oluşmadan tarafsız ülkeye ateş edilmez, toprağı veya şehri ele geçirilmez; kara yolları kendi, geçiş izni olan ve savaşta olunan ülkelerin kontrol alanlarından geçebilir.

**Bir ay 120 oyun saniyesidir.** Takvim bu süreyi gerçek ay günlerine bölerek ilerletir. Her yeni ay, yaşayan ve aralarında henüz savaş bulunmayan komşu ülkelerden **en fazla 10 ayrı savaş çifti** seçilir. Aynı ülke o ayın yeni savaş dalgasında ikinci bir çiftte kullanılamaz; 10 uygun çift bulunabiliyorsa **20 farklı ülke** katılır. Yeterli çift kalmamışsa sayı azalır; sayıyı tamamlamak için uzak savaş açılmaz. Seçimin rastgelelik durumu kaydedilir.

Komşuluk güncel kontrol edilen topraklara göre zorunludur: ortak kara hücre kenarı veya iki kıyı arasında karadan geçmeyen en fazla **12 harita birimlik** deniz yolu gerekir. Aynı okyanusta olmak, başkentler arası kuş uçuşu mesafe, yabancı asker bulunması ve askerî geçiş izni bu şartın yerine geçmez. Koloniler ve ele geçirilen kıyılar da ilgili ülkenin kontrol ettiği toprak olarak hesaba katılır. İttifak savunmasına otomatik katılımda da aynı coğrafya kontrolü uygulanır. Bu kural yeni ilanlar içindir; eski kayıtlar yüklenir ve sürmekte olan savaşlar sınır değişince kendiliğinden barışa dönüşmez. Diplomasi paneli uzak hedefte gerekçe/ilan düğmesini açıklamayla kapatır; barışçıl teklifler açık kalır.

Otomatik aylık dalgada saldıran ülke insan oyuncuların yönettiği ülkelerden biri olamaz; çevrim içi modda iki insan ülkesi de bu kural kapsamındadır. Yapay zekâ insan oyunculara savaş ilan edebilir; oyuncular adına gizlice bir savaş ilanı yapılmaz. Oyuncunun kendi başlattığı savaş yine hazırlık ve açık ilan gerektirir. Mevcut savaşlar sonraki ayda silinmez. Haberler paneli savaş ve şehir değişimlerini gösterir.

## Ordular ve üretim

**Her ülkenin ayrı 600 yaşayan ordu sınırı vardır.** Başka ülkelerin orduları bu hakkı tüketmez. Başlangıçta sahip olunan ve sonradan ele geçirilen bütün şehirler kendi 60 oyun saniyelik sayaçlarıyla ordu üretir. Şehir başına eski sayısal ikmal bütçesi üretimi engellemez. Şehrin çevresinde kendi kontrolündeki geçilebilir kara gerekir; başka bir şehre ışınlanarak üretim yapılmaz. 600'e ulaşan ülkenin hazır sayaçları korunur; kendi ordusu azaldığında üretim otomatik sürer. Bekleme süresi sınırsız toplu takviyeye dönüşmez.

Hazır şehirler ülke içinde kalıcı döngüsel sırayla işlenir ve otomatik destekten önce gelir. Yeterli ülke kapasitesi olduğunda aynı adımda bütün hazır şehirler ayrı ayrı birer ordu çıkarır. Üretim paneli **ülkenin 600 ordu sınırı**, **yerel doğum alanı yok** veya otomatik destek için **bağlı arka üs bekleniyor** nedenlerini gösterir. Bağlantısı kesilen şehir de yerel garnizon üretir; yeni birlikler kendiliğinden ikmal kaynağı yaratmaz, kuşatma ve moral kurallarına uyar.

**Bütün ülkeler barışta da üretir.** İnsan oyuncu, online misafir ve yapay zekâ için aynı kurallar uygulanır. Otomatik uçak/topçu desteği şehirlerin sıradaki üretim dalgası için gereken ülke yerlerini tüketemez; destek için bağlı bir arka şehir gerekir. Savaş ilan etmek üretimin ön koşulu değildir. Eski kayıtların şehir ilerlemeleri ve sıraları korunur; eski dünya toplamı 600'de beklemiş şehirler yeni ülke sınırı altında devam eder.

| Üretim | Süre | Kapsam |
| --- | ---: | --- |
| Hafif/zırhlı ordu | 60 oyun saniyesi | Her etkin, sahip olunan şehir kendi sayacıyla |
| Topçu | 60 oyun saniyesi | Ülke başına bir |
| Uçak | 10 oyun saniyesi | Ülke başına bir |

Otomatik seçimde şehirlerin hafif/zırhlı türü atlas sırasına göre belirlenir; her beş şehirden biri zırhlı çıkarır. Oyuncu kendi şehrinde hafif, zırhlı, topçu veya uçak seçebilir; şehir sayacı her tür için 60 saniyedir ve seçim değişince ilerleme korunur. Ülkenin 10 saniyelik uçak ve 60 saniyelik topçu destek sayaçları ayrıca sürer. Şehrin hem yerel geçilebilir doğum alanına hem dost topraklardan bir ikmal dayanağına bağlantısı gerekir. Destekler arka şehirden doğar. Barışta başkent veya uygun ilk şehir kullanılır; savaşta mümkünse düşmandan en az 8 birim uzaklıktaki, cepheye yakın güvenli şehir seçilir. Böyle bir şehir yoksa düşmandan en uzak sahip olunan şehir kullanılır. Şehrin hemen yakınında ülkenin kontrol ettiği kara kalmamışsa asker başka kıtaya taşınarak doğmaz; üretim bekler.

Temel birlik değerleri klasik Dot Front ile aynı `config.ts` dosyasından gelir:

- **Topçu:** 22 can, 14 birim menzil ve 12 saniye atış aralığı. Bir salvo, 3 birimlik patlama alanındaki en fazla beş geçerli düşman kara birliğine 18 temel hasar verir; tam güçlü orduları tek salvoda yok etmez. Arazi, moral, deneyim ve mevzi hasarı sınırlandırır. Dostlar ve uçaklar etkilenmez. Otomatik hareketinde arka mevzi arar. Bu denge yalnız Dünya Seferi içindir; klasik haritaların kuralları değişmedi.
- **Uçak:** 30 can, 2,6 birim menzil ve 16 saniye atış aralığı. Otomatik bombardımanı 1,8 birimlik alanda en fazla iki düşman kara hedefine ayrı ayrı 6 temel hasar verir. Doğal kayıp saniyede 0,03 candır; başka hasar yoksa yaklaşık 1.000 oyun saniyesi, yani 16 dakika 40 saniye dayanır. Hafif/zırhlı atışların uçaksavar hasarı normalin %80'idir. Eski kayıtlardaki uçakların kalan can oranı bir kez yeni ölçeğe dönüştürülür; tam güçlü uçak yine 10.000 kişilik oyun gücünü temsil eder. Klasik haritaların dengesi değişmez.
- **Hafif/zırhlı ordular:** Şehir ele geçirmeyi yürütür; topçu ve uçak bu ele geçirme sayacını ilerletmez. Hafif, ağır ve topçu fiziksel kara işgali yapabilir; uçak araziyi boyamaz.

**Para sistemi kaldırılmıştır.** Şehir geliri, bakım bedeli ve parasızlık nedeniyle can kaybı yoktur. Şehir üretimi, ikmal kapasitesi ve uçakların doğal ömrü sürer. Eski para alanları yalnız kayıt/oda uyumluluğu için saklanır; oyun kuralı değildir.

## Fiziksel işgal, kuşatma ve sonuç

Sınır yaşayan kara birliklerinin gerçekten ilerlediği konumlarda değişir. Birlik geri çekilince kazanılmış arazi silinmez; rakip tekrar o konuma ulaşarak geri alır. Şehir için hafif/zırhlı birliklerin **1 birimlik alanına** ulaşması ve yaklaşık **24 oyun saniyesi** tutması gerekir. Savunmacı veya birden fazla saldıran ülke aynı alandaysa ilerleme durur. Saldıran tamamen ayrılınca tamamlanmamış ilerleme sıfırlanır. Sahiplik değiştiğinde eski üretim süresi sıfırlanır.

Tamamlanmış bir cep, kendi başlangıç dayanağıyla bağlantısı kesilmiş ve tek bir savaş düşmanının bağlı toprağıyla çevrilmiş bölgedir. Arazi değiştiğinde kuşatma çözümü en fazla oyun saniyesinde bir değerlendirilir. Onaylanan cebin toprağı ve içindeki şehirler kuşatan tarafa geçer; düşman kara birlikleri, topçu dahil, kaldırılır ve kayıp sayılır. **Askerler taraf değiştirmez.** Uçaklar ve tarafsız üçüncü ülkeler bundan etkilenmez. Kıyıdaki cep yalnız denize dayandığı için korunmaz; açık kara koridoru ise kuşatmayı engeller.

Başlangıçtaki ayrı ülke parçaları kendi dayanaklarına sahiptir. Denizaşırı koloniler, Doğu Prusya veya küçük ada işaretleri sırf ana karaya bağlı olmadıkları için kuşatılmış sayılmaz. Birden fazla farklı ülkenin sınırı veya bağlantısız kuşatıcı taraf, gelişigüzel bir kazanana arazi devrine yol açmaz. Şehir merkezi önceden kuşatan renge boyanmışsa da çevresindeki tamamlanmış cep hesaba katılır; eski üretim ve ele geçirme ilerlemesi temizlenir.

**Başkent şehri düşman tarafından tamamen ele geçirilince ülke teslim olur.** Atlasın belirlenmiş başkenti esas alınır; Moskova ve Berlin de bu kurala tabidir. Sadece çevredeki toprağı boyamak veya 24 saniyelik ele geçirmeyi başlatmak yeterli değildir. Şehir sahipliği düşmana geçmelidir. Kalan toprak/şehirlerde başkenti ele geçiren yaşayan taraf önceliklidir; üçüncü savaş taraflarının önceden aldığı yerler korunur. Ordular yok edilir ve savaşlar temizlenir. Eski kayıtta başkenti zaten ele geçirilmiş ülke ilk simülasyon adımında bu kurala göre çözülür. İki insanın başkenti aynı adımda düşerse beraberlik mümkündür.

**Başlangıç toprağının %70’ini kaybeden ülke tamamen düşer.** Başlangıç atlasındaki kara hücreleri temel alınır; şehir sayısı veya sonradan kazanılmış toprak hesaplamayı değiştirmez. Kalan toprakları ve şehirleri kazanan tarafa geçer, orduları kaldırılır ve kayıp sayılır. Birden fazla düşman varsa başlangıç toprağının en büyük payını alan uygun rakip önceliklidir. Düşen ülke yeniden üretim yapamaz; bu bilgi kayıt ve oda paketlerinde korunur. Kazanan da aynı adımda düşüyorsa toprak devri yaşayan ardılına kadar izlenir. Karşılıklı düşüş döngüsünde tarafsız bir kazanan uydurulmaz: düşmüş ülkelerin idari sahipliği kalır, yaşayan ülkeler bu savunmasız toprak ve şehirleri savaş ilanı gerekmeksizin işgal edebilir. Yaşayan tarafsız ülkeler bu istisnaya dahil değildir. Aynı adımda iki insan ülkesi de düşerse çevrim içi sonuç beraberliktir.

Teslim olan ülkenin savaşları, savaş gerekçeleri ve yok olmuş ordulara yönelik saldırı emirleri temizlenir; diplomasi paneli bu ülkeyi devam eden düşman olarak göstermez. Eski kayıt veya odada yarım kalmış teslimiyet varsa kalan toprak/şehir devri bir kez tamamlanır. Üçüncü bir savaş tarafının ele geçirdiği yerler o tarafta kalır; şehir kendi bulunduğu toprağın geçerli işgalcisine devredilir. Savaşta bütün şehir ve ordularını kaybeden ülke de teslim olur. Gerçek işgalci belirlenebiliyorsa kalan toprağı devredilir; belirlenemiyorsa yaşayan ülkelerin ele geçirebileceği idari toprak olarak kalır, rastgele bir kazanan seçilmez.

Tek oyunculu modda oyuncunun hem şehri hem yaşayan birliği kalmazsa sefer kaybedilir. %70 eşiğini aşmamış, şehirsiz fakat yaşayan ordusu olan ülke mücadeleye devam edebilir. **909 şehrin tamamını kontrol etmek** tek oyunculu dünya seferini kazandırır. Sonuç mevcut dünya kaydında saklanır; klasik botun istatistiklerine eklenmez. İki oyunculu modun sonucu aşağıdaki oda kurallarına göre belirlenir.

## Kontroller ve arayüz

Kendi ordusuna tıklamak/dokunmak tek birliği seçer. Seçim kutusu, çoklu seçim ve **Tüm ordularımı seç** grup kurar. Sağ tık hareket emri verir; dokunmatikte seçili ordu boş zemine dokunarak gönderilir. Şehir panelinde **Buraya gönder** bulunur. Seçili gruba Saldırı, Savunma veya Konumu koru emri verilebilir.

**Harekât çiz** ile bir ok çizildiğinde birlikler okun başında toplanmaz. Kendi hizalarından ayrı şeritlere katılır ve okun sonuna dik hedef cephede yan yana yayılır. Büyük gruplar ek sıralara yerleşir; birliğe sonradan ayrı emir vermek yalnız onun planını değiştirir. Kara birliği denizi veya tarafsız ülkeyi aşan çizgiyi doğrudan izleyemez; geçerli yol bulunmalıdır. Harita ve sınırlar görüntüden değil gerçek birlik hareketinden güncellenir.

Fare tekerleği yakınlaştırır. WASD/yön tuşları, orta tuş veya Alt + sürükleme kamerayı kaydırır; dokunmatikte iki parmakla kaydırma ve sıkıştırma kullanılır. Mini harita, ülkeye odaklanma ve dünya görünümüne dönme düğmeleri vardır. Oyun hızları **0,5×, 1×, 2×, 3×** olup takvimi, üretimi ve uçak ömrünü birlikte etkiler. Tam ekran desteklenmezse sayfa içinde genişleme kullanılır; portre görünümde oynama engellenmez.

Üst panel tarih, ikmal, şehir ve ordu sayısı ile toplam yaşayan/ölen gücü gösterir. Diplomasi ve destek panelleri seçilen ülkeyi, savaşları ve sonraki üretim sürelerini açıklar. Mevcut yerel savaş sesleri ve ses seviyeleri kullanılır; ses kullanıcı etkileşimiyle açılır. Ses tercihleri klasik Dot Front ayar alanını paylaşır; dünya seferi kaydı ayrıdır.

## Oda koduyla iki oyunculu dünya seferi

`/games/dot-front/world/online` adresinde bir ülke seçip **Oda kur** düğmesine basılır. Diğer oyuncu **altı haneli oda kodunu** ve farklı bir ülkeyi seçerek katılır. İki insan aynı ülkeyi alamaz. Lobide iki tarafın adı, bayrağı ve bağlantı durumu görünür; sefer başlamadan ülke değiştirilebilir. Diğer oyuncunun seçtiği ülke listede görünür fakat seçilemez. İki oyuncu bağlıyken yalnız ev sahibi **İki oyunculu seferi başlat** komutunu verir. Ülke seçimi maç başladıktan sonra değişmez.

Sefer yine 1 Ocak 1936'da, **bütün ülkeler barıştayken** başlar. İki seçili ülke insanlara, kalan 90 ülke yapay zekâya aittir. Her insan ülkesine 25 başlangıç birliği hedeflenir; küçük ülkelerde şehirlerin başlangıç ikmal kapasitesini aşmayacak sayıya indirilir. Her beşinci birlik zırhlıdır. İki tarafın askerleri kendi gerçek kontrolündeki sınır boyunca başlar. Ülke başına ayrı 600 birlik sınırı, taktik ikmal, bütün şehirlerin barışta üretimi, destekler ve 30 saniyelik gerekçe/açık savaş ilanı kuralları iki oyuncu için aynıdır.

Her oyuncu yalnız kendi ordusuna tekli/grup hareketi, ayrı şeritli harekât planı ve Saldırı/Savunma/Konumu koru emirleri verir. Kendi adına savaş gerekçesi hazırlar ve savaş ilan eder. Üst panel kendi ikmalini, şehirlerini, yaşayan ve kaybedilen asker gücünü gösterir. Kamerası, seçimi ve ses tercihi diğer oyuncudan bağımsızdır. Aylık yapay zekâ savaşları insan ülkelerinden birini saldırgan olarak seçmez; iki insan da hedef olabilir.

Oda sahibi tek simülasyon otoritesidir. Misafir ikinci bir savaş döngüsü çalıştırmaz; emir niyetlerini HTTP üzerinden gönderir, ev sahibi bunları doğrulanmış misafir ülkesiyle uygular. Durum ve kalp atışı eşitlemesi normalde **1 saniyede bir** yapılır; yeni komutlar sonraki periyodu beklemeden istek döngüsünü uyandırır. Tek bir düzenli istek zinciri çalışır; yalnız küçük gizlenme bildirimi `keepalive` kullanabilir. Hız seçenekleri 0,5×/1×/2×/3× her iki görünümde aynı sefer hızını belirler.

İki oyuncu da duraklatabilir. Başlatma, devam ettirme ve ortak hız kontrolü ev sahibindedir. Sekme gizlenmesi veya bağlantı hatası yerel görünümü durdurur; sunucu **8 saniye** haber alamadığı oyuncuyu yok sayarak odayı duraklatır. İki taraf yeniden bağlı olsa da otomatik devam edilmez: ev sahibi açıkça devam ettirir. Arka planda geçen süre birikmiş savaşa çevrilmez. Ev sahipliği misafire aktarılmaz; oda oluşturulduktan **2 saat** sonra sona erer.

Lobiden ayrılan misafir yerini ve ülkesini boşaltır; eski erişim belirteci geçersizleşir. Başlamış seferden ayrılmak veya teslim olmak rakibe galibiyet verir. Savaş sırasında insan ülkelerinden biri başlangıç toprağının %70’ini kaybederse veya hem şehirleri hem yaşayan birlikleri biterse diğer insan kazanır; ikisi aynı adımda tükenirse **beraberlik** olur. Kayıt içindeki `player` daima ev sahibi, `humanCountries` daima `[ev sahibi ülkesi, misafir ülkesi]` sırasındadır. Sonuç tek bir ev sahibi bakışına göre saklanır; misafir ekranındaki kazanma/kaybetme görünümü buna göre ters çevrilir, beraberlik değişmez. İki oyunculu galibiyet için 909 şehrin tamamını almak gerekmez.

### Ağ, kayıt ayrımı ve dağıtım

Dünya odalarının HTTP uçları `/api/dot-front/world/rooms`, `/api/dot-front/world/rooms/join` ve `/api/dot-front/world/rooms/[code]` adreslerindedir. Mevcut `lib/dot-front-room-store.ts` işlem/depolama katmanı ve aynı Redis bağlantısı kullanılır. Yeni WebSocket, sürekli çalışan oyun sunucusu, ayrı Redis hizmeti veya dış yapay zekâ servisi eklenmez. Klasik ve dünya odaları kod alanını paylaşır; **`dot-front-world-1`** oda protokolü ile ayrılır. Yanlış modun uç noktasına verilen kod reddedilir ve öteki odanın verisi değiştirilmez.

Üretimde mevcut `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` veya `KV_REST_API_URL` / `KV_REST_API_TOKEN` çifti yeterlidir; gizli değerler istemciye gönderilmez. Yerel tek sunuculu geliştirmede mevcut dosya deposu kullanılabilir. Ortak depolama kurulumu ve klasik oda davranışı için [Dot Front oda belgesi](dot-front.md#çevrim-içi-odalar) geçerlidir.

Oda erişimi rastgele belirteçle doğrulanır; depoda belirtecin özeti tutulur. Emirde aktör ülke iddiası kabul edilmez: yetki doğrulanmış oda rolünden gelir. Yaşayan yabancı birlik içeren seçim tümüyle reddedilir; ölmüş/kaybolmuş hedefler sırayı kilitlemeden etkisiz kabul edilebilir. Misafir komutlarının sıra numarası ve ev sahibinin onayı, yeniden denemede aynı emrin ikinci kez uygulanmasını önler. Durum paketi sıra numarası ve kontrol sürümüyle kabul edilir; yarışan duraklatma/teslim olma daha geç gelen eski paket tarafından geri alınamaz. Yanıt kaybolduğunda aynı sıra numarasıyla aynı kopya yeniden gönderilir. Host ve guest arayüzleri durum yüklerken aynı oyun nesnesini yerinde günceller; her pakette yeni çizim döngüsü kurulmaz.

Dünya paketi **`dot-front-world-delta-1`** kodlamasını kullanır. 712.800 hücreyi her istekte JSON listesine çevirmek yerine başlangıç atlasından farklı sahiplikler `[başlangıç, adet, sahip]` aralıklarıyla aktarılır. Şehirler sabit ad/koordinatları tekrar taşımadan `[atlas indeksi, sahip indeksi, ele geçiren indeks, ilerleme, üretim]` beşlileriyle kodlanır; ele geçiren için 0 yok anlamındadır. Atlas parmak izi ülke sırasını, şehirlerin sabit bilgilerini ve başlangıç kontrolünü kapsar. Çözme sırasında tam `WorldGame` yeniden kurulur; asker, emir, yol, üretim veya zamanlayıcılar kırpılmaz.

Sıkılaştırılmış test örnekleri yaklaşık **95 KB başlangıç**, **370 KB 600 birlikli ve gerçek harekât planlı durum** üretir. Bunlar seri hale getirilmiş örnek büyüklükleridir; sabit ağ hızı veya bütün seferler için paket boyutu garantisi değildir. 3 Aralık sürümünde büyük birlik listeleri kayıpsız sayısal satırlar ve gerektiğinde sıkıştırma ile aktarılır. Durum kodlayıcısının sınırı **3 MiB**, HTTP istek sınırı **3,5 MiB**, istemcide okunacak yanıt sınırı **4 MiB**'dır. Redis işlemi eski ve yeni oda kaydını birlikte gönderdiğinden sunucu ayrıca kaçış karakterleri dahil toplam **8 MiB** işlem bütçesini ve sonraki duraklatma/ayrılma işlemleri için ayrılan payı denetler; bu nedenle pratikte kabul edilen durum daha küçüktür. Fazla parçalanmış arazi veya aşırı yollar sınırı aşarsa görünür hata ve duraklama oluşur; birimler veya yollar sessizce atılmaz.

Tarayıcıdaki oda kimliği yalnız `sessionStorage` içindeki **`xarmy:dot-front:world-online-session-v1`** anahtarına, `{code, token, role}` olarak yazılır. Ülke bu kayıttan değil güncel odadan alınır. Aynı sekmede yenileme odaya yeniden bağlanabilir; sekme oturumu kaybolduğunda bu bir kalıcı bulut kayıt sistemi değildir. Çevrim içi sefer **`xarmy:dot-front:world-1936` IndexedDB kaydını okumaz veya üzerine yazmaz**; klasik botun Devam Et kaydı ve klasik oda oturumu da ayrı kalır. Çevrim içi menüde tek oyunculu kayıt düğmesi gösterilmez.

Boyut sınırı nedeniyle reddedilen 413 yanıtında misafir reddedilmiş emir zincirini bırakır. Ev sahibi sonraki istekte büyük durumu yeniden göndermek yerine küçük bir bağlantı bildirimiyle son kabul edilmiş duruma döner. Böylece duraklatma ve ayrılma kullanılabilir kalır; ağ/5xx hatalarında ise aynı paketi tekrar gönderme kuralı korunur. Çok uzun veya yoğun seferlerde boyut sınırı hâlâ uygulanır.

## Para kaldırılması ve %70 teslim olma doğrulaması

1936 haritasında barıştayken beyaz asker sayıları gizlidir. Oyuncu savaşa girince yalnız kendi ülkesi ve doğrudan savaşta olduğu yaşayan ülkelerin bütün ordularındaki toplam güç büyük beyaz sayılarla gösterilir; kamera dışında kalan birlikler de toplama dahildir. Savaş gerekçesi hazırlamak tek başına sayıları açmaz. Tarafsız ülkeler, seçili olsalar veya başka bir ülkeyle savaşsalar da görünmez; son düşman düştüğünde sayılar yeniden gizlenir. Online oyuncuların her biri kendi ülkesinin savaş ilişkilerine göre bu filtreyi görür. Sağ üstteki genel toplam ve kayıp tablosu barışta da kalır. Bu değerler ülke başına gerçek can oranlarından hesaplanır. Para/bakım kuralları kaldırıldı, başlangıç toprağının %70’inde teslim olma eklendi ve son haberlerin sıralaması düzeltildi. Düşen ülke durumu isteğe bağlı `countries[id].capitulated` alanıyla saklanır; eski kayıtlar alan olmadan açılır, yeni oda paketleri alanı kayıpsız taşır. Düşmüş ülkeye yaşayan birlik eklenmiş bozuk durumlar reddedilir.

Dünya kuralları için 9 yeni otomatik test eşik sınırını, ana toprağın yabancı fetihle telafi edilememesini, eşit payda kararlı kazanan seçimini, aynı anda düşüşleri, kayıt/oda dönüşümünü ve parasızlık kaynaklı kaybın kaldırılmasını kapsar. İlgili 63 dünya motor/kayıt/kodlayıcı testi ve tam 503 oyun + 61 oda testi geçti. Gerçek Chromium’daki 5 akış grubunda Fransa seçimi, para arayüzünün kalkması, eski sıfır paralı 357 kara birliğinin canının korunması, %70 eşik sonrası ülke devri ve yeniden yükleme, düşmüş AI ülkesinin kalıcı durumu ve iki oyunculu ters sonuç ekranları doğrulandı. 390 px görünüm taşmadı; yakalanmamış sayfa hatası yoktu. Büyük beyaz ülke toplamları için ayrıca **6 Chromium akış grubu** geçti: Fransa’nın ekran dışındaki koloniyel yedeği dahil toplamı, Almanya sayısı, güncel kamera karesinde doğru ülke/toprak, dokunmatik yakınlaştırma ve 390 px görünüm, gerçek online ev sahibi/misafir sayaçları ve aynı zaman damgasındaki kayıp güncellemesi. Ekran görüntüleri incelendi. Dünya haberlerinde en yeni 10 kaydın gösterimi ayrıca geçti. Fiziksel cihaz veya Safari testi değildir.

Savaşta görünürlük filtresinden önce beyaz ülke toplamları açık derleme, motorun 180 saniyede ürettiği 600 birlik ve 10 savaş içeren durumla ayrıca ölçüldü. 1024 × 768 dokunmatik / DPR 2 / Chromium 4× CPU yavaşlatması, ses açık, 1× hız ve 10 saniyelik örnekte **27,0 FPS**, kare aralığı p95 **73 ms** çıktı; yaklaşık 10,06 gerçek saniyede 10 oyun saniyesi ilerledi. Savaş sırasında birlik sayısı 600 kaldı, kayıplar 61’den 70’e çıktı. Canvas 724 × 492, ses üst sınırı 12; taşma ve JavaScript hatası yoktu. Fiziksel tablet veya bütün donanımlarda sabit FPS garantisi değildir.

Savaşta görünürlük filtresi ayrıca 19 odaklı otomatik kontrol ve 7 Chromium akışıyla doğrulandı: barışta hiçbir beyaz sayı yok; gerçek 30 saniyelik gerekçe hazırlığında gizli kalıyor; açık savaş ilanında yalnız kendi ülken ve doğrudan düşmanların görünüyor. Seçili tarafsız ülke ve başka tarafların savaşı sayıları açmıyor. Online ev sahibi ile misafir kendi farklı düşman listelerini görüyor; aynı zamanlı barış/yeniden savaş/kayıp güncellemesi önbellekte eski sayı bırakmıyor. Sağ üst tablo korunuyor. Son tam oyun paketi 503/503, değişmeyen oda/depolama paketi 61/61 geçti; son Next.js üretim derlemesi başarılı.

## Tek oyunculu kayıt ve yaşam döngüsü

Aşağıdaki yerel kayıt kuralları bota karşı sefere aittir. Dünya biçimi **sürüm 1**'dir; klasik sürüm 8 ile ayrı bir şemadır:

- IndexedDB: **`xarmy:dot-front:world-1936`**, veritabanı sürümü 1.
- Nesne deposu: `data`; sefer anahtarı: `current`.
- Arazi: doğrudan `Uint16Array`, 712.800 hücre / **1.425.600 bayt**. JSON sayı listesine dönüştürülmez.

Ülke seçimi, takvim, rastgelelik tohumu, savaşlar, gerekçe süreleri, haberler, şehir sahiplikleri/üretimi, teslim olmuş ülke bilgisi, uyumluluk için eski bütçe alanları, destek saatleri, birlik canları/emirleri/yolları, taarruz planları ve sonuç saklanır. Kara koordinatları başlangıç atlasının karasında olmalıdır; uçaklar harita içinde denizin üzerinde olabilir. Şehir kimlikleri ve sabit coğrafi bilgileri, 92 ülke kaydı, sahiplik değerleri, ülke başına 600 birlik sınırı ve sayaçlar yüklenmeden önce doğrulanır. Gerçek yollar birlik başına en fazla 4.096 nokta taşır.

Kayıt çağrısı anında bağımsız bir kopya alınır; yazmalar sıraya girer, sonraki okumalar önceki yazmaları bekler. Böylece yavaş eski yazma daha yeni seferin üzerine sonradan geçemez. Açılış ve işlem için ortak **10 saniyelik** etkin işlem sınırı vardır; hata/zaman aşımında işlem iptal edilip bağlantı kapatılır. Kota veya izin hatası sonraki kayıtları kalıcı olarak bozmaz. Bozuk veya uyumsuz kayıt hata gösterir ve silinmez. Klasik `xarmy:dot-front:matches` kaydı, sonuçları ve diğer oyun kayıtları açılıp değiştirilmez.

Sefer yaklaşık **15 saniyede bir**, duraklatıldığında ve sekme gizlendiğinde kaydedilir; ayrıca **Seferi kaydet** düğmesi vardır. Gizlenme savaşı ve sesi durdurur. Geri dönünce geçen süre topluca uygulanmaz; kullanıcı devam ettirir. Sayfadan çıkışta çizim, olay dinleyicileri ve ses temizlenir. Depolama kapalıysa oyun bellekte oynanabilir, arayüz kayıt uyarısını gösterir.

## Kaynak yapısı ve çalıştırma

`app/games/dot-front/world/` altında sayfa/istemci girişi, sözlük ve stiller; `geography.ts` ile yerel atlas; `engine.ts`, `monthly-matching.ts`, `pockets.ts` ile kurallar; `battle.ts`, `input.ts`, `render.ts` ile Canvas yaşam döngüsü; `storage.ts` ve ilgili testler bulunur. Çevrim içi giriş/lobi, `online-session.ts`, `online-types.ts`, `online-protocol.ts` ve `commands.ts` de bu klasördedir; oda işlemleri `lib/dot-front-world-room.ts`, HTTP yolları `app/api/dot-front/world/rooms/` altındadır. Ortak denge, taarruz geometrisi ve ses modülleri Dot Front'tan kullanılır. Dünya sayfası gerektiğinde yüklenir; harita servisi veya yeni çalışma zamanı paketi gerektirmez. Tek oyunculu sefer ilk yüklemeden sonra ağ istemez; oda modu mevcut site API’si ve ortak oda deposuyla düzenli bağlantı ister.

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

`test:dot-front` dünya alt klasöründeki motor, iki insan, komut, paketleme ve istemci oturum testlerini de tarar; atlas JSON'unu derler. `test:dot-front-online`, ortak depo ve klasik odalarla birlikte `lib/dot-front-world-room.test.ts` dosyasını çalıştırır; ortam/fetch taklitleri dosyalar arasında yalıtılır. Atlası kaynak veriden yeniden üretmek gerekirse `python3 scripts/dot-front/generate-world-map.py` çalıştırılır; normal derlemede gerekli değildir. Mevcut Next.js dağıtım akışı, `public/dot-front/WORLD-MAP-SOURCES.md` ve ses lisans dosyalarıyla birlikte kullanılır. Yeni statik ana sayfa veya diğer oyun dosyalarının değiştirilmesi gerekmez.

## Hesaplama yükünü azaltan düzenlemeler

Yakın birlik aramaları sayısal hücre anahtarları kullanan bir uzamsal indeks üzerinden yapılır; aynı indeks çatışma ve işgal aşamalarında paylaşılır, ölen birlikler sonraki sorgularda atlanır. Barıştaki taraflar için gereksiz hedef/şehir mesafe taramaları çalıştırılmaz; saldırı bekleme süreleri yine ilerler. Birlik ve şehirlerin ülkeye göre grupları aynı simülasyon adımında AI ile üretim tarafından paylaşılır. Savaş ve üretim kuralları bu nedenle atlanmaz.

A* her aramada büyük nesne kümeleri oluşturmak yerine sınırlı, yeniden kullanılan sayısal çalışma dizileri kullanır. Deniz/kara maskesi değişmeyecek sefer dizileri, atlasla doğrulandıktan sonra açıkça kaydedilir; ayrı kara parçaları arasındaki imkânsız yollar aramaya başlanmadan elenir. Bu önbelleğe katılmayan değiştirilebilir test/özel haritalar eski davranışını korur: sonradan eklenen geçit görmezden gelinmez. Cephe çiziminde savaş ilişkileri sayısal bir tabloda, sınır geometrisi ise arazi sürümüne göre önbelleklenir; diplomasi değişikliği ayrıca tabloyu yeniler. Bu düzenlemeler daha az tekrar hesaplama amaçlar; aşağıdaki işlev kontrolleri tek başına FPS ölçümü değildir.

Haritanın değişmeyen görünümü ekran boyutuyla sınırlı **üç önbellek katmanında** tutulur: zemin, ülke çizgileri/seçimi ve şehir/ülke etiketleri. Kamera, yakınlaştırma veya ilgili görsel bilgi değişince gereken katman yenilenir; yalnız ordular hareket ettiğinde yazılar ve ülke çizgileri yeniden çizilmez. Canlı arazi sahipliği, savaş cephesi, ele geçirme ilerlemesi, birlikler ve atışlar ayrıca güncellenir; önbellek bunları dondurmaz. Ana Canvas piksel oranı dokunmatik cihazlarda en fazla **1**, masaüstünde en fazla **1,5** tutulur. Giriş koordinatları CSS boyutları ve dünya kamerasından hesaplanır.

## İki oyunculu güncellemenin doğrulama kapsamı

Yeni otomatik kontroller gerçek test dosyalarına göre ayrılır:

| Dosya/grup | Doğrulanan davranış |
| --- | --- |
| `world/humans.test.ts` | İki insanın bağımsız üretimi, asker/emir/diplomasi yetkisi, yapay zekâ saldırgan seçimi ve ortak sonuç |
| `world/commands.test.ts` | Sınırlı komut dizileri, gizli aktör reddi, yabancı seçimlerin atomik reddi, eski hedeflerin güvenli onayı, misafir harekât şeritleri |
| `world/online-protocol.test.ts` | Kayıpsız şehir beşlileri ve arazi farkları, atlas kimliği, iki insan/beraberlik, gerçek planlı 600 birlik, sınır aşımı ve bozuk veri reddi |
| `world/online-session.test.ts` | Ülke değişimi, sabit nesne kimliği, misafir niyeti, sıra/onay ve aynı paketle tekrar deneme, kontrol yarışından geri alma, gizli sekme, zaman aşımı ve temizleme |
| `lib/dot-front-world-room.test.ts` | 92 ülkenin kabulü, farklı ülke şartı, aynı anda katılma, oda erişimi, iki protokolün ayrılması, CAS/sıra yarışları, bağlantı yokluğu, ayrılma ve sonuç |

28 Kasım 2026 tarihinde son bütünleşik oyun/istemci paketi **477/477**, oda/depolama paketi **61/61** geçti; toplam **538 otomatik test**. Next.js üretim derlemesi, tür ve lint kontrolleri başarılı. Oda/depolama toplamı ortak depoda 11, klasik odalarda 26, dünya odalarında 24 testten oluşur. Son oturum testleri 413 sonrası üç toparlanma yolunu ve sunucuyla aynı altı rakamlı kod/43 karakterli erişim belirteci biçimini de kapsar.

Yerel üretim sunucusunda gerçek Chromium ile ülke seçicinin dört kontrol grubu geçti: **92 düğmenin her biri** seçildi ve başlat düğmesindeki ülke adı doğrulandı; Türkçe/ASCII ve ABD/SSCB araması, Enter, temizleme ve boş sonuçlar denendi; Türkiye seferi başlatılıp Japonya seçiliyken mevcut Türkiye kaydına devam edildi; 390 ve 834 piksel dokunmatik görünümlerde taşma görülmedi.

İki ayrı Chromium oturumundaki **yedi çevrim içi akış grubu** da geçti. Fransa ev sahibi ve Birleşik Krallık dokunmatik misafiri oda kurup katıldı, lobide ülkelerini değiştirdi ve barışta başladı. Misafir gerçek 30 saniyelik gerekçeden sonra savaş ilan etti. Her iki oyuncu tek ordu/grup seçti, ayrı şeritli harekât çizdi ve tek orduyu yeniden yönlendirdi. Misafir sayfayı yenileyince aynı duraklatılmış ülke, savaş, bütçe ve planlara döndü; iki tek oyunculu kayıt korunmuş kaldı. Gizlenme bildirimi ortak savaşı durdurdu ve ev sahibinin açık devam komutunu gerektirdi. 390 piksel sayfa 390 pikselde kaldı; misafir teslim olunca Fransa galibiyet, Birleşik Krallık yenilgi gördü. Yakalanmamış sayfa hatası yoktu; ilgili ekran görüntüleri incelendi.

Gizlenme testi tarayıcıdaki `document.hidden`/`visibilityState` ile gerçek olay işleyicileri üzerinden yapıldı; fiziksel sekme değiştirme ölçümü değildir. Dokunmatik etkileşimler Chromium benzetimidir. **Fiziksel tablet ve Safari testi yapılmadı.** Ayrı yerel HTTP doğrulaması yalnız teste ait odalarda 48 istekle yetki, ülke çakışması, yanlış mod kodu, emir/savaş ilanı onayı, ortak duraklatma ve teslim sonucunu geçti. Aşağıdaki eski test/FPS sonuçları çevrim içi performans ölçümü olarak yorumlanmamalıdır.

## İki oyunculu performans örneği

Yerel üretim sunucusunda, gerçek motorun 180 saniyede oluşturduğu **600 birlik ve 11 savaş** içeren bir oda iki Chromium sayfasında açıldı. 1024 × 768 dokunmatik görünüm/DPR 2, **1× oyun hızı**, kapalı ses ve yaklaşık 10 saniyelik örnekler kullanıldı. Ev sahibi ve misafir ayrı ayrı **4× CPU yavaşlatmasıyla** ölçülürken diğer taraf normal CPU hızındaydı; başka test çalışmadı.

| Ölçülen taraf | Çizim FPS | Uzun görev p95 | En uzun görev |
| --- | ---: | ---: | ---: |
| Ev sahibi | 26,03 | 113 ms | 114 ms |
| Misafir | 28,57 | 84 ms | 84 ms |

Örneklerin başında ve sonunda 600 birlik vardı; arada savaş kayıpları ve üretim sürdü, sefer ilerledi ve oda duraklamadı. Yakalanmamış sayfa veya konsol hatası görülmedi. Durum örnekleri yaklaşık 171–180 KB idi. Ağ izleyicisi dört HTTP 200 yanıtından sonra `ERR_ABORTED` kaydetti; kabul edilen durum sıraları ilerlemeyi sürdürdü, bu kısmi yanıtlar boyut ortalamasına alınmadı. Bu ölçüm fiziksel tablet, Safari, İnternet gecikmesi veya 3× hız testi değildir; ortalama çizim 30 FPS altında olduğundan bütün cihazlarda akıcılık garantisi verilmez.

## Önceki tek oyunculu sürümün doğrulaması

İki oyunculu dünya güncellemesinden önceki oyun/istemci paketi **418/418**, çevrim içi oda/depolama paketi **37/37** test geçti; toplam **455** test ve son iyileştirmeleri içeren Next.js üretim derlemesi başarılıdır. Dünya testleri atlasın 92/909 kimliğini, ada işaretlerini, kara yollarını, tarafsız toprak kısıtını, 30 saniyelik gerekçeyi, aylık ayrı çift seçimini, fiziksel işgali, kuşatmayı, üretim/bütçeyi ve sonuçları kapsar. Dünya motoru/iş yükü grubunun **26**, dünya kaydının **14**, dünya çiziminin **8** testi ve **yedi yeni optimizasyon regresyonu** bu genel sayının içindedir. Yeni regresyonlar ilgili gruplarla örtüşür; bu alt sayılar ayrıca toplamın üstüne eklenmez.

Optimizasyon öncesi ve sonrası motorlar, 180 oyun saniyelik seferde ve 600 birlikli durumdan sonraki 30 oyun saniyesinde aynı durum ve atış efektlerini üretti. Bu eşdeğerlik karşılaştırması son kıyı erken-eleme bağlantısı eklenmeden önce yapıldı. Son bağlantı ayrıca atlas kıyısının açık kaydı, adalara erişilemezlik ve değiştirilebilir haritaya sonradan geçit ekleme regresyonuyla doğrulandı. Diğer yeni kontroller barışta gereksiz taramaları, ölen savunmacının işgali engellememesini, tarafsız birlik etkisini, A* yol tercihlerini, savaş/işgal değişimlerinde aynı cephe geometrisini ve üç görünüm katmanının doğru yenilenmesini sınar.

Gerçek Chromium'daki sekiz dünya akışı grubu geçti: menüden/doğrudan rota ve yenileme; arama/liste/haritadan ülke seçimi; barış başlangıcı ve açık savaş ilanı; ayrı taarruz şeritleri; aynı ülke, savaş, bütçe, arazi ve planlarla Devam Et; 120. saniyede 20 farklı katılımcıyla 10 yeni savaş; dokunmatik kamera/tek birlik seçimi ve tam ekran alternatifi; depolama engelliyken oynamaya devam etme. Yakalanmamış sayfa hatası görülmedi. Masaüstü ve 390 × 844, 844 × 390, 834 × 1112 dokunmatik benzetiminde kontroller taşmadı; ilgili ekran görüntüleri ayrıca incelendi.

Gizli sekme kontrolü gerçek tarayıcıdaki `document.hidden` değeri ve `visibilitychange` işleyicisi denetlenerek yapıldı; fiziksel sekme değiştirme ölçümü değildir. Dokunmatik kontroller tarayıcı benzetimidir. **Fiziksel tablet ve Safari testi yapılmadı.** Klasik oyunun eski FPS tabloları bu daha büyük dünya haritasının performans ölçümü değildir.

Son çizim önbelleği ve dokunmatik DPR değişikliğinden sonra üç ek Chromium akışı geçti: savaş/ülke seçimi ve kamera kaydırmada katmanların yenilenmesi; doğal dokunmatik sıkıştırma sonrasında tek ordu seçimi ve üç ayrı şeritli ok çizimi; 390 piksel genişliğe geçince doğru seçim ve taşmayan sayfa. Bu akışlarda tarayıcı hatası görülmedi.

## Önceki tek oyunculu sürümün performans ölçümü

Aşağıdaki ölçüm ağ/oda eşitlemesi eklenmeden önceki tek oyunculu dünya sürümüne aittir; çevrim içi host/guest performansı değildir.

28 Kasım 2026 tarihinde aynı 180 oyun saniyelik Almanya kaydı, 600 birlikle başlayan yaklaşık 10 gerçek saniyelik bağımsız örneklerde ölçüldü. Chromium 1024 × 768 dokunmatik görünüm, cihaz DPR 2 ve 4× işlemci yavaşlatması kullandı; ses açıktı. Canvas dokunmatik sınırı nedeniyle 724 × 492 CSS/bellek pikselinde çizildi. Ölçüm sırasında başka tarayıcı veya test çalışmadı.

| Oyun hızı | İlk sürüm | Motor iyileştirmesi sonrası | Son çizim önbelleğiyle | Gerçekleşen simülasyon hızı |
| --- | ---: | ---: | ---: | ---: |
| 1× | Ölçülmedi | 12,52 FPS | 28,45 FPS | 0,995× |
| 3× | 4,16 FPS | 7,16 FPS | 19,56 FPS | 2,969× |

Birlikler hız kazanmak için silinmedi; aynı kayıt savaş ve üretim kurallarıyla ilerledi. Son ölçümlerde hata veya yatay taşma yoktu, sesler gerçekten çalındı ve eşzamanlı ses sınırı 12'de kaldı. Son görüntü sayacı ana Canvas'ın kare başındaki `setTransform` çağrısını sayar; önceki sayaç aynı karedeki tam ekran `fillRect` çağrısını sayıyordu. Her ikisi de çizilen kare başına bir çağrıdır.

3× stres örneğinde ortalama çizim hâlâ 30 FPS altında ve en uzun ana iş parçacığı görevi 229 ms idi; zayıf cihazlarda 1× tercih edilebilir. Bu sonuçlar fiziksel tablet, Safari veya bütün cihazlar için akıcılık garantisi değildir.

## 2 Aralık 2026 — Başkent ve barışta üretim düzeltmesi

Başkent şehrinin düşman tarafından gerçekten ele geçirilmesi, %70 arazi kaybından bağımsız teslimiyet nedenidir. Berlin ve Moskova, tamamlanmamış ele geçirme, yalnız zeminin boyanması, birden fazla saldıran, eşzamanlı başkent kaybı, kalan toprak/şehir devri, biten savaşların temizlenmesi ve eski kaydın sonraki adımda çözülmesi otomatik testlerle doğrulandı.

Yapay zekâyı barışta üretim dışında bırakan koşul kaldırıldı. İnsan Sovyetler Birliği, Almanya seçiliyken yapay zekâ Sovyetler Birliği ve online misafir Sovyetler Birliği senaryoları gerçek 0–60 saniye simülasyonuyla sınandı. Bu başlangıçlarda 92 ülkenin tamamı ilk kara takviyesini aldı; ikmali uygun ülkelerin ilk topçusu için de yer ayrıldı. Uçaklar 10 saniyelik süreyi korur; kara ve topçu çıkışları 60 saniyeden önce gerçekleşmez. İlk takviye işaretleri ve sıralama kayıt/oda kodlamasıyla aynen devam eder. 600 ordu ve yerel ikmal sınırları korunur; hazır üretimin kapasite nedeniyle beklemesi barış engeli değildir.

Son tam oyun paketi **555/555**, oda/depolama paketi **61/61** geçti. `npm exec tsc -- --noEmit --incremental false` ve `npm run build` başarılı. Bu değişiklikte diğer oyunların kaynakları değiştirilmedi.

Yerel üretim derlemesinde Chromium ile **6 tarayıcı akışı** geçti: Sovyetler Birliği seçilerek barışta yeni sefer, 60. saniyede barıştaki yapay zekâ Sovyetler Birliği takviyeleri ve kayıt/yenileme, ayrılan üretim yeri açıklaması ve serbest kalması, Moskova ele geçirildiğinde tam teslimiyet/devredilen şehirler/biten savaşlar, gerçek online odada ev sahibi galibiyeti ile Sovyet misafir yenilgisi ve diğer oyun sayfalarının açılması. Yakalanmamış sayfa hatası yoktu; 390 piksel misafir sayfasında yatay taşma görülmedi. Masaüstü ve dokunmatik ekran benzetimi kullanıldı; fiziksel tablet veya Safari testi yapılmadı.
