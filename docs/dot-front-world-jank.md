# 1936 Dünya Seferi — aralıklı donmalar

Bu düzeltme yalnızca mevcut Dünya Seferi istemcisi, worker taşıması ve online gösterimini değiştirir. Savaş kuralları, üretim aralıkları, ülke başına 600 ordu sınırı, klasik mod ve diğer oyunlar korunur.

## Bulunan nedenler

- Online misafir, cooldown artışından görsel ateş üretirken her atıcı için bütün dünya ordularını filtreleyip sıralıyordu. Eşzamanlı atışlarda bu iş karesel büyüyordu. 15.000 orduluk, beş snapshot aralıkla eşzamanlı ateş içeren kontrollü Chromium tekrarında 7,6 saniyelik ana iş parçacığı durması yeniden üretildi. Bu kayıt tekrarı bir ağ gecikmesi veya fiziksel tablet ölçümü değildir.
- Misafir, her online snapshot üzerinde sıkıştırma açma, JSON çözümleme, doğrulama ve birlik nesnelerini hazırlama işlemlerini ana iş parçacığında yapıyordu.
- Tek oyunculu otomatik kayıt 15 gerçek saniyede bir bütün oyun durumunu ana iş parçacığında doğruluyor ve kopyalıyordu. Uzun Chromium ölçümünde kayıt zamanına denk gelen 96–104 ms uzun görevler görüldü. Oyunda beş saniyelik bir otomatik kayıt zamanlayıcısı yoktur.

## Değişiklikler

- Görsel ateşler için görünür ve yaşayan birliklerden yerel hedef indeksi hazırlanır. Bir online güncelleme en fazla 80 atıcı araması ve toplam 8.192 hedef kontrolü yapar. Hedefler mesafe ve kimlikle sıralanır; yoğun yığında bütçe biterse yalnızca incelenen hedeflerden görsel efekt seçilir. Gerçek hasar, asker sayısı, saldırı ve hareket emirleri değişmez. Savaş sisi gizli hedefi açığa çıkarmaz; tekneler ateş etmez.
- Yeni online çözümleme worker’ı aynı katı paket doğrulamasını kullanır. Sayısal veri aktarılabilir tamponlarla, değişen emir ve yollar farklarla aktarılır. Misafirin yaşayan nesne kimlikleri korunur. Duraklatma/kontrol bildirimi tamamlanmadan gelen durum uygulanmaz. Ev sahibi geri dönüşleri tam durum içerir; yerel simülasyonun yaptığı değişiklikler kanonik kayda sızamaz.
- Tek oyunculu kayıt, simülasyon worker’ındaki emir sırasına katılır. Doğrulama, değişmez kayıt kopyası ve IndexedDB yazımı worker’da yapılır. Disk işlemi sürerken simülasyon yeni emir ve adımları işlemeye devam eder; ayrı sonuç mesajı yazımın gerçekten tamamlandığını bildirir. Depolama hatası oyunu durdurmaz ve mevcut kayıt uyarısını gösterir.
- Kapanış, eski worker yanıtları, başarısız çözümleme, kayıt zaman aşımı ve workersız çalışma yolları korunur. Online kayıt tek oyunculu kaydın üzerine yazmaz.

## Doğrulama

Kontrollü online tekrar: aynı 15.000 orduluk iki kayıt, saniyede bir snapshot, her beş snapshot'ta eşzamanlı cooldown artışı; 834 × 1112 dokunmatik Chromium, DPR 2, 23 saniye ölçüm. CPU yavaşlatması uygulanmadı; aynı kamera ve görüntü ayarları kullanıldı. Bu testte ağ yanıtları yerel olarak tekrarlandı; gerçek oda eşitlemesi ayrıca aşağıdaki iki tarayıcı testiyle doğrulandı.

| Ölçüm | Önce | Sonra |
| --- | ---: | ---: |
| Ortalama RAF hızı | 17,56 FPS | 59,68 FPS |
| En uzun kare aralığı | 7.616,4 ms | 50,1 ms |
| En uzun ana iş parçacığı görevi | 7.609 ms | 50 ms |
| 50 ms ve üzeri görev sayısı | 13 | 1 |

- Tek oyunculu 36 saniyelik tekrarlar, iki otomatik kayıt anını kapsar. Ana iş parçacığında tam oyun `structuredClone` ve IndexedDB `put` çağrısı kalmadığı ölçüldü. Duraklatma sonrasında kayıt sonucunun gerçekten tamamlanması beklendi; oyun süresi birikmeden ve kaybolmadan yüklenir.
- `npm run test:dot-front`: 936/936 başarılı.
- `npm run test:dot-front-online`: 68/68 başarılı.
- `npm run build`, `tsc --noEmit`, Dünya Seferi ESLint ve `git diff --check`: başarılı.
- Gerçek Chromium, 390 × 844 dokunmatik benzetimi: 10/10 kontrol; kamera sonrası seçim, hareket, saldırı/savunma, çoklu seçim, duraklat/devam, aynı turda emir + kayıt, tam kayıt yükleme ve eski worker kapanışı.
- İki ayrı Chromium bağlamı, gerçek yerel HTTP oda sunucusu ve gerçek worker’lar: 6/6 kontrol; misafir emri, ev sahibinde uygulanma, eşit durum, duraklatma, iki tarafı yenileme ve devam.
- Yeni regresyon testleri: toplu ateş hesap sınırları, gizli hedefler, kayıt hatası sırasında devam eden simülasyon, bekleyen kayıt sonuçları, bozuk online veri, kontrol öncesi mutasyon olmaması, geç yanıtlar ve ev sahibinin tam geri dönüşü.

Fiziksel tablet/telefon ve Safari testi yapılmadı. Sabit FPS garantisi verilmez; yoğunluğa ve cihaza bağlı kısa kare gecikmeleri hâlâ mümkündür.
