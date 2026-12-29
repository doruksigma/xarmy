# Ballfront Dünya Seferi haritası

1 Ocak 1936 başlangıcında [Dünya atlasında](../src/world-atlas.json) **93 oynanabilir yönetim**, 6.120 kara ve 3.306 deniz bölgesi, 964 şehir işareti ve 389 liman bulunur. [Avrupa atlası](MAP-SOURCES.md) ayrı kalır. Her iki harita da oyun sırasında yerel dosyalardan okunur.

## Coğrafi girdiler

- [Dot Front dünya verisi](../../app/games/dot-front/world/world-data.json), 92 yönetimin 1936 için hazırlanmış ana hatlarını, yerleşimlerini ve arazi kodlarını sağlar. [Dot Front kaynakları](../../public/dot-front/WORLD-MAP-SOURCES.md) ile [ilk dünya atlasının kaynakları](../../scripts/europa-war/WORLD-MAP-SOURCES.md) bu verinin nasıl oluşturulduğunu açıklar. Kıyı geometrisi Natural Earth kaynaklıdır. `world-atlas.py` Danzig Özgür Şehri'ni ayrıca çizer ve savaş öncesi sınırlar için bölgesel düzeltmeler uygular.
- [Avrupa atlası](../src/atlas.json) yakınındaki bölgelerin yer adlarını sağlar. Diğer yerlerde en yakın aynı yönetime ait şehir adı kullanılır. `PROVINCES` tablosu belirli tarihsel bölgeleri ayrıca adlandırır.
- Natural Earth [nehir ve göl eksenleri](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_rivers_lake_centerlines.geojson) ile [gölgeli yer şekilleri](https://www.naturalearthdata.com/downloads/10m-raster-data/10m-shaded-relief/) kullanılır. Tom Patterson, Nathaniel Vaughn Kelso ve diğer Natural Earth katkıcılarının verileri [kamu malıdır](https://www.naturalearthdata.com/about/terms-of-use/). Yüzey gölgelendirmesi yalnızca görseldir. Kıyıya uzaklık dokusu oyunun kendi sınırlarından hesaplanır.

## Tarihsel denetim

Bu bölümdeki haritalar karşılaştırma amaçlıdır. Kaynak haritaların görüntüleri veya CShapes çokgenleri oyun paketine eklenmez.

- [CShapes 2.0](https://cran.r-project.org/package=cshapes), Nils B. Weidmann, Guy Schvitz ve Luc Girardin. [R paketinin 2.0 sürümü](https://cran.r-project.org/src/contrib/cshapes_2.0.tar.gz) GPL 2 veya sonraki sürümle dağıtılır. `cshapes_2_gw.topojson.xz` içinde 1 Ocak 1936'yı kapsayan kayıtlar bağımlı bölgelerle birlikte seçildi. Her kara bölgesinin merkezindeki yönetim, karşılık gelen `country_name` ve `owner` alanlarıyla karşılaştırıldı. Aynı tarih kesiti R'de `cshapes::cshp(as.Date("1936-01-01"), useGW = TRUE, dependencies = TRUE)` ile açılabilir.
- ABD Holokost Anı Müzesi'nin [1933 Avrupa](https://encyclopedia.ushmm.org/content/en/map/europe-1933) ve [1933 Almanya](https://encyclopedia.ushmm.org/content/en/map/germany-1933) haritaları, savaş öncesi Doğu Prusya, Polonya koridoru ve Danzig'in konumları için karşılaştırma sağlar.
- ABD Kara Kuvvetleri'nin tarih dizisindeki [Fransız Kuzey Afrikası](https://www.ibiblio.org/hyperwar/USA/USA-MTO-NWA/maps/USA-MTO-NWA-1.jpg), [Aralık 1941 Asya harekât alanı](https://www.ibiblio.org/hyperwar/USA/USA-CBI-Mission/maps/USA-CBI-Mission-1.jpg), [Pasifik'teki Japon harekât planı](https://www.ibiblio.org/hyperwar/USA/USA-P-Strategy/maps/USA-P-Strategy-1.jpg) ve [1942 Avustralya ikmal hattı](https://www.ibiblio.org/hyperwar/USA/USA-P-Strategy/maps/USA-P-Strategy-3.jpg) levhaları, liman ve ada gruplarının konumları için kullanıldı. Savaş yıllarındaki cephe çizgileri 1936'ya taşınmadı.

[Harita testleri](../src/world-atlas.test.ts) başlangıç yönetimlerini bölge kimliği yerine şehir adıyla denetler. Örnekler arasında Almanya'da Königsberg ve Breslau, Polonya'da Wilno ve Lwów, Litvanya'da Klaipėda, Finlandiya'da Viipuri ve Petsamo, Fransa'nın manda alanında Antakya ve Şam, İtalya'da Rodos ve Tobruk, Japonya'da Keijō ve Dairen, Birleşik Krallık'ta Hong Kong ve Tarawa, ABD'de Pearl Harbor ve Wake, Avustralya'da Rabaul bulunur.

## Ölçek ve sınırlamalar

- Harita 180° batı ile 180° doğu, 85° kuzey ile 65° güney arasını kapsar. Oyun koordinatları `x = boylam + 180` ve `y = 85 − enlem` olarak hesaplanır. Yüksek enlemlerde alanlar olduğundan geniş görünür. Antarktika oynanabilir alanın dışındadır.
- Bağımlı yönetimler, mandalar, nüfuz alanları ve denizaşırı topraklar oyun ölçeğine uyarlandı. 17 yönetim için `subjectOf` bağı tanımlıdır. Örneğin Fransız Hindiçini, Britanya Hindistanı, Hollanda Doğu Hint Adaları ve Filipinler ayrı oynanır. Birçok küçük sömürge doğrudan ilgili devletin rengiyle gösterilir. Bu model her yönetimin uluslararası hukuk statüsünü veya Çin'deki tüm yerel yönetimleri tek tek temsil etmez.
- Merkez karşılaştırması sınırın tamamını doğrulamaz. Özellikle Polonya sınırlarında, Karpatlar'da, Kuzey Afrika'da ve Kuriller'de bazı bölge merkezleri CShapes ile uyuşmaz. Oyun İskenderun Sancağı'nı 1936'da Fransız mandasında, Dairen'i Japon denetiminde gösterir. Küçük adaların ve Vatikan gibi yerlerin bir kısmı seçilebilmeleri için büyütülmüştür.
- Kara ve deniz, şehirler ve sabit tohumla oluşturulan noktalar çevresinde Voronoi hücrelerine ayrılır. Hücreler dönem konturlarıyla kesilir. İç çizgiler taktik bölgelerdir. Bazı eyalet adları ve alt sınırlar yaklaşık kalır. Ortak çizgiler binde bir oyun birimi hassasiyetinde saklanır. Dünya oyununda `europe` alanı bütün kara bölgelerini zafer hesabına dahil eder.
- İstanbul ve Çanakkale boğazları, Süveyş ve Panama için seyrüsefer koridorları açılır. Açık okyanusa bağlı 2.570 su bölgesi vardır. Hazar gibi kapalı sular ve kıyıdan ayrılmış küçük su parçaları bu hesaba girmez. Pasifik'te 180° meridyenini aşan 104 deniz bağlantısının iki parçası da su üzerinde kalır.

## Yeniden üretim

Hazır dosyalarla oynamak için coğrafi araçlar gerekmez. Yeniden üretmek için `ballfront` dizininde Python 3.12, Shapely 2.1.2 (GEOS 3.13.1), GDAL 3.10.3 ve Python araçları, Node.js 24 ve projenin kilitli npm bağımlılıkları kullanıldı. Aşağıdaki işlem atlası ve iki yüzey dokusunu yeniden yazar. Avrupa atlası ve Dot Front verisi depoda hazır olmalıdır.

```sh
work=$(mktemp -d)
python3.12 -m venv "$work/env"
"$work/env/bin/python" -m pip install shapely==2.1.2
curl -fL https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_50m_rivers_lake_centerlines.geojson -o "$work/rivers.geojson"
"$work/env/bin/python" tools/world-atlas.py "$work/rivers.geojson"
node tools/world-runtime.mjs
curl -fL https://naturalearth.s3.amazonaws.com/10m_raster/SR_HR.zip -o "$work/SR_HR.zip"
unzip -q "$work/SR_HR.zip" -d "$work/relief"
sh tools/world-textures.sh "$work/relief/SR_HR.tif"
node --import tsx --test src/world-atlas.test.ts
sha256sum src/world-atlas.json src/scene/world-relief.jpg src/scene/world-shelf.png
```

`atlas.py` nehir verisinin SHA-256 özetini denetler. Kullanılan `SR_HR.tif` sürümü 2.0.0, SHA-256 özeti `18d7e9171f860abd1108a5ac064946d15ad9b5b68d0644e97194e47ee4e93f5a` değerindedir. Aynı girdiler ve `19360101` tohumu ile yeniden üretilen atlas, aşağıdaki dosyayla bayt düzeyinde eşleşti. Görsel dosyaların kodlaması GDAL ve görüntü kütüphanesi sürümlerine göre değişebilir.

```text
c7357fc09f8eb4e87ccd0c77eddda2e8f8b1e128f42b013a75d05d2723beb7c2  src/world-atlas.json
4c9fa994fd84b8e58218cfd7df4f15f68805cde9ad07419d8a7b41962b71ce74  src/scene/world-relief.jpg
37b20a0b77bc00cb6b13397ee78fb5c5e5559439da70a1519a42056be32b0ce8  src/scene/world-shelf.png
```
