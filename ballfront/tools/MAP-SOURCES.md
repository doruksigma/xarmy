# Ballfront 1936 haritası

Harita yerel `src/atlas.json` dosyasından yüklenir. Tarayıcı ve sunucu aynı bölge merkezlerini, sınırları ve komşuluk grafını kullanır. Oynarken bir harita hizmetine bağlanılmaz.

## Kaynaklar

- Bu depodaki `app/games/dot-front/world/world-data.json` içindeki ülke konturları, şehirler ve arazi kodları. [Önceki haritanın kaynakları](../../public/dot-front/WORLD-MAP-SOURCES.md).
- Natural Earth, 1:10m [Admin 1 – States and Provinces](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_10m_admin_1_states_provinces.geojson), 1:50m [Admin 0 – Countries](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_admin_0_countries.geojson) kıyıları ve [Rivers + Lake Centerlines](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_rivers_lake_centerlines.geojson). Tom Patterson, Nathaniel Vaughn Kelso ve Natural Earth katkıcıları. [Kamu malı kullanım koşulları](https://www.naturalearthdata.com/about/terms-of-use/).

## Kapsam

- 25° batı ile 59° doğu, 28° ile 72° kuzey arası enlem ve boylamlar doğrusal olarak 145 × 100 oyun birimine dönüştürüldü. Kuzey haritanın üstündedir.
- 1936 sınırları ve manda alanları yaklaşıktır. Hatay, Fransız mandası içinde gösterilir. Finlandiya'nın Petsamo koridoru ile Çekoslovakya, Polonya ve Romanya'nın doğu sınırları oyun ölçeğine uyarlandı. Bazı mikrodevletler komşularıyla birleştirildi. Riyad haritanın dışında kaldığı için Suudi Arabistan'ın bölge karargâhı olarak Tebük kullanıldı.
- 35 ülke, 9.395 ele geçirilebilir kara bölgesi, 370 ana şehir, 28 ek yerleşim etiketi ve 84 liman bulunur. Avrupa zafer hesabına 7.575 kara bölgesi girer. Adalar ve bazı anklavlar aynı isim altında birden fazla parçaya ayrılır. Her parçanın konumunu, tıklama sınırını, komşuluğunu ve cephe çizgisini aynı coğrafi veri belirler.
- Natural Earth'ün idari çizgileri genelleştirildi ve 1936 ülke konturlarına kırpıldı. Türkiye için 1935 sayımındaki 57 vilayet ve 4 Ocak 1936'da yayımlanan [2885 sayılı kanun](https://www.resmigazete.gov.tr/arsiv/3197.pdf) dikkate alındı. 1 Ocak'ta İskenderun Sancağı Fransız mandasındadır. `turkey-1936.json` bugünkü il parçalarını dönem vilayetlerine bağlar. `period-names.json` ile `provincial-names.json` diğer ülkelerin bazı idari birleşmelerini ve dönem adlarını içerir. Günümüz sınırları geçmişte birden fazla ile bağlı ilçeleri bire bir ayıramaz. Birçok ülke için doğrulanmış tarihî idari geometri bulunmadığından sınırlar yaklaşık kabul edilmelidir.
- Her ülkenin 1.879 bölgeli temel haritadaki kara bölgesi sayısı beşle çarpıldı. Büyük idari parçalar, şehir merkezleri ve kıyı erişimi korunarak oyun için daha küçük bölgelere ayrıldı. Yeni çizgiler taktik sınırları gösterir. Tarihsel idari sınırların kaydı temel haritadır. 928 deniz bölgesi ve önceki merkezlerin kimlikleri korunur. Eski bir bölgenin taban geliri alt bölümleri arasında paylaşılır.
- Alt bölgelerin ülke ve eyalet adları üst bölgeden alınır. `districts` alanındaki beşli kayıtlar üst bölge numarasını, x ve y konumunu, arazi kodunu ve nehir işaretini tutar. Sınır çizgileri `strokes` içinde iki komşu bölge, ilk köşe ve çizim yönünü belirten işaretli köşe sayısıyla saklanır. Böylece her kenarın koordinatları yeniden yüklenmez.
- Voronoi örneklemesi yalnızca deniz ulaşım ağı ve kıyı uyumu için kullanılır. Harita noktaları ortak kenarları korumak için binde bir birim hassasiyetli fark dizileri şeklinde saklanır. Kara ve deniz sınır verileri tarayıcıda ve sunucuda aynı yöntemle çözülür.
- 928 su bölgesindeki komşu deniz merkezleri arasındaki hatlar su üzerinde kalır. Akdeniz, Atlantik, Baltık, Karadeniz ve Süveyş güzergâhı aynı ağa bağlıdır. Haritanın güneyde kesilmesi nedeniyle Basra ve Akabe körfezleri ayrı yerel sulardır. Hazar Denizi kapalıdır. Türkiye, Danimarka ve Mısır'da kısa feribot geçişleri kara grafına dahildir.

## Yeniden üretim

Hazır atlasla oyunu çalıştırmak için Python gerekmez. Haritayı yeniden üretmek için depo kökünden Python 3.12 ile aşağıdaki komutları çalıştırın. Betik dış dosyaların SHA-256 özetini doğrular ve sabit tohum kullanır.

```sh
python3.12 -m venv /tmp/bf-atlas
/tmp/bf-atlas/bin/pip install shapely==2.1.2
base=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
curl -fL "$base/ne_50m_admin_0_countries.geojson" -o /tmp/bf-earth.geojson
curl -fL "$base/ne_50m_rivers_lake_centerlines.geojson" -o /tmp/bf-rivers.geojson
curl -fL "$base/ne_10m_admin_1_states_provinces.geojson" -o /tmp/bf-prov.geojson
/tmp/bf-atlas/bin/python ballfront/tools/atlas.py /tmp/bf-rivers.geojson /tmp/bf-earth.geojson /tmp/bf-prov.geojson
```

## Üç boyutlu harita yüzeyi

[Tom Patterson ve Natural Earth, Shaded Relief, 1:10m](https://www.naturalearthdata.com/downloads/10m-raster-data/10m-shaded-relief/) kamu malıdır. [SR_HR.zip](https://naturalearth.s3.amazonaws.com/10m_raster/SR_HR.zip) dosyasını açtıktan sonra GDAL kurulu ortamda `ballfront` klasöründen `sh tools/board-textures.sh /dizin/SR_HR.tif` komutunu çalıştırın. Araç, mevcut atlasın enlem ve boylam aralığında bir gölgelendirme katmanı üretir. Kıyıya uzaklığı gösteren ikinci katmanı oyun sınırlarından hesaplar. Bu veriler yalnızca çizimde kullanılır ve oyun kurallarını değiştirmez.
