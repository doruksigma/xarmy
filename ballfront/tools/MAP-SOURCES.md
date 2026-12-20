# Ballfront 1936 haritası

Harita yerel `src/atlas.json` dosyasından yüklenir. Tarayıcı ve sunucu aynı bölge merkezlerini, sınırları ve komşuluk grafını kullanır. Oynarken bir harita hizmetine bağlanılmaz.

## Kaynaklar

- Bu depodaki `app/games/dot-front/world/world-data.json` içindeki ülke konturları, şehirler ve arazi kodları. [Önceki haritanın kaynakları](../../public/dot-front/WORLD-MAP-SOURCES.md).
- Natural Earth, 1:50m [Admin 0 – Countries](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_admin_0_countries.geojson) kıyıları ve [Rivers + Lake Centerlines](https://github.com/nvkelso/natural-earth-vector/blob/master/geojson/ne_50m_rivers_lake_centerlines.geojson). Tom Patterson, Nathaniel Vaughn Kelso ve Natural Earth katkıcıları. [Kamu malı kullanım koşulları](https://www.naturalearthdata.com/about/terms-of-use/).

## Kapsam

- 25° batı ile 59° doğu, 28° ile 72° kuzey arası enlem ve boylamlar doğrusal olarak 145 × 100 oyun birimine dönüştürüldü. Kuzey haritanın üstündedir.
- 1936 sınırları ve manda alanları yaklaşıktır. Hatay, Fransız mandası içinde gösterilir. Finlandiya'nın Petsamo koridoru ile Çekoslovakya, Polonya ve Romanya'nın doğu sınırları oyun ölçeğine uyarlandı. Bazı mikrodevletler komşularıyla birleştirildi. Riyad haritanın dışında kaldığı için Suudi Arabistan'ın bölge karargâhı olarak Tebük kullanıldı.
- 35 ülke, 398 şehir ve 89 liman yer alır. 2.237 kara bölgesinin 1.640'ı Avrupa zafer hedefine dahildir. İl sınırları şehir konumları çevresinde üretilen düzensiz Voronoi çokgenleridir. Tarihî idarî bölünmelerle bire bir eşleşmezler. Petrol sahaları ve arazi kuşakları yaklaşık konumlarıyla oyun dengesi için işaretlendi.
- 925 su bölgesindeki komşu deniz merkezleri arasındaki hatlar su üzerinde kalır. Akdeniz, Atlantik, Baltık, Karadeniz ve Süveyş güzergâhı aynı ağa bağlıdır. Haritanın güneyde kesilmesi nedeniyle Basra ve Akabe körfezleri ayrı yerel sulardır. Hazar Denizi kapalıdır. Türkiye, Danimarka ve Mısır'da kısa feribot geçişleri kara grafına dahildir.

## Yeniden üretim

Hazır atlasla oyunu çalıştırmak için Python gerekmez. Haritayı yeniden üretmek için depo kökünden Python 3.12 ile aşağıdaki komutları çalıştırın. Betik dış dosyaların SHA-256 özetini doğrular ve sabit tohum kullanır.

```sh
python3.12 -m venv /tmp/bf-atlas
/tmp/bf-atlas/bin/pip install shapely==2.1.2
base=https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson
curl -fL "$base/ne_50m_admin_0_countries.geojson" -o /tmp/bf-earth.geojson
curl -fL "$base/ne_50m_rivers_lake_centerlines.geojson" -o /tmp/bf-rivers.geojson
/tmp/bf-atlas/bin/python ballfront/tools/atlas.py /tmp/bf-rivers.geojson /tmp/bf-earth.geojson
```
