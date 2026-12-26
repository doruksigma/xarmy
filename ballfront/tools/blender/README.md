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

## Live field kit

From the ballfront directory, run Blender 3.6 in background mode with
`blender --background -noaudio --factory-startup --disable-autoexec --python-exit-code 1 --python tools/blender/regiment.py`.
It writes the editable master (overlaid shell variants) in output/field-kit.blend
and the self-contained shared kit in src/models/assets/field-kit.glb.
The renderer chooses a helmet profile and enamel colors for each of the 38
nation IDs across both scenarios, then adds flag artwork and animated eyes.
Low detail and network failures use the procedural geometry. Run
`npm test` to load the real GLB and check both vehicle LODs.
