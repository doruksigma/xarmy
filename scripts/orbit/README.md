# Yörünge · Son Sinyal

XARMY'nin bağımsız tek oyunculu uçuş oyunu. Adresi `/games/orbit`.
Üretimde Node 24 ile kökte `npm ci` ve `npm run build` çalıştırılır. `npm start`
ile açılır. Three.js ve oyun dosyaları yalnızca oyun açıldığında yüklenir.
Kayıt anahtarı `xarmy:orbit:v1`. Görev sonundaki ilerleme, istatistikler ve
hangar yükseltmeleri yerel olarak saklanır. Yarım kalan uçuş tekrar başlatılır.
WebGL 2 gerekir.

- 20 sefer görevi, 5 gök cismi, 5 yükseltme dalı. Görevi bitirmek,
  süre sınırını geçmemek ve gövdeyi en az %70 korumak birer yıldız verir.
- İlk görevden sonra Keşif açılır. Başarılı dönüşler yeni rota üretir.
  Sonraki hedefe her seferinde yeniden kilitlen. Sonsuz nöbette istasyonu
  koru. Her dalga daha çok avcı getirir.
- E ile rotaya kilitlen, R ile hedef değiştir, W/Shift ile hızlan,
  S ile yavaşla. Oklar veya sürükleme ile elle uç. Boşluk ya da sağ tık
  silahı ateşler. Yük veya kapsül 62 m içindeyse bağlantı için basılı tut.
  Q iyon darbesi, Esc duraklatma. Mobilde yön kolu ve aynı işlevli düğmeler var.
- `flight.ts` sabit 60 adımlı simülasyonu, `campaign.ts` görevleri ve kayıtları,
  `universe.ts` modelleri ve efektleri, `engine.ts` girdileri ve yaşam döngüsünü,
  `cosmos.ts` gökyüzünü, `telemetry.ts` göstergeleri yönetir. Uçuş sesi
  Web Audio ile kullanıcı etkileşiminden sonra üretilir.

## Doğrulama

Depo kökünde mevcut test araçlarını kullanmak için `npm ci --prefix ballfront`.
Bu bağımlılık yalnızca geliştirme testleri içindir. Ardından aşağıdaki komutları çalıştır.

```sh
ballfront/node_modules/.bin/tsx --test scripts/orbit/test.ts
npm run build
npm start -- --hostname 127.0.0.1 --port 3292
# Ayrı terminal
CHROME=/usr/bin/chromium ORBIT_URL=http://127.0.0.1:3292 node scripts/orbit/browser.mjs
```

## Model ve doku üretimi

Derlenmiş dosyalar `public/orbit/` içinde. Site derlemesinde Blender veya
Python gerekmez. Düzenlenebilir kaynaklar için kökte Blender 3.6.23 ile çalıştır.

```sh
mkdir -p ../orbit-build
blender -b --factory-startup --python-exit-code 1 -P scripts/orbit/ship.py -- --source ../orbit-build/ship.blend
blender -b --factory-startup --python-exit-code 1 -P scripts/orbit/outpost.py -- --work ../orbit-build
python3 scripts/orbit/space.py
```

Son komut NASA'nın kaynak görüntülerini kullanır ve NumPy, SciPy, Pillow gerektirir.
Kaynaklar `public/orbit/space/credits.txt` içinde. Orbitron ve Space Grotesk
yazı tipleri Fontsource 6.0.0 paketlerinden alınmıştır. OFL lisansları dosyaların
yanındadır. Kapak doğrudan oyunun Three.js sahnesinden alınmıştır.
