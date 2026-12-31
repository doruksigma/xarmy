# Ballfront 1936 – World Conquest

**Oyuna Katıl** ekranında **Avrupa** veya **Dünya** haritasını seç, ülkeni ara ve bir sefer başlat. Harita seçimi tek oyunculu kayıtları ve sunucu listesini değiştirir. Aynı odaya katılmak için aynı haritayı seçin. Oda başına 30 oyuncu katılabilir. Boş ülkeleri yapay zekâ yönetir. Oyun WebGL 2 gerektirir.

| 1 Ocak 1936 | Oynanabilir yönetim | Kara bölgesi | Takvimdeki olay |
| --- | ---: | ---: | ---: |
| Avrupa ve çevresi | 35 | 9.365 | 171 |
| Dünya | 93 | 6.120 | 262 |

Dünya haritası 17 bağlı yönetim, 964 şehir işareti ve 389 liman içerir. Pasifik'te deniz rotaları tarih çizgisini geçebilir. Bazı koloniler ve küçük adalar yöneten ülkeyle birlikte temsil edilir. Kara bölgeleri taktik oyun için oluşturulmuştur. [Avrupa haritasının](tools/MAP-SOURCES.md) ve [Dünya haritasının](tools/WORLD-SOURCES.md) kaynakları, yaklaşık sınırları ve üretim adımları belgelenmiştir.

## 1936–1945 seferi

Her iki haritada da tek sefer kuralı geçerlidir. Oyuncular ve botlar tarihsel teklifleri kabul veya reddedebilir. Üstteki tarihe dokunarak **Günlük**, **Takvim** ve bekleyen kararları aç. Olayları yıla göre süz ve **Haritada göster** düğmesiyle bölgeye git. Dünya takvimi Avrupa'daki 171 olayı da kapsar. [Takvimin tamamı](tools/CHRONICLE.md) ve [tarihsel kaynaklar](tools/HISTORY-SOURCES.md) çevrim dışı incelenebilir.

Bir oyun saniyesi iki takvim günüdür. İlk olay 7 Mart 1936'da Ren Bölgesi'nde değerlendirilir. Yerel maç durunca takvim durur. Çevrim içi maçta simülasyon sunucuda sürer. Her karar için 45 oyun saniyesi vardır. Bildirimi kapatırsan tarihe dokunarak geri dön. Zaman aşımında teklif reddedilir. Geçerli bir antlaşma veya önceki bir ret sonraki olayın uygulanmasını engelleyebilir. Gerekçe ve sonuç günlükte kalır.

Bir muharebe haberi tek başına toprak kazandırmaz. Bazı harekâtlar savaş başlatabilir veya mevcut birliklere emir verebilir. Botlar sahadaki güçlerini, görünür tehditleri, ilişkileri ve sürmekte olan savaşları hesaba katar. İşgalde askerî denetim değişir. Egemenlik önceki devlette kalır. İlhak, bağımsızlık veya toprak devri egemenliği de değiştirebilir. Eski Avrupa kayıtlarında geçmiş tarihler tekrar oynatılmaz.

Takvim girdileri `src/chronicle-data.ts` içinde tutulur. `src/chronicle-types.ts` ortak etki ve karar türlerini, `src/schedule.ts` harita kapsamını, `src/chronicle.ts` koşullar ile oyları, `src/chronicle-land.ts` bölge kurallarını yönetir. Yeni bir olay eklerken benzersiz kimlik, tarih, metinler, katılımcılar ve önkoşulları tanımla. Toprak değişiminde bölge eşlemesini ve üçüncü taraf kontrolünü sına. Takvim dizinini yenilemek için `ballfront/` içinde `node --import tsx tools/chronicle-index.mjs` çalıştır.

### Özel Operasyonlar

Sitede Avrupa haritasındaki **Özel Operasyonlar** düğmesi 10 seçenek açar. **Barbarossa Harekâtı** ile yerel bir cephe seç veya **Sunucu Oluştur** üzerinden 1941 odası aç. Hızlı eşleşme 1936 odalarında kalır. Eski kayıtlar kendi sınır ve birlikleriyle devam eder. Güncel başlangıç düzeni için yeni oyun aç.

**Barbarossa Harekâtı · 22 Haziran 1941** Almanya’nın 80, Sovyetler Birliği’nin 70 kara birliğiyle başlar. Onarlı ordular sınırda hazırdır. İlk 20 saniye kara birlikleri mevzi alabilir, ardından ateş açabilir. Hava ve deniz kuvvetleri bu sayılara dahil değildir. Başlangıçta aktif savaş Almanya ile Sovyetler Birliği arasındadır.

Haritada başlangıçtaki fiilî denetim gösterilir. Paris ve Fransa’nın Atlantik kıyısı, Benelüks, Danimarka ve Norveç anakarası Alman kontrolündedir. Güney Fransa, Korsika ve Fransız Kuzey Afrikası Vichy yönetimindedir. Slovakya ve Hırvatistan ayrı yönetimlerdir. Polonya, Baltıklar, Finlandiya sınırı, Romanya, Balkanlar, Hatay, Levant ve Tobruk için de 1941 başlangıcı uygulanır. 1936 atlası değişmez. Tarihî çizgiler mevcut bölgeler boyunca yaklaşık ilerler. Bir bölgeden küçük işgal cepleri ayrılamaz. Grönland’da ve bazı Müttefik mevkilerinde Britanya, Sollum’da İtalya ortak denetimi temsil eder.

**Kurgusal kısa görevler** tek oyunculudur. Trakya Hattı’nda kara bağlantısını koru. Kafkas Kalkanı, Batı Muhafızı, Kutup Nöbeti ve Ren Köprüleri’nde hedef şehri düşman saldırısına ve takviyelere karşı savun. Saar Taarruzu, Adriyatik Kapısı, Karadeniz Köprübaşı ve İberya Akını’nda hedefi ele geçirip belirtilen süre boyunca elde tut. Üssünü kaybetme. İlk ordu kartındaki kalkan konuşlanma, kılıç taarruz emri verir. Süreler oyun saatiyle ilerler.

## Birlikleri yönetme

- **Oyuna Katıl** ekranında ülke adına göre ara, kartları sırala veya haritadan seç. Sağ sütundan açık sunuculara, davet koduna ve yeni sunucu oluşturmaya ulaşabilirsin. Ülke kartındaki yönetim biçimi 1936 başlangıç bilgisidir.
- Sol altta **Hepsini seç** kara birliklerini seçer. **Hat kur** ile bir sınıra dokun. **Taarruz** ile savaşta olduğun bir ülkenin sınırını seç. **İlerle** mevcut cepheler için ilerleme emri verir. Harita katmanlarının tamamını sağ alttaki katman düğmesinden açabilirsin.
- Seçim varken **X** ek emirleri ve uygun topun bölme seçeneklerini açar, **H** durdurur, **C** seçimi temizler. Dar ekranlarda **Dur** emri ek emirler menüsündedir. Üstteki ülke kontrol oranına dokununca sıralama açılır.

- Üst çubuktaki **Eğit** kutusuna basınca bir piyade çıkar. Yanındaki **+** ilk piyadeyi hemen çıkarıp otomatik üretimi açar. Tekrar basınca durur. **Üretim** panelinde kara birliği kartına basınca o türden bir asker çıkar. Kartın altındaki **+** ve **−** her 10 oyun saniyesinde çıkacak birlik sayısını ayarlar. 0 otomatik üretimi kapatır. Kaynak yetmezse eksik miktar bekler, geçmiş turlardan borç birikmez. Şehir kaybedilirse bağlı üretim durur. Her ülke için tek bir plan var. Planı kaydettiğinde ve çevrim içi ortak oynadığında aynı sayılar korunur. **Özellikler ve toplu üretim** bölümünden tek seferde 1–10 birlik çıkarabilirsin. Kaynak bedeli ve güvenli tesis şartı geçerlidir. Uçak ve gemi kuyrukları doluyken de kara birlikleri üretebilirsin. Eski kayıtlardaki bedeli ödenmiş kara birlikleri, tesis güvenliyse oyun devam eder etmez çıkar.

- Her komutanın alt çubukta ayrı kartı var. Üst sırada ordu numarası, hedef ülkenin bayrağı ve mevcut asker sayısı görünür. Belirli bir ülke seçilmemişse kendi bayrağın görünür. Sol alttaki kalkanla sınır seç veya atanmış sınırı savun. Sağ alttaki kılıçlarla aynı cephede saldır. Kartın üstüne dokunarak o orduyu seç.
- Yeni kara birlikleri önce etkin emirli ordulardaki boşlukları doldurur. Takviyeler aynı emri izler. Mevcut orduların ortak emri varsa yeni kurulan orduya da geçer. Farklı cepheler varsa yeni ordunun hedefini karttan seç. **Dur** otomatik hareketi keser. Geçiş yolu kapalıysa yeni askerler yol açılana kadar bekler. Tek bir askere verilen ayrı emir diğer askerlerin görevini değiştirmez.

- 1936 seferinde başkentteki 10 asker haritada altında **10** yazan tek bir topla temsil edilir. Alttaki **Komutan** kutusuna dokununca ordular, askerlerin türleri ve canları görünür. Haritadan veya bu listeden bir top seç. Makas veya üç nokta düğmesi bölme, hareket ve çoklu seçim emirlerini açar.
- **Şehre gönder** ile kendi şehrini hedefle. Aynı bölgede duran aynı ülkeye ait kara birlikleri tek topta görünür. Altındaki sayı toplam asker sayısıdır. Bu kural şehir dışındaki bölgelerde de geçerlidir. Yoldan geçenler ve bölme emriyle ayırdığın gruplar ayrı görünür. Komutan sınır ve saldırı emirlerinde tek top içindeki askerleri kendisi ayırır. Askerler farklı bölgelere girdikçe her bölgede kendi sayıları görünür. Bunun için **Böl** komutuna gerek yoktur. Birleşen birlikler kendi canlarını korur ve en yavaş birliğin hızında hareket eder.
- En az iki birlik içeren tek bir top seçip **Böl** düğmesine bas. **%25**, **%50** veya **%75** yeni topa geçecek payı belirler. Kesirler aşağı yuvarlanır ve her iki topta en az bir birlik kalır. 10 kişilik topta **%50** ile 5 asker seçili kalır. Şimdi bir bölgeye dokunursan sadece o beşli hareket eder. Aynı dost bölgesindeki birkaç topu seçip **Birleştir** ile yeniden toplayabilirsin.
- Başlangıçtaki kara askerleri otomatik olarak **1. Ordu**’ya bağlanır. Yeni askerler önce boş yerleri doldurur. Her komutan en fazla 10 kara askerini yönetir. Yer kalmadığında yeni komutan ücretsiz atanır. Denizde taşınan kara askerleri de yer tutar. Uçaklar ve gemiler ayrı yönetilir. Bölme veya birleşme, komutan atamasını değiştirmez. Eski kayıt ilk kez açıldığında komutansız askerler de atanır.
- **Komutan** kutusunda ordu adına dokunarak orduyu seç. Kalem simgesiyle komutanı ücretsiz yeniden adlandırabilir veya görevden alabilirsin. Yeni gelenler otomatik atanır, görevden aldığın komutanın askerleri serbest kalır. En fazla 10 askeri seçerek 250 karşılığında özel bir grup da oluşturabilirsin. **Sınır** ile haritadaki bir sınıra dokun ya da **Tüm sınırlara** bas. Birlikler ayrı mevzilere gider. **Saldır** savaş hâlindeki cephelerde ilerler. Saldırı için hedef ülkeyle savaşta olmalısın. Diplomasi panelinden gerekçe oluşturup 60 saniye sonra savaş ilan edebilirsin.

## Komutan gelişimi ve cepheler

Karttaki madalya, orduya bağlı askerlerin seviyesini, moralini, ikmalini ve altı beceriyi açar. Her 100 XP bir puan kazandırır. Seviye 10'dan sonra kapasite yine 10 kara birliğidir. Ateş eden askerin ordusu 2 XP, isabet alan askerin ordusu 1 XP, işgale katılan her ordu bölge başına 15 XP alır. İlerleme ülkeye ve kalıcı ordu kimliğine bağlıdır. Eski bir kayıtta geçici bir komutanın hayattaki askerleri aynı orduya bağlıysa en yüksek doğrulanabilen gelişim korunur. Karışık birliklere aynı puan dağıtılmaz.

**Savaşlar → Cephelerim** görünür işgalleri yön, rakip ve kara komşuluğuna göre ayırır. Satıra dokunarak taktik kamerayı merkezle. Karttaki kopuk bağlantı işareti ikmalsiz askerleri ikmal haritasında gösterir. Bu işlemler ordunun emrini değiştirmez. **Dünya savaşları** sekmesi diğer savaşlara ve diplomasiye gider.

## Taktik harita

1936 seferi seçtiğin ülkenin başkentinde açılır. Özel operasyonlar kendi hedef bölgelerinde başlar.

- Tarihsel karar ve haberler tarihin altında görünür. Karar kartına basarak oylamayı, tarihe basarak olay günlüğünü açabilirsin. Karakteri ve ek yön tuşlarını sol üstteki simgelerden açıp kapatabilirsin.
- **Sağ tık** beyaz karakteri işaretlediğin yere yürütür. İki görünümde de yeni sağ tık hedefi değiştirir. WASD, oklar veya hareket kolu yürüyüşü devralır. Karakter sınırları ve denizleri geçebilir. Hareketi görüş alanını veya birlik emirlerini değiştirmez.
- **M** ile 3D ve taktik görünüm arasında geç. 3D görünümde sağ tuşla sürükleyerek kamerayı döndür, sol tuşla sürükleyerek haritada gezin. **Shift** ile koş, **boşluk** ile zıpla.
- Taktik haritayı sağ fare tuşuyla veya tek parmakla sürükle. Tekerlekle veya iki parmakla yakınlaştır. Kamerayı **Q/E** ile ya da iki parmağını döndürerek çevir.
- Birlik seçip hedefe dokunarak emir ver. Birlik seçili değilken başka bir ülkeye dokunarak diplomasiyi aç. Kesikli sarı oklar seçim kalktıktan sonra da yürüyüş bitene kadar rotayı gösterir.
- Mini haritada gitmek istediğin yere dokun. **F** başkente veya operasyon bölgesine döner. **Esc** menüyü açar.
- Sitede **Tam ekran** düğmesi ana menüde, oyun çubuğunda ve ayarlarda bulunur. Mobilde maça girerken tarayıcıdan tam ekran ve yatay yön istenir. Tarayıcı izin vermese bile oyun alanı sayfayı kaplar ve telefonu dik tutarken yatay gösterilir. Tarayıcı çubuğu görünür kalabilir. **Tam ekrandan çık** ile site gezinme çubuğuna dönebilirsin.

Avrupa 1936 haritasında 35 ülkeye dağılmış **9.365 kara bölgesi** var. Başlangıçta Yugoslavya 290, Romanya 292, Almanya 390, Türkiye 364 bölge yönetir. Her kara bölgesinin taban getirisi eşittir. Şehir ve bina katkıları ayrıca hesaplanır. 1941'de aynı bölgeler dönemin işgal durumuna göre el değiştirir.

Eski bir sefer açıldığında oyun kayıtlı haritayı otomatik olarak dönüştürür. Aynı idari alan içinde birleşen bölgelerde cephe çizgileri yaklaşık aktarılır. Aynı türden iki tesis birleşirse yüksek seviye korunur. Güncellemeden önce açık kalan çevrim içi sekmeyi yenile.

Oyun, ekranın yenileme hızını izler. Hedef 120 Hz destekli cihazlarda 120 FPS. Yoğun sahnelerde üç boyutlu görüntünün çözünürlüğü otomatik ayarlanır. Menü, yazılar ve dokunma alanları aynı ölçekte kalır. Uzaklaştığında küçük iç sınırlar sadeleşir. Eyalet ayrıntılarını görmek için haritaya yaklaş.

## Görüntü ve hareket

Askerler karşılaşınca aynı taraftan geçişlerini tamamlar. Oyun, birliklerin gerçek rotalarını değiştirmeden ekrandaki aralığı düzenler. Model, sayaç ve dokunma alanı birlikte hareket eder. Yinelenen sunucu onayları yürüyüş animasyonunu yeniden başlatmaz.

Blender 3.6 ile hazırlanan komutan, sancak, piyade, dokuz araç, bölgesel mimari, bitki örtüsü ve dağların üretim adımları [Blender kılavuzunda](tools/blender/README.md) yer alır. Menüdeki Alp manzarası önceden işlenir. Bayrak, karakterler ve araçlar Three.js ile hareket eder. Uzakta ve düşük kalitede daha hafif modeller kullanılır.

## Otomatik hava desteği

Hava kuvvetleri panelinde başlangıçta açık olan **Otomatik hava desteği** bütün üslerde geçerlidir. Kara birliklerin ateş açtığında menzildeki en yakın hazır bombardıman uçağı çatışmaya gider. Hedef bölgeye ulaştığında 12 saniye boyunca o bölgeye yapılan kara saldırılarının gücünü %20 artırır. Uçak birliklere doğrudan hasar vermez ve aynı bölgede birden fazla uçağın bonusları toplanmaz. **Yakın destek** emriyle önceden bölge seçebilirsin. Avcılar düşman uçaklarını önler veya bombardıman uçaklarına eşlik eder. Otomatik uçuşları kapatınca devam eden görevler tamamlanır. Fabrika ve havaalanı saldırılarını oyuncu yönetir.

## Yapay zekânın savaş kararları

Sitede **Hızlı Oyun** için başlangıç zorluğu **Kolay**. Ülke seçiminde **Bot** listesinden kolay, normal veya zor seçip **Tek oyunculu** ile başla. Kayıtlı maçın ve çevrim içi odanın zorluğu korunur. Botlar üretimde başkente kara bağlantısı bulunan tesislere öncelik verir.

Bot başına üretim sınırı, kontrol ettiği kara eyaleti sayısının 20’ye bölümünün aşağı yuvarlanmış değeridir. Örneğin 390 eyalette sınır 19 birliktir. Denizde taşınanlar, uçaklar, gemiler ve sıradaki siparişler aynı toplamdan düşülür. Uçak ve gemiler birlikte bu kontenjanın en fazla altıda birini kullanabilir. Başlangıçta, ülke devrinde veya toprak kaybında sınırı aşan birlikler silinmez. Bot ancak kontenjan açıldığında tekrar sipariş verir. Bu kural insan oyuncuları sınırlamaz. Botlar kaynak ve kontenjan varsa barışta da üretirler. Yeni askerler aynı karar turunda önce ulaşabildikleri orduların boşluklarını doldurur, sonra en fazla onarlı gruplar hâlinde cepheye gider. İkmal kesilirse botlar koridor açmaya veya kaybettikleri başkenti geri almaya çalışır. Özel görevlerde düşman, mevcut hazırlık süresinde ve savaş sırasında kendi kaynaklarıyla takviye toplar. Tarafsız ülkeler göreve karışmaz.

Botlar kolayda 16, normalde 10, zorda 6 oyun saniyesinde bir karar verir. İlk serbest savaş hazırlığı en erken sırasıyla 44, 26 ve 14 saniye sonra başlar. Gerekçe 60 saniye sürer. Farklı ülkeler aynı anda hazırlanabilir. Bot, yeni bir savaşı yalnızca kendisinden daha az kara bölgesi kontrol eden bir komşuya karşı başlatır. İlan öncesinde sınırı, toprak sayısını ve görünür savunmayı tekrar kontrol eder. Oyuncu istediği büyüklükte bir ülkeye savaş açabilir. Savunma, karşı saldırılar ve senaryoların zorunlu muharebeleri bu karşılaştırmadan bağımsızdır. Ayarlar `src/balance.ts` dosyasındadır.

## xarmygames.online kurulumu

Node.js 24 ile depo kökünde çalıştır.

```sh
npm ci
npm --prefix ballfront ci
npm --prefix ballfront run build:site
npm run build
npm start
```

`build:site`, `public/ballfront/` dizinini temizleyip yeniden oluşturur. Oyun istemcisi değiştiğinde bu adımı tekrarla. `/games/ballfront` sayfası `/ballfront/index.html` dosyasını açar. Yayında bu çıktıyı ve `/api/ballfront` rotasını birlikte içeren Next.js uygulamasını dağıt.

WebGL 2 ve donanım hızlandırma gerekir. Başlatma hatasında menüdeki **Yeniden dene** seçeneğini kullan. Görüntü kaybolduğunda yerel maç durur. Çevrim içi maç sunucuda sürer ve görüntü geri gelince durum yeniden alınır.

**Hızlı Oyun**, **Eğitim** ve yerel **Özel Operasyonlar** sitede Web Worker içinde çalışır. IndexedDB `ballfront:1936:campaigns` veritabanındaki `SOLO`, `TRAIN`, `THRACE` ve `EAST` yuvaları ile sekiz yeni görevin kendi koduyla tutulan kayıtları bu cihaz ve tarayıcı profiline aittir. Eski sekme kaydı doğrulanarak bir kez taşınır. Eski eğitim kaydında adım bilgisi yoksa dersler seçimden başlar. Yerel puanlar çevrim içi sıralamaya gönderilmez.

Kayıt 15 oyun saniyesinde bir, duraklatmada ve **Kaydet ve çık** sırasında yazılır. Sekmeyi kapatmadan önce menünün açılmasını bekle. Son geçerli kopya yedeklenir. Daha eski bir sekme yeni kaydı ezemez. Depolama kapalıysa geçici veriler sekmeyle birlikte kaybolur. Yazma hatasında maç açık kalır. Depolama izinlerini düzelttikten sonra yeniden dene. Ana menüden **Sefere devam et** kartını veya **Eğitim** düğmesini kullan.

Türkiye eğitiminde sırasıyla asker seç, **Komutan → Tümü**, **Sınıra dağıt**, **Üretim → Piyade**, bir kara komşusuna **Gerekçe oluştur**, aynı ülkeye **Savaş ilan et** ve **Otomatik saldır** emirlerini uygula. İlerleme kabul edilen işlemlerle kaydedilir.

### Trakya Hattı

Bu kurgusal kısa görev yalnızca site sürümünün ana menüsündedir. Türkiye'nin 10 kara askeri İstanbul'da başlar. İlk 60 saniyede 1. Ordu’nun kalkanına dokunup Bulgaristan sınırını seç. Savaş ilanından sonra Burgaz’dan hareket eden sekiz birliğe karşı Edirne’yi ve İstanbul’a uzanan kara hattını beş dakika savun. İki yedek Sofya’da kalır. Diğer ülkeler tarafsızdır.

Edirne düşer veya kara yolu kesilirse 45 oyun saniyesi içinde bağlantıyı geri kur. Limanlar bağlantı sağlamaz. İstanbul’u kaybedersen, toparlanma süresi biterse veya son anda hat kopuk kalırsa görev biter. Duraklatma, hazırlık ve savunma dahil bütün sayaçları durdurur. Sonuçta süreyi, kayıpları, kesintileri ve en başarılı komutanı inceleyebilir, **Tekrar oyna** ile yeniden başlayabilirsin.

### Çevrim içi odalar

Avrupa istemcisi `/ballfront/index.html` ve `/api/ballfront`, Dünya istemcisi `/ballfront/world/index.html` ve `/api/ballfront?theatre=world` kullanır. Oda, lobi, yeniden bağlanma anahtarı ve kayıtlar harita bazında ayrıdır. Dünya için yerel veritabanı `ballfront:1936:world:campaigns` adını taşır. Tek oyunculu seferlerde yetki Worker'dadır. Çevrim içi kararı sunucu doğrular.

Harita geometrisi modül düzeyinde önbelleklendiği için `tools/world-runtime.mjs` sunucu derlemesinden önce aynı kuralları Dünya atlasıyla ayrı modül ağacında hazırlar. `.world-runtime/` otomatik üretilir. Kaynakları `src/` ve `server/` içinde düzenle. `build:site` her iki harita için ayrı istemci ve Worker çıkarır.

Next sunucusu her oda için eşzamanlı emir ve durum sorgularını geliş sırasıyla, en çok 30 istek içeren gruplar halinde işler. Boş bir odada ilk grubun toplanması için 20 ms bekler. Koltuk ve ülke değişikliklerini ayrı işlemlerde tutar. İstemci geçerli oda sürümü varsa emirlerden sonra da yalnızca değişiklikleri alır. Bekleyen bir emir, takılan bir durum sorgusunu 180 ms sonra kesebilir. Rota denetiminin son durumunu odanın özel kaydıyla saklar. Arazi ve liman değişikliklerini kontrol eder, her sorguda sakin cephelerin rotalarını yeniden çizmez. Değişmeyen kara geçişlerinin geometrisini iki sınırlı önbellekte tutar.

Her istemci yalnızca kendi görüşünden üretilen durumu alır. Aynı sunucu örneğindeki sonraki sorgularda geçerli sürüm anahtarıyla değişen bölgeler, ülkeler ve birlik alanları gönderilir. Sunucu değişirse, yanıt kaybolursa veya oyuncu yeniden bağlanırsa tam görünüm döner. Geçici önbellek sunucu örneği başına en fazla 64 görünüm saklar ve 30 saniye kullanılmayanları sonraki sorguda kaldırır. Eski istemciler tam görünüm alabilir.

**Oyuna Katıl** veya **Sunucu Oluştur** ile çevrim içi oynanır. **Menü** içinde **Ülke seç** listesinden boş bir ülkeyi seç ve **Ülke değiştir** düğmesine bas. Sefer devam eder ve önceki ülkeyi yapay zekâ devralır. Özel oda için davet kodunu ve varsa şifreyi paylaş. Site sürümünde komutları Next.js API'si doğrular ve oyun simülasyonunu sunucu istekleriyle ilerletir.

**Ortak yönetim** için iki oyuncu da aynı odaya farklı boş ülkelerden girer. Sağ üstteki isim düğmesini aç ve arkadaşının yanındaki **Ülkeye davet et** düğmesine dokun. 90 saniye içinde kabul ederse ikiniz de davet edenin ülkesini, kaynaklarını ve ordularını yönetirsiniz. Önceki ülkeyi bot devralır. Her oyuncu ayrı bir yer kullanır. Bir ülkeyi en çok iki oyuncu paylaşır ve oda sınırı 30 kişidir. Oyunculardan biri ülke değiştirir veya ayrılırsa diğeri yönetimi sürdürür.

Vercel gibi birden fazla sunucu örneği çalıştıran ortamlarda ortak oda ve profil verileri için aşağıdaki değişken çiftlerinden birini sunucuda tanımla.

- `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_TOKEN`
- `KV_REST_API_URL` ve `KV_REST_API_TOKEN`

Anahtarları istemciye aktarma. Redis yapılandırılmadığında veriler tek Node.js sürecinin belleğinde tutulur. Sunucu yeniden başladığında kaybolur ve farklı süreçlerdeki oyuncular aynı odayı göremeyebilir.

## Bağımsız Socket.IO sunucusu

Avrupa için `/socket.io`, Dünya için `/world/socket.io` yollarını WebSocket bağlantılarına aç. Kısa bağlantı kesintisinde orduya verilen emirler üç oyun saniyesi korunur. Oyuncu dönmezse bot sonraki karar turunda yönetimi devralır.

`ballfront/` içinde `npm ci` çalıştır. Geliştirmede `npm run dev`, yayında `npm run build` ardından `npm start` kullan. Varsayılan adres `http://localhost:4173`, sağlık kontrolü `/healthz`. Ters vekilde `/socket.io/` için WebSocket desteği aç ve `BF_ORIGIN` değerini sitenin dış adresine ayarla. Dinleme adresini `HOST` ve `PORT` belirler.

Bu sürüm sürekli çalışan bir Node.js süreci gerektirir. Canlı odalar ve sohbet bellekte tutulur. Profil, puan ve moderasyon kayıtları için `DATABASE_URL` ile tablo oluşturma izni olan PostgreSQL veya Supabase bağlantısı ver. Bağlantı tanımlanmazsa PGlite yerel olarak `.local/pg` dizinini kullanır. Konumu `BF_DB` ile değiştirebilirsin.

## Doğrulama

Node 24 ve Chromium ile depo kökünden çalıştır. `build:site` öncesi üretilen dizinde başka yerel değişiklik bulunmadığından emin ol.

```sh
npm --prefix ballfront test
npm --prefix ballfront run build
git status --short -- public/ballfront
npm --prefix ballfront run build:site
npm run build
npm --prefix ballfront run load
```

İki ayrı terminalde `npm start` (3000) ve `npm --prefix ballfront start` (4173) ile sunucuları aç. Yerel sınamalar için uzak Redis ve PostgreSQL ortam değişkenlerini boş bırak. Üçüncü terminalde aşağıdaki komutları çalıştır.

```sh
cd ballfront
export CHROME=/usr/bin/chromium
export BF_SITE=http://127.0.0.1:3000
BF_URL=http://127.0.0.1:4173 npm run test:browser
BF_SOLO=1 BF_URL="$BF_SITE/ballfront/index.html" npm run test:browser
node tools/field-browser.mjs
node tools/waypoint-browser.mjs
node tools/landscape.mjs
node tools/graphics.mjs
node tools/campaign-browser.mjs
node tools/fronts-browser.mjs
node tools/academy.mjs
node tools/thrace-browser.mjs
node tools/site-browser.mjs
BF_WORLD=1 node tools/site-browser.mjs
node tools/world-browser.mjs
BF_DISPATCH=1 node tools/site-browser.mjs
node tools/site-load.mjs
BF_WORLD=1 node tools/site-load.mjs
node tools/history-browser.mjs
node tools/world-runtime.mjs && node --import tsx tools/decade.mjs
node tools/operations-browser.mjs
node tools/local-saves.mjs
```

- **decade** iki haritada da on yıl boyunca gerçek simülasyon adımlarını çalıştırır. Takvimde yanlış zamanda açılan, kaybolan veya sonuçlanmadan kalan bir karar olursa hata verir.
- **world-browser** Dünya haritasına geçişi, Japonya seçimini, Pasifik takvimini ve seferi yeniden açmayı sınar. **BF_WORLD=1** iki oturumlu site ve yük testlerini Dünya sunucusuna yönlendirir.
- **Tarayıcı** kontrolleri bağımsız Socket.IO istemcisini ve sitedeki yerel oyunu ayrı çalıştırır. **landscape** gerçek Next.js iframe'inde dokunmayı, portre dönüşümünü ve tam ekran reddini dener.
- **graphics** WebGL 2 kapalıyken açılışı, çizim hatasını ve bağlam kaybından dönüşü sınar. **site-browser** masaüstü ve dokunmatik Chromium oturumlarıyla aynı kilitli odada bölge devrini, ortak yönetim davetini, iki ismi ve yeniden bağlanmayı denetler. **history-browser** kapalı bir kayıt üzerinden Avusturya kararına ulaşır ve 1941 kaydının bağımsızlığını denetler.
- **campaign-browser** sekmeler arasında aynı üretimi ve emirleri karşılaştırıp örnek bir terfiyle madalyayı sınar. **fronts-browser** iki işgal ve bir ikmal kesintisi içeren test kaydı kullanır. **academy** yedi adımı gerçek süreyle uygular. **thrace-browser** uzun beklemeleri kısaltmak için kapatılmış görev kaydının zamanını ilerletir. Birim testleri savunmalı ve emirsiz görevleri başlangıçtan sona simüle eder.
- **local-saves** ayrı bir yerel Vite sunucusunda gerçek Worker ve IndexedDB ile hata, eski kayıt, yedek ve eşzamanlı yazma senaryolarını sınar. Bu araç profil isteğini yerelde yanıtlar. **load** bağımsız sunucunun 30 istemciyle komut ve durum aktarımını ölçer.

[Harita verileri ve kaynaklar](tools/MAP-SOURCES.md)
