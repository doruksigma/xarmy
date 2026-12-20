# Ballfront 1936 – World Conquest

Avrupa, Türkiye, Kuzey Afrika ve Sovyetler Birliği'nin batısını kapsayan, WebGL 2 ile çalışan gerçek zamanlı strateji oyunu. Oda başına en fazla 30 oyuncu katılır. Boş ülkeleri yapay zekâ yönetir.

## Birlikleri yönetme

- Yeni oyunda başkentteki 10 asker haritada üzerinde **10** yazan tek bir topla temsil edilir. Alttaki şeritte her askerin türü ve canı ayrı görünür. Haritadan veya bu şeritten bir top seç. **Çoklu seç** ile başka topları seçime ekleyebilirsin.
- **Şehre gönder** ile kendi şehrini hedefle. Varışta şehirde bekleyen dost kara birlikleri tek topta birleşir. Şehirden geçmek birleşme başlatmaz. Birleşen birlikler kendi canlarını korur ve en yavaş birliğin hızında hareket eder.
- En az iki birlik içeren tek bir top seçip **Böl** düğmesine bas. **%25**, **%50** veya **%75** yeni topa geçecek payı belirler. Kesirler aşağı yuvarlanır ve her iki topta en az bir birlik kalır. 10 kişilik topta **%50** ile 5 asker seçili kalır. Şimdi bir bölgeye dokunursan sadece o beşli hareket eder. Aynı dost bölgesindeki birkaç topu seçip **Birleştir** ile yeniden toplayabilirsin.
- **Komutan** kutusunu açarak en fazla 10 seçili askere 250 karşılığında isimli bir komutan atayabilirsin. Aynı asker yalnızca bir komutana bağlıdır. Komutanı seçerek askerlerini tekrar çağırabilirsin. **Sınıra dağıt** ile haritadaki bir sınıra dokun ya da **Tüm sınırlara** bas. Birlikler ayrı mevzilere gider. **Otomatik saldır** savaş hâlindeki cephelerde ilerler. Saldırı için hedef ülkeyle savaşta olmalısın. Diplomasi panelinden gerekçe oluşturup 60 saniye sonra savaş ilan edebilirsin.
- Kamerayı sürükleyerek veya WASD ile kaydır, tekerlekle ya da iki parmakla yakınlaştır. Q ve E kamerayı döndürür, F başkente götürür, Esc menüyü açar.

## Karakterle gezinti

Başkent yakınındaki beyaz karaktere veya **Karakter** düğmesine dokun. **V** ile de görünümler arasında geçiş yapabilirsin. Karakter, kişisel bir harita gezgini olarak çalışır. Sefer sürer, birliklerin emirleri ve görüş alanı değişmez. Konumu yalnızca o anki oyun ekranında tutulur.

- **WASD** veya ok tuşlarıyla yürü, **Shift** ile koş, **Boşluk** ile zıpla. **Q/E** veya sürükleme ile bakış açısını değiştir, tekerlekle yaklaş. **F** başkent yakınındaki başlangıç konumuna döndürür.
- Telefonda sol hareket kolunu kullan. Diğer parmakla sürükleyerek kamerayı çevirebilir veya iki parmakla yakınlaşabilirsin. **Koş** düğmesini basılı tut veya **Zıpla** düğmesine dokun.
- Yakındaki karaya tıkladığında karakter o noktaya yürür. Denizden geçemez. **Haritaya dön**, **V** veya **Esc** ile ordu yönetimine dön.

Yeni coğrafyanın bölge numaraları önceki haritadan farklıdır. Eski haritadaki maçlar bu sürüme taşınmaz. Profil ve sıralama kayıtları aynı anahtarları kullanır.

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

**Oyuna Katıl** veya **Sunucu Oluştur** ile çevrim içi oynanır. **Menü** içinde **Ülke seç** listesinden boş bir ülkeyi seç ve **Ülke değiştir** düğmesine bas. Sefer devam eder ve önceki ülkeyi yapay zekâ devralır. Özel oda için davet kodunu ve varsa şifreyi paylaş. Site sürümünde komutları Next.js API'si doğrular ve oyun simülasyonunu sunucu istekleriyle ilerletir.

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
