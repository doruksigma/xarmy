# Ballfront · Blender 3.6 model araçları

## Windows'ta ilk çalıştırma

ZIP paketini bir yazılabilir klasöre çıkar. PowerShell'i `build.cmd` dosyasının bulunduğu klasörde aç. Proje içinde bu klasör `ballfront/tools/blender`.

```powershell
.\build.cmd --check
.\build.cmd
.\build.cmd --preset turkey-sentry-map
```

Başlatıcı önce `C:\Program Files\Blender Foundation\Blender 3.6\blender.exe --version` kontrolünü yapar. Ardından Blender'ın kendi Python yorumlayıcısında `bpy` sürümünü, arka plan modunu ve glTF 2.0 eklentisini denetler. Beklenen satırda `bpy: 3.6.23 | background: True | glTF 2.0: OK` görünür. Bu işlem yereldir. Açık bir Blender penceresine bağlanmaz ve ağ bağlantısı açmaz. Model üretmek için sistem Python'u, pip veya Node.js gerekmez.

Farklı kurulumda geçerli PowerShell oturumu için yolu değiştirebilirsin.

```powershell
$env:BLENDER_EXE = 'D:\Blender 3.6\blender.exe'
.\build.cmd --check
```

## Dosyalar

Her çalıştırma ayrı bir arka plan sürecinde boş bir sahne oluşturur. Önce geçici bir klasöre kaydeder, kaydedilen Blender dosyasını yeniden açar, 3D nesne adlarını karşılaştırır ve glTF 2.0 ikili dosyasını bu sahneden üretir. İstenen testler geçince çıktıları `output` klasörüne taşır. Aynı isimli çıktılar yenilenir. Elle düzenlediğin dosyaları başka adla sakla veya `--out "D:\Ballfront Modelleri"` kullan.

| Şablon | Kullanım | Üçgen | Three.js çizim çağrısı |
| --- | --- | ---: | ---: |
| turkey-sentry | Ayrı parçalar ve sekiz malzeme ile düzenlenebilir Türk piyadesi | 7.278 | 18 |
| turkey-sentry-map | Aynı ölçülerde birleştirilmiş, köşe renkli harita modeli | 2.326 | 1 |

İkisi de statiktir. Blender'da yukarı +Z, ön −Y, Three.js'te yukarı +Y, ön +Z. Taban orijinde. Küre çapı 0,86 birimdir. GLB içinde zemin, kamera, ışık, dış doku bağlantısı veya Draco bağımlılığı yoktur. Üretilen dosyalar otomatik olarak oyuna yüklenmez. `public/ballfront` derlemede temizlendiğinden çıktı klasörü olarak kullanma.

## Three.js kontrolü

Ballfront'un mevcut Node.js 22+ bağımlılıklarını kullanır. Eksikse depo kökünde `npm --prefix ballfront ci` komutunu çalıştır. ZIP'i proje dışında kullanıyorsan bu testler için boş bir klasörde paketi açıp `npm install --no-save --package-lock=false three@0.180.0 playwright-core@1.66.1` çalıştırabilirsin.

```powershell
.\build.cmd --test
.\build.cmd --preset turkey-sentry-map --preview
node .\verify.mjs .\output\turkey-sentry.glb --preview
```

`--test`, Three.js GLTFLoader ile dosyayı okur. Biçim, yön, ölçek, geometri, malzemeler ve üçgen bütçesi kontrol edilir. `--preview` ayrıca kurulu Chromium, Chrome veya Edge kullanarak WebGL 2 ile modeli çizer ve PNG kaydeder. Tarayıcı otomatik bulunamazsa `$env:CHROME` değerine tarayıcı yürütülebilir dosyasının tam yolunu ver. Test yalnızca yerel dosyaları kullanır.

## Yeni bir model üretme

1. `presets/turkey-sentry.json` dosyasını örneğin `presets/scout.json` adıyla kopyala. Renkler altı haneli sRGB biçimindedir. Küre için `segments` 16–64 aralığında dördün katı olmalıdır.
2. `sentry` tarifi hilal ve yıldız içerir. Farklı geometri için `recipes` altında bir Python modülü oluştur. Modülün `build(spec)` işlevi boş sahneye yalnızca MESH veya EMPTY nesneleri eklemeli. JSON'da `recipe` değerini uzantısız modül adı yap. Yalnızca güvendiğin Python tariflerini çalıştır.
3. `.\build.cmd --preset scout --preview` komutunu çalıştır. Yeni isimler küçük Latin harfiyle başlamalı, yalnızca küçük Latin harfleri, rakam, alt çizgi veya tire içermeli.

Linux'ta komut Blender 3.6'nın kurulu olduğu klasör üzerinden de çalışır.

```sh
"$BLENDER_EXE" --version
"$BLENDER_EXE" --background -noaudio --factory-startup --disable-autoexec --python-exit-code 1 --python ./generate.py -- --preset turkey-sentry --preview
```

## Oyunda kullanılan Blender modelleri

Aşağıdaki komutları deponun `ballfront` klasöründe çalıştır. Örnek şablonlardan farklı olarak bu betikler oyun kaynaklarının üzerine yazar. Önce düzenlediğin dosyaları koru. Betikler düzenlenebilir sahneleri `tools/blender/output` içine, tarayıcıya gönderilecek modelleri `src/models/assets` içine kaydeder. Oyuna eklemek için GLB dosyalarını kaynak kodla birlikte sakla. Bir sonraki Vite derlemesi bunları paketler.

| Betik | Blender sahnesi | Oyun dosyası | İçerik |
| --- | --- | --- | --- |
| `regiment.py` | `field-kit.blend` | `field-kit.glb` | Küre, gözler, dört miğfer biçimi, subay üniforması ve piyade donanımı |
| `arsenal.py` | `arsenal.blend` | `arsenal.glb` | Dört kara aracı ve silahı, iki uçak, üç deniz aracı, iki kule, iki namlu ve ortak pervane |
| `architecture.py` | `architecture.blend` | `architecture.glb` | Evler, anıtlar, askerî ve sanayi tesisleri, viyadük, ağaçlar ve dağlardan oluşan 30 parça |

Windows PowerShell'de yalnızca yenilemek istediğin betikleri çalıştır.

```powershell
$env:BLENDER_EXE = 'C:\Program Files\Blender Foundation\Blender 3.6\blender.exe'
& $env:BLENDER_EXE --version
& $env:BLENDER_EXE -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 -P tools/blender/regiment.py
& $env:BLENDER_EXE -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 -P tools/blender/arsenal.py
& $env:BLENDER_EXE -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 -P tools/blender/architecture.py
```

Linux'ta `BLENDER_EXE` değişkenini Blender 3.6 çalıştırılabilir dosyasına ayarla. Üç kitaplığı sırayla yenilemek için şu komutları kullan.

```sh
"$BLENDER_EXE" --version
for script in regiment arsenal architecture; do
  "$BLENDER_EXE" -b -t 2 --factory-startup --disable-autoexec --python-exit-code 1 -P "tools/blender/$script.py" || break
done
```

- `figurines.py` dosyasını `regiment.py` çağırır. Subay şapkasını, ceketi, piyade kemerini, çantaları veya tüfeği değiştirince `regiment.py` çalıştır. Blender sahnesinde farklı başlıklar aynı küre üzerine oturur. Birini incelerken diğerlerini gizleyebilirsin. `src/models/field-kit.ts` ülke renklerini uygular ve aynı biçimdeki üniformaların geometri tamponlarını paylaşır.
- `arsenal.py` hareketli parçaları ayrı tutar. Yerel konumları her eksende −1 ile +1 arasında tut. Dışa aktarımın sonundaki `compact()` adımı `KHR_mesh_quantization` ile konumları 16 bit, normalleri ve köşe renklerini 8 bit saklar. Renklerin alfa kanalı yüzey parlaklığıdır. `src/models/arsenal.ts` bunu Three.js malzemesine aktarır. Kule, namlu, pervane, palet, bayrak ve mürettebat konumlarını `src/Models.tsx` ile uyumlu tut.
- Dünya haritasındaki 14 ek parça bölgesel yapıları ve bitkileri temsil eder. Pagoda, Machiya, Stupa, Durbar, Adobe, Kasbah, Mission, Capitol, Deco, Stilts, Tukul, GreatCourt, Palm ve Acacia aynı GLB içinde bulunur. Bayrak ve üniforma renklerini istemci üretir.
- `architecture.py` nesneleri Blender'da yan yana gösterir. Harita ise aynı geometriyi birçok noktada kullanır. Dizilim için uygulanan nesne dönüşümlerini tepe koordinatlarına işleme. Yeni bir parçayı `src/scene/architecture.ts` listesindeki adıyla kaydet ve `src/scene/landmarks.tsx` içindeki yerleşimini kontrol et.

## Menü manzarası

`dawn.py` dağları, ağaçları, vadiyi ve ön plandaki araziyi Blender Cycles ile çizer. `-- draft` seçeneğiyle önce `tools/blender/output/dawn-study.png` dosyasında 1280 × 640 önizlemeyi kontrol et. Seçeneksiz çalıştırınca düzenlenebilir `dawn.blend` ve 2880 × 1440 boyutunda `dawn.png` üretilir. Son komut için ImageMagick gerekir.

```sh
"$BLENDER_EXE" -b -t 4 --factory-startup --disable-autoexec --python-exit-code 1 -P tools/blender/dawn.py -- draft
"$BLENDER_EXE" -b -t 4 --factory-startup --disable-autoexec --python-exit-code 1 -P tools/blender/dawn.py
convert tools/blender/output/dawn.png -quality 91 src/scene/dawn.webp
```

PowerShell'de `"$BLENDER_EXE"` yerine `& $env:BLENDER_EXE`, ImageMagick 7'de `convert` yerine `magick` kullan. Menüye yalnızca `src/scene/dawn.webp` dosyasını ekle.

## Oyundaki modelleri doğrulama

Aşağıdaki testler gerçek GLB dosyalarını Three.js ile açar. Geometri, boyama, ülke çeşitleri, hareketli araç parçaları, yerel ölçek ve iki ayrıntı seviyesindeki yedek araç modelleri denetlenir. Betikler modeli yeniden üretmez. `ballfront` klasöründe Node.js 22 veya üzeriyle çalıştır.

```sh
npx --no-install tsx --test src/scene/field-kit.test.ts src/scene/arsenal.test.ts src/scene/architecture.test.ts src/scene/world-art.test.ts
npm run build
```
