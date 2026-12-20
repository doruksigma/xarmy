# Ballfront 1936 – World Conquest

Avrupa, Türkiye, Kuzey Afrika ve Sovyetler Birliği'nin batısını kapsayan, WebGL 2 ile çalışan gerçek zamanlı strateji oyunu. Oda başına en fazla 30 oyuncu katılır. Boş ülkeleri yapay zekâ yönetir.

## Birlikleri yönetme

- Her kara birliği ayrı bir topla başlar. Bir topa dokun veya **Ordu** panelinde **Çoklu seç** ile birkaç top seç.
- **Şehre gönder** ile kendi şehrini hedefle. Varışta şehirde bekleyen dost kara birlikleri tek topta birleşir. Şehirden geçmek birleşme başlatmaz. Birleşen birlikler kendi canlarını korur ve en yavaş birliğin hızında hareket eder.
- En az iki birlik içeren tek bir top seçip **Böl** düğmesine bas. **%25**, **%50** veya **%75** yeni topa geçecek payı belirler. Kesirler aşağı yuvarlanır ve her iki topta en az bir birlik kalır. Sekiz birlikten %25 ayırırsan yeni topta iki, eskisinde altı birlik olur.
- Komutan seçili toplara **Sınıra dağıt** ve **Otomatik saldır** emirlerini verir. Belirli bir cephe için haritadaki sınıra dokun. Saldırı için hedef ülkeyle savaşta olmalısın. Diplomasi panelinden gerekçe oluşturup 60 saniye sonra savaş ilan edebilirsin.
- Kamerayı sürükleyerek veya WASD ile kaydır, tekerlekle ya da iki parmakla yakınlaştır. Q ve E kamerayı döndürür, F başkente götürür, Esc menüyü açar.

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

**Hızlı Oyun** ve **Eğitim** tarayıcıdaki Web Worker içinde çalışır. Kayıtlar aynı sekmenin `sessionStorage` alanında tutulur. Sekmeyi kapatınca kayıt kaybolabilir.

**Oyuna Katıl** veya **Sunucu Oluştur** ile çevrim içi oynanır. Özel oda için davet kodunu ve varsa şifreyi paylaş. Site sürümünde komutları Next.js API'si doğrular ve oyun simülasyonunu sunucu istekleriyle ilerletir.

Vercel gibi birden fazla sunucu örneği çalıştıran ortamlarda ortak oda ve profil verileri için aşağıdaki değişken çiftlerinden birini sunucuda tanımla.

- `UPSTASH_REDIS_REST_URL` ve `UPSTASH_REDIS_REST_TOKEN`
- `KV_REST_API_URL` ve `KV_REST_API_TOKEN`

Anahtarları istemciye aktarma. Redis yapılandırılmadığında veriler tek Node.js sürecinin belleğinde tutulur. Sunucu yeniden başladığında kaybolur ve farklı süreçlerdeki oyuncular aynı odayı göremeyebilir.

## Bağımsız Socket.IO sunucusu

`ballfront/` içinde `npm ci` çalıştır. Geliştirmede `npm run dev`, yayında `npm run build` ardından `npm start` kullan. Varsayılan adres `http://localhost:4173`, sağlık kontrolü `/healthz`. Ters vekilde `/socket.io/` için WebSocket desteği aç ve `BF_ORIGIN` değerini sitenin dış adresine ayarla. Dinleme adresini `HOST` ve `PORT` belirler.

Bu sürüm sürekli çalışan bir Node.js süreci gerektirir. Canlı odalar ve sohbet bellekte tutulur. Profil, puan ve moderasyon kayıtları için `DATABASE_URL` ile tablo oluşturma izni olan PostgreSQL veya Supabase bağlantısı ver. Bağlantı tanımlanmazsa PGlite yerel olarak `.local/pg` dizinini kullanır. Konumu `BF_DB` ile değiştirebilirsin.

## Doğrulama

`ballfront/` içinde `npm test` birim testlerini, `npm run load` 30 istemcili yük testini çalıştırır. Tarayıcı testi için `CHROME` ile Chromium yolunu ve `BF_URL` ile çalışan sunucuyu belirleyip `npm run test:browser` çalıştır.

[Harita verileri ve kaynaklar](tools/MAP-SOURCES.md)
