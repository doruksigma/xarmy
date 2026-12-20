# Dot Front Dünya 1936 haritası

Dot Front için üretilen yerel `world-data.json`, bu depodaki
`app/games/europa-war/strategy/map-data.json` atlasından türetilmiştir.
Europa War dosyaları ve çalışma zamanı değiştirilmez veya oyuna aktarılmaz.
Üretim: `python3 scripts/dot-front/generate-world-map.py`; Python standart
kütüphanesi yeterlidir. Oyun sırasında harici harita servisi kullanılmaz.

Kıyı ve temel alan geometrisi Natural Earth `ne_50m_admin_0_countries.geojson`
verisidir: https://github.com/nvkelso/natural-earth-vector.
Lisansı kamu malıdır: https://www.naturalearthdata.com/about/terms-of-use/.
Katkıcılar: Tom Patterson, Nathaniel Vaughn Kelso ve Natural Earth katkıcıları.
Orijinal kaynağın SHA-256 değeri:
`3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb`.
Türetilen dosya ayrıca kullanılan yerel atlasın SHA-256 değerini taşır.

Bu bir tarih atlası değildir. Güncel kıyı geometrisine yaklaşık 1936 ülke,
koloni ve bağımlı yönetim atamaları uygulanmıştır. Çin savaş ağaları tek tek
modellenmez; Mançukuo, Tibet, Sincan ve bazı koloni sınırları yaklaşık kesimlerdir.
909 şehir bölgesi gerçek tarihsel il sınırları değildir. Ayrıntılı kaynak ve
kapsam: `scripts/europa-war/WORLD-MAP-SOURCES.md`.

92 yönetim, gerçek ölçekli vektör kıyılarıyla korunur. Dünya koordinatları
`x = (boylam + 180) × 1.5`, `y = (85 − enlem) × 2.2`; boyut `540 × 330`.
Hareket ve kontrol 0.5 birimlik hücrelerle hesaplanır. Bu çözünürlükte hiçbir
hücresi kalmayan mikrodevletler için başkent konumunda yalnızca **bir kontrol
hücresi** ayrılır; vektör sınırı büyütülmez. Bu kartografik asgari işaretler
üretilen dosyanın `minimumMarkers` alanında açıkça listelenir. Bunlar gerçek
coğrafi alan veya ülke büyüklüğü iddiası değildir.

İkincil şehirlerin küçük ada ve koloni konumları da korunur: şehirden en fazla
0.75 birim uzaklıkta kendi yönetimine ait kara hücresi yoksa yalnızca bir
asgari kontrol hücresi ayrılır. Bu hücreler `cityAnchors` alanında şehir,
yönetim, hücre ve önceki sahip bilgisiyle kaydedilir. Mevcut başkent ve şehir
dayanakları önceden korunur; başka bir şehir bunları devralamaz. Böylece
örneğin bir Pasifik adasında üretilen birlik başka kıtadaki en yakın büyük
kara parçasına taşınmaz. Vektör adaları ve gerçek şehir koordinatları büyütülmez
veya değiştirilmez.

Deniz hücreleri kara hareketine kapalıdır. Dağ bölgeleri ülkeyi erişilemez
yapmaz; arazi türleri hareket maliyetini artırır. Süveyş bölgesi Mısır
mülkiyetinde, Britanya kontrolündedir. Panama Kanal Bölgesi ABD'ye,
Cebelitarık Britanya'ya aittir. Oyun bütün ülkeleri barış halinde başlatabilir;
bu başlangıç diplomasi kuralı 1936'da gerçekte hiçbir savaş olmadığı anlamına
gelmez. HOI4 oyun dosyası, doku veya modeli kullanılmaz.

## Arazi çizimleri

Dünya Seferi'nin kabartma katmanı, kamu malı Natural Earth **Shaded Relief
50m, 2.0.0** verisinden üretilir. Kaynak https://naturalearth.s3.amazonaws.com/50m_raster/SR_50M.zip
SHA-256 `ff810f5f2747463fd8ffa612b23e5f5e5d593a345218976872b6749610976ab7`.
Gölgelendirme atlasın 85° K – 65° G aralığına uyarlanır. Deniz tonları kıyıya
uzaklıktan türetilir. Bu katmanlar hareket ve ikmal hesaplarını değiştirmez.

Altı klasik haritadaki yerleşim, tarla, yol, dağ, orman ve köprüler oyuna özgü
çizimlerdir. Kaynak, oyundaki hücreler ve şehir konumlarıdır. Yol ve tarlaların
harekete etkisi yoktur. İki çizim betiği de yalnızca geliştirme sırasında kullanılır.
Önceden hazırlanmış WebP dosyalarıyla oynamak için haricî servis gerekmez.

Depo kökünde, Node.js 24 ve proje bağımlılıklarıyla yeniden üretmek için
```sh
node app/games/dot-front/art/atlas.mjs /tmp/SR_50M.tif
node_modules/.bin/tsc app/games/dot-front/terrain.ts --target ES2022 --module commonjs --skipLibCheck --outDir /tmp/df-art-gen
node app/games/dot-front/art/fields.mjs /tmp/df-art-gen
```
