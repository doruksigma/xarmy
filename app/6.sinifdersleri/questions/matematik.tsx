import React from "react";
import type { Question } from "./types";

const ondalik = { code: "MAT.6.1.5", topic: "Ondalık gösterim ve basamak değeri" };
const bolme = { code: "MAT.6.1.6", topic: "Kesir ve bölme ilişkisi" };
const problem = { code: "MAT.6.1.7", topic: "Kesir, ondalık gösterim ve yüzde problemleri" };
const uzunluk = { code: "MAT.6.1.8", topic: "Uzunluk ölçme" };

const ink = "#182f4a", blue = "#3267c6", mint = "#0f948a", amber = "#f5b644", pale = "#e0eafb";
const indices = (count: number) => Array.from({ length: count }, (_, i) => i);

function figure(alt: string, height: number, drawing: React.ReactNode) {
  return (
    <svg
      role="img"
      aria-label={alt}
      viewBox={`0 0 360 ${height}`}
      style={{ width: "100%", maxWidth: 510, height: "auto", display: "block", margin: "auto", background: "#f8fafc" }}
      fill={ink}
      fontFamily="Arial, sans-serif"
      fontSize={16}
      fontWeight={600}
      textAnchor="middle"
    >
      {drawing}
    </svg>
  );
}

function badge(x: number, y: number, width: number, label: string, fill = pale) {
  return (
    <g>
      <rect x={x - width / 2} y={y - 18} width={width} height={36} fill={fill} rx={8} />
      <text x={x} y={y + 5}>{label}</text>
    </g>
  );
}

// Equal-area parts, separated by a small gap for legibility at phone widths.
function pieces(x: number, y: number, width: number, n: number, shaded: number, color = blue) {
  return indices(n).map(i => (
    <rect key={i} x={x + i * width / n} y={y} width={width / n - 2} height={20}
      fill={i < shaded ? color : "#f1f5f9"} stroke={ink} strokeWidth={1} rx={2} />
  ));
}

export const matematik: Question[] = [
  // 1. tur
  {
    ...ondalik,
    figure: figure("2,3 ile 2,4 arası on eşit aralığa bölünmüş. K dördüncü, L yedinci işarettedir.", 108, <>
      <path d="M30 56H330" stroke={ink} strokeWidth={2} />
      {indices(11).map(i => <path key={i} d={`M${30 + 30 * i} 47v18`} stroke={ink} strokeWidth={2} />)}
      <circle cx={150} cy={56} r={6} fill={blue} /><text x={150} y={34} fill={blue}>K</text>
      <circle cx={240} cy={56} r={6} fill={mint} /><text x={240} y={34} fill="#00756e">L</text>
      <text x={30} y={89}>2,3</text><text x={330} y={89}>2,4</text>
    </>),
    prompt: "Sayı doğrusundaki aralıklar eşittir. K ve L sayılarını tam kısım ve ondalık kesirlerin toplamı biçiminde çözümleyin. K’den L’ye giderken hangi basamak değeri ne kadar artar?",
    answer: "Her adım 0,1 ÷ 10 = 0,01’dir. K = 2,34 = 2 + 3/10 + 4/100 ve L = 2,37 = 2 + 3/10 + 7/100 olur. Yalnız yüzde birler basamağının değeri değişir ve 3/100 artar.",
  },
  {
    ...ondalik,
    prompt: "Eşit kollu bir terazinin iki kefesinde 4,506 kg ve 4,056 kg yük var. İki ölçümdeki 5 rakamlarının değerlerini kesirle gösterin. Bu değerlerden biri diğerinin kaç katıdır? Denge için hangi kefeye kaç kilogram eklenmelidir?",
    answer: "5 rakamının değerleri ilk yükte 5/10, ikinci yükte 5/100 kg’dır. 5/10 = 50/100 olduğu için ilki diğerinin 10 katıdır. İkinci kefeye 4,506 − 4,056 = 0,450 kg eklenir.",
  },
  {
    ...bolme,
    figure: figure("A grubunda iki, B grubunda üç eş pide var. Her pide dört eş parçaya bölünmüş ve her birinin bir parçası mavi.", 166, <>
      {["A", "B"].map((name, col) => (
        <g key={name}>
          <text x={92 + 176 * col} y={27}>{name} grubu</text>
          {indices(2 + col).map(row => <g key={row}>{pieces(24 + 176 * col, 41 + row * 29, 138, 4, 1)}</g>)}
        </g>
      ))}
      <path d="M180 15v106" stroke={ink} strokeDasharray="4 4" />
      <text x={180} y={149} fontSize={14}>Mavi parçalar bir kişinin payıdır.</text>
    </>),
    prompt: "Her grupta dört kişi eş büyüklükteki pideleri eşit paylaşıyor. A ve B’de bir kişiye düşen pide miktarını bölme işlemi ve kesirle yazın. Aynı kuralı 7 pideyi paylaşan dört kişiye uygulayın ve payın neden bu değeri aldığını açıklayın.",
    answer: "A’da 2 ÷ 4 = 2/4, B’de 3 ÷ 4 = 3/4 pide düşer. Her pide kişiye 1/4 daha kazandırır. Pide sayısı payı, kişi sayısı paydayı verir. 7 ÷ 4 = 7/4 = 1 tam 3/4 pide düşer.",
  },
  {
    ...problem,
    figure: figure("16 litrelik dikdörtgen depo sekiz eş hacme ayrılmış, altı bölmesi suyla dolu. Şişe 0,75 litrelik.", 186, <>
      <rect x={31} y={17} width={118} height={128} rx={4} fill="#fff" stroke={ink} strokeWidth={2} />
      <rect x={32} y={49} width={116} height={95} fill="#84cff3" />
      {indices(7).map(i => <path key={i} d={`M31 ${33 + 16 * i}h118`} stroke={ink} strokeDasharray="4 3" />)}
      <path d="M149 49h48" stroke={blue} strokeWidth={2} />
      <text x={180} y={39} fontSize={14}>Su</text>
      <path d="M248 47h20v16q15 9 15 18v58h-50V81q0-9 15-18Z" fill="#d6f4ee" stroke={ink} strokeWidth={2} />
      <rect x={245} y={40} width={26} height={10} rx={2} fill={mint} />
      <text x={90} y={170}>Depo 16 L</text><text x={258} y={170}>Şişe 0,75 L</text>
    </>),
    prompt: "Depodaki eş bölmelerin mavi olanları suyla doludur. Mevcut suyun %25’i bahçeye, ardından 1,5 litresi temizliğe ayrılıyor. Kalan suyla şekildeki şişelerden kaç tanesi tamamen doldurulabilir?",
    answer: "Depoda 16 × 6/8 = 12 L su vardır. Bahçeye 12 × 25/100 = 3 L ayrılır. Temizlikten sonra 12 − 3 − 1,5 = 7,5 L kalır. 7,5 ÷ 0,75 = 10 şişe dolar.",
  },
  {
    ...problem,
    prompt: "Selen 240 TL’sinin 3/8’ini kitaba, kalan parasının %40’ını boya kalemlerine harcıyor. Artan parayla tanesi 12,50 TL olan defterlerden en fazla kaç tane alabilir? Kaç lirası kalır?",
    answer: "Kitap 240 × 3/8 = 90 TL tutar. Kalan 150 TL’nin %40’ı 60 TL’dir. Defterlere 90 TL kalır. Yedi defter 87,50 TL, sekiz defter 100 TL tuttuğundan en fazla 7 defter alır ve 2,50 TL’si kalır.",
  },
  {
    ...uzunluk,
    figure: figure("A ile B arasındaki kablo kanalı sırasıyla 4,2 m, 80 cm ve 1 500 mm uzunluğunda üç parçadan oluşuyor.", 168, <>
      <path d="M25 54H206V111H335" fill="none" stroke={mint} strokeWidth={7} strokeLinejoin="round" />
      <circle cx={25} cy={54} r={8} /><circle cx={335} cy={111} r={8} />
      <text x={26} y={83}>A</text><text x={335} y={89}>B</text>
      <text x={116} y={38}>4,2 m</text><text x={163} y={88}>80 cm</text>
      <text x={269} y={136}>1 500 mm</text><text x={81} y={151} fontSize={12}>Çizim ölçeksizdir.</text>
    </>),
    prompt: "A’dan B’ye yeşil kanal boyunca kablo döşenecek. Bağlantı için her iki uçta ayrı ayrı 15 cm fazlalık bırakılacak. 6 m 70 cm kablo yeterli mi? Farkı santimetreyle bulun ve neden bu birimle hesapladığınızı açıklayın.",
    answer: "4,2 m = 420 cm ve 1 500 mm = 150 cm. Kanal 420 + 80 + 150 = 650 cm’dir. İki uç için 30 cm eklenince 680 cm gerekir. 670 cm kablo 10 cm eksik kalır. Santimetre kullanınca tüm ölçüler tam sayılarla ifade edilir.",
  },
  // 2. tur
  {
    ...ondalik,
    figure: figure("Basamak çubuklarında birlerde bir, onda birlerde sıfır, yüzde birlerde dört, binde birlerde iki boncuk var.", 164, <>
      {["Birler", "Onda", "Yüzde", "Binde"].map((t, i) => (
        <g key={t} transform={`translate(${51 + 86 * i}, 0)`}>
          <path d="M0 14V102" stroke={ink} strokeWidth={3} />
          {indices([1, 0, 4, 2][i]).map(j => <rect key={j} x={-20} y={84 - j * 19} width={40} height={16} rx={8} fill={i === 3 ? blue : amber} />)}
          <text y={126}>{t}</text>{i !== 0 && <text y={145}>birler</text>}
        </g>
      ))}
      <path d="M15 103H345" stroke={ink} strokeWidth={4} />
    </>),
    prompt: "Her boncuk, bulunduğu çubuğun bir birimini gösteriyor. Mavi boncuklardan yalnızca biri onda birler çubuğuna geçirilirse gösterilen sayı nasıl değişir? İlk ve son sayıyı yazıp farkı paydası 1 000 olan kesirle açıklayın.",
    answer: "Başta 1 + 4/100 + 2/1 000 = 1,042 vardır. Sonra 1 + 1/10 + 4/100 + 1/1 000 = 1,141 olur. Taşınan boncuğun değeri 1/1 000’den 100/1 000’e çıkar. Artış 99/1 000’dir.",
  },
  {
    ...ondalik,
    prompt: "Bir karışıma 23 tane 1/100 litrelik ve 5 tane 1/1 000 litrelik ölçü su eklenmiştir. Kerem, toplamı 0,235 L buluyor fakat “2’nin değeri 2/100 L’dir.” diyor. Sonucu ve yorumunu ayrı ayrı değerlendirin.",
    answer: "23/100 + 5/1 000 = 230/1 000 + 5/1 000 = 235/1 000 = 0,235 L. Sonuç doğrudur. 23/100 = 2/10 + 3/100 olduğundan 2’nin değeri 2/10 L’dir. Yüzde birler basamağında 3 vardır.",
  },
  {
    ...bolme,
    prompt: "Üç masanın ilkinde 3 litre ayran 5 kişiye, ikincisinde 6 litre 10 kişiye, üçüncüsünde 9 litre 15 kişiye eşit dağıtılıyor. Bölme işlemlerini kesir olarak yazın. Dördüncü masada 25 kişinin aynı payı alabilmesi için kaç litre gerekir? Örüntüyü açıklayın.",
    answer: "3 ÷ 5 = 3/5, 6 ÷ 10 = 6/10, 9 ÷ 15 = 9/15. Üç kesir de 3/5’e eşittir. Kişi sayısı ve ayran miktarı aynı katına çıkınca kişi başına miktar değişmez. 25 kişi için 5 × 3 = 15 litre gerekir.",
  },
  {
    ...problem,
    figure: figure("Toplanan kâğıt kütleleri A sınıfı 18 kg, B sınıfı 24 kg ve C sınıfı 30 kg.", 166, <>
      <text x={180} y={23}>Toplanan kâğıt (kg)</text>
      {[18, 24, 30].map((n, i) => (
        <g key={n} transform={`translate(0,${39 + i * 37})`}>
          <text x={37} y={19}>6/{["A", "B", "C"][i]}</text>
          <rect x={66} width={n * 8} height={25} fill={[blue, mint, "#9363c5"][i]} rx={3} />
          <text x={86 + n * 8} y={19}>{n}</text>
        </g>
      ))}
    </>),
    prompt: "Grafikteki kâğıtların toplamının 1/6’sı ıslak olduğu için geri dönüşüme alınmıyor. Kalan kâğıtlar kilogramı 2,50 TL’den satılıyor. Gelirin %20’si taşımaya ayrılırsa okul kitaplığına kaç lira kalır?",
    answer: "Toplam 18 + 24 + 30 = 72 kg’dır. 72 ÷ 6 = 12 kg ayrılır. 60 kg kâğıttan 60 × 2,50 = 150 TL elde edilir. 150 TL’nin %20’si 30 TL’dir. Kitaplığa 120 TL kalır.",
  },
  {
    ...problem,
    figure: figure("İki tişörtlük paketin fiyatı A mağazasında 160 TL ve yüzde 25 indirimli. B’de bir tişört 85,50 TL, iki tişörtün toplamına üçte bir indirim var.", 158, <>
      {["A mağazası", "B mağazası"].map((name, i) => (
        <g key={name} transform={`translate(${93 + 174 * i},0)`}>
          <rect x={-81} y={10} width={162} height={137} rx={10} fill={i ? "#d9f6ef" : pale} />
          <text y={36}>{name}</text>
          <text y={66} fontSize={15}>{i ? "1 tişört 85,50 TL" : "2 tişört 160 TL"}</text>
          <path d="M-69 80H69" stroke={ink} strokeDasharray="4 4" />
          <text y={104} fontSize={14}>İki tişört toplamına</text>
          <text y={130}>{i ? "1/3 indirim" : "%25 indirim"}</text>
        </g>
      ))}
    </>),
    prompt: "İki mağazada da aynı tişört satılıyor. İki tişört alacak olan İpek hangi mağazayı seçerse kaç lira daha az öder? Her iki teklifin indirimli fiyatını gösterin.",
    answer: "A’da 160 × 25/100 = 40 TL indirimle 120 TL ödenir. B’de 2 × 85,50 = 171 TL’nin 1/3’ü 57 TL’dir. İndirimli tutar 114 TL’dir. B mağazası 120 − 114 = 6 TL daha ucuzdur.",
  },
  {
    ...uzunluk,
    figure: figure("Birer milimetrelik aralıkları olan cetvelde şerit 1 cm 5 mm ile 6 cm 8 mm işaretleri arasında.", 140, <>
      <rect x={14} y={55} width={332} height={73} fill="#ffedb5" stroke={ink} rx={5} />
      {indices(81).map(i => <path key={i} d={`M${20 + i * 4} 55v${i % 10 === 0 ? 26 : i % 5 === 0 ? 19 : 10}`} stroke={ink} />)}
      {indices(9).map(i => <text key={i} x={20 + i * 40} y={99} fontSize={15}>{i}</text>)}
      <text x={180} y={120} fontSize={14}>Santimetre</text>
      <rect x={80} y={16} width={212} height={23} fill={blue} />
      <path d="M80 39V77M292 39V74" stroke={blue} strokeWidth={2} strokeDasharray="4 2" />
    </>),
    prompt: "Şeridin başı sıfıra denk gelmiyor. En küçük aralık 1 mm olduğuna göre mavi şeridin boyunu milimetre cinsinden belirleyin. 1 m kurdeleden bu boyda en fazla kaç şerit kesilir ve kaç milimetre artar? Kesim kaybı yoktur.",
    answer: "Şerit 15 mm’de başlayıp 68 mm’de biter. Boyu 68 − 15 = 53 mm’dir. 1 m = 1 000 mm. 18 × 53 = 954 ve 19 × 53 = 1 007 olduğundan 18 şerit kesilir, 46 mm artar.",
  },
  // 3. tur
  {
    ...ondalik,
    figure: figure("Kartlarda 4, 7, 0 ve 3 rakamları var. Sıralama şablonunda ilk kutudan sonra virgül var.", 148, <>
      {["4", "7", "0", "3"].map((digit, i) => (
        <g key={digit} transform={`translate(${65 + i * 77},0)`}>
          <rect x={-25} y={10} width={50} height={52} rx={6} fill={i % 2 ? mint : blue} />
          <text y={45} fill="white" fontSize={26}>{digit}</text>
        </g>
      ))}
      {[59, 150, 227, 304].map(x => <rect key={x} x={x - 25} y={80} width={50} height={52} fill="none" stroke={ink} strokeWidth={2} strokeDasharray="4 3" rx={6} />)}
      <text x={105} y={123} fontSize={38}>,</text>
    </>),
    prompt: "Her kartı bir kez kullanarak 4 ile 4,1 arasındaki iki farklı sayıyı yazın. Küçük sayıdan büyük sayıya geçerken 7 rakamının basamak değeri kaç binde bir artar? Sayıların farkı da aynı mıdır?",
    answer: "Birler 4, onda birler 0 olmalıdır. Sayılar 4,037 ve 4,073’tür. 7’nin değeri 7/1 000’den 7/100’e çıkar, artış 63/1 000’dir. 3’ün değeri 27/1 000 azalır. Dolayısıyla sayıların farkı yalnızca 36/1 000’dir.",
  },
  {
    ...ondalik,
    figure: figure("Yüz eş karelik birim alanın altı tam sütunu ve yedinci sütunun dört karesi boyalı.", 196, <>
      {indices(100).map(i => (
        <rect key={i} x={17 + Math.floor(i / 10) * 17} y={13 + i % 10 * 17} width={17} height={17}
          stroke={ink} strokeWidth={0.8} fill={i < 60 ? "#7bc4f9" : i < 64 ? amber : "white"} />
      ))}
      <text x={272} y={58}>100 eş kare</text>
      <rect x={217} y={79} width={18} height={18} fill="#7bc4f9" stroke={ink} />
      <rect x={246} y={79} width={18} height={18} fill={amber} stroke={ink} />
      <text x={303} y={94} fontSize={14}>Boyalı</text>
      <rect x={217} y={119} width={18} height={18} fill="white" stroke={ink} />
      <text x={294} y={134} fontSize={14}>Boyasız</text>
    </>),
    prompt: "Büyük kare bir bütündür. Boyalı kısmı onda birler ve yüzde birlerin toplamı olarak yazın. Hedef, bütünün 7/10’unu boyamaktır. Kaç kare daha boyanmalı? Bu işlemde yüzde birler basamağı neden küçülür?",
    answer: "Altı sütun 6/10, kalan dört boyalı kare 4/100 eder. Toplam 0,64’tür. 7/10 = 70/100 olduğundan 6 kare daha gerekir. 4 + 6 = 10 tane yüzde bir, bir onda bir oluşturur. Yeni sayı 0,70 olur ve yüzde birler basamağı sıfırlanır.",
  },
  {
    ...bolme,
    figure: figure("Her satırda iki aynı büyüklükte pizza var. Birinci satırda dörde, ikinci satırda sekize bölünmüş. Her pizzanın bir dilimi renklendirilmiş.", 196, <>
      {[4, 8].map((n, i) => (
        <g key={n} transform={`translate(0,${49 + 98 * i})`}>
          <text x={66} y={6}>{n} kişi</text>
          {[176, 288].map(cx => (
            <g key={cx} transform={`translate(${cx},0)`}>
              <circle r={39} fill="#fff2d1" stroke={ink} strokeWidth={1.5} />
              <path d={`M0 0V-39A39 39 0 0 1 ${39*Math.sin(2*Math.PI/n)} ${-39*Math.cos(2*Math.PI/n)}Z`} fill={amber} />
              {indices(n).map(k => <path key={k} d="M0 0V-39" stroke={ink} transform={`rotate(${k * 360 / n})`} />)}
            </g>
          ))}
        </g>
      ))}
    </>),
    prompt: "Her satırdaki iki pizza belirtilen kişi sayısına eşit paylaştırılıyor. Koyu renkli dilimler bir kişinin payıdır. Bir kişinin payını her satır için bir pizzanın kesri olarak yazın. Aynı iki pizzayı 16 kişi paylaşırsa pay ne olur? Kişi sayısıyla pay arasındaki kuralı açıklayın.",
    answer: "İlk satırda 2 ÷ 4 = 2/4 = 1/2 pizza, ikinci satırda 2 ÷ 8 = 2/8 = 1/4 pizza düşer. 16 kişi için 2/16 = 1/8 pizzadır. Paylaşılan miktar aynıyken kişi sayısı iki katına çıkınca kişi başına pay yarıya iner.",
  },
  {
    ...problem,
    prompt: "Bahçıvan 96 çiçek soğanının 5/12’sini ilk gün, geri kalanların %25’ini ikinci gün dikiyor. Henüz dikilmeyenleri altışar tane alan kutulara koyuyor. Bir kutu 3,50 TL ise gerekli kutular kaç lira tutar?",
    answer: "İlk gün 96 × 5/12 = 40 soğan dikilir, 56 soğan kalır. İkinci gün 56 ÷ 4 = 14 tane dikilir. Kalan 42 soğan için 42 ÷ 6 = 7 kutu gerekir. Toplam 7 × 3,50 = 24,50 TL’dir.",
  },
  {
    ...problem,
    figure: figure("16 km’lik yürüyüş yolunun sekiz eş bölümünden ilk üçü yeşil. İlk mola üçüncü bölümün sonunda.", 136, <>
      <text x={180} y={25}>Parkurun tamamı 16 km</text>
      {pieces(21, 46, 320, 8, 3, mint)}
      <path d="M140 68v23" stroke={ink} strokeWidth={2} />
      {badge(140, 108, 110, "İlk mola")}
      <text x={41} y={89} fontSize={14}>Başlangıç</text><text x={319} y={89} fontSize={14}>Bitiş</text>
    </>),
    prompt: "Yürüyüşçüler ilk molayı eşit bölümlere ayrılmış parkurun işaretli yerinde veriyor. Sonra kalan yolun %40’ını yürüyorlar. Bundan sonra her yarım saatte 1,5 km yürürlerse mola vermeden kaç saatte bitişe varırlar?",
    answer: "İlk molaya kadar 16 × 3/8 = 6 km yürünür. Kalan 10 km’nin %40’ı 4 km’dir. Son 6 km için 6 ÷ 1,5 = 4 yarım saat, yani 2 saat gerekir.",
  },
  {
    ...uzunluk,
    prompt: "Bir sporcunun günlük koşu hedefi 2,35 km’dir. Isınırken koştuğu 700 m de bu hedefe dâhildir. Kalan yolu 250 m’lik bir pistte tamamlıyor. Kaç tam tur ve kaç metre daha koşmalıdır? Hedefi bir ondalık basamağa yuvarlasaydı koşusu kaç metre fazla olurdu?",
    answer: "2,35 km = 2 350 m. Isınmadan sonra 2 350 − 700 = 1 650 m kalır. Altı tam tur 1 500 m eder, 150 m daha gerekir. 2,4 km’ye yuvarlamak hedefi 2 400 m’ye çıkarır ve sporcu 50 m fazladan koşar.",
  },
  // 4. tur
  {
    ...ondalik,
    prompt: "Litre cinsinden bir ölçüm 1’den büyük, 2’den küçüktür. Virgülden sonra üç rakamı vardır. Onda birler basamağında 4 vardır. Yüzde birler basamağındaki rakam, binde birler basamağındaki rakamın iki katıdır. Son iki basamağın değerleri toplamı 63/1 000 L’dir. Ölçümü bulup çözümleyin.",
    answer: "63/1 000 = 6/100 + 3/1 000. Yüzde birlerde 6, binde birlerde 3 yer alır ve 6, 3’ün iki katıdır. Birler basamağı 1 olduğundan ölçüm 1 + 4/10 + 6/100 + 3/1 000 = 1,463 L’dir.",
  },
  {
    ...ondalik,
    figure: figure("Üç çeşit ağırlık var. Dört adet 1 kilogramlık, iki adet 1/10 kilogramlık ve beş adet 1/1 000 kilogramlık ağırlık bulunuyor.", 159, <>
      {["1 kg", "1/10 kg", "1/1 000 kg"].map((mass, i) => (
        <g key={mass} transform={`translate(${63 + 117*i},0)`}>
          <circle cy={32} r={15} fill="none" stroke={ink} strokeWidth={7} />
          <path d="M-40 37H40L51 97H-51Z" stroke={ink} strokeWidth={2} fill={["#cedefd","#d1f2e7","#ffdea6"][i]} />
          <text y={74} fontSize={15}>{mass}</text>
          {badge(0, 128, 89, [4, 2, 5][i] + " adet")}
        </g>
      ))}
    </>),
    prompt: "Şekildeki ağırlıkların tümü kullanılıyor. Toplam kütleyi kilogram cinsinden ondalık gösterimle yazın. Son gruptaki ağırlıklar aynı sayıda 1/100 kg’lık ağırlıklarla değiştirilirse toplam kaç kilogram artar?",
    answer: "Toplam 4 + 2/10 + 5/1 000 = 4,205 kg’dır. Son gruptaki 5/1 000 kg yerine 5/100 = 50/1 000 kg gelirse 45/1 000 = 0,045 kg artar ve 4,250 kg olur.",
  },
  {
    ...bolme,
    figure: figure("Reçel paylaşım tablosu. 5 kg dört kavanoza, 10 kg sekiz kavanoza, 15 kg on iki kavanoza, 25 kg bilinmeyen sayıda kavanoza paylaştırılıyor.", 176, <>
      <rect x={9} y={10} width={342} height={156} rx={8} fill={pale} />
      <rect x={9} y={10} width={342} height={36} rx={8} fill={ink} />
      <text x={95} y={34} fill="white">Reçel (kg)</text><text x={263} y={34} fill="white">Kavanoz sayısı</text>
      <path d="M180 46V166M9 76H351M9 106H351M9 136H351" stroke="#98b6de" />
      {[5, 10, 15, 25].map((n, i) => (
        <g key={n} transform={`translate(0,${67 + 30*i})`}>
          <text x={95}>{n}</text><text x={263}>{[4, 8, 12, "?"][i]}</text>
        </g>
      ))}
    </>),
    prompt: "Her üretimde reçelin tamamı kavanozlara eşit paylaştırılıyor. İlk üç satıra bakarak bir kavanoza düşen reçel kütlesi için bir genelleme yapın. Bu düzen sürerse soru işaretinin yerine hangi sayı gelir? Kesirlerden yararlanarak gösterin.",
    answer: "5 ÷ 4 = 5/4, 10 ÷ 8 = 10/8, 15 ÷ 12 = 15/12. Hepsi 5/4 kg, yani 1,25 kg’dır. Pay ve payda aynı katına çıktığında bölüm korunur. 25/20 = 5/4 olduğundan 20 kavanoz gerekir.",
  },
  {
    ...problem,
    figure: figure("120 biletlik daire grafiği sekiz eş dilime ayrılmış. Dört dilim tam, üç dilim öğrenci ve bir dilim davetiye.", 184, <>
      {indices(8).map(i =>
        <path key={i} d="M0 0V-77A77 77 0 0 1 54.447 -54.447Z" transform={`translate(92,92) rotate(${45*i})`}
          fill={i < 4 ? blue : i < 7 ? mint : amber} stroke="white" strokeWidth={2} />)}
      <text x={260} y={34}>120 bilet</text>
      {["Tam", "Öğrenci", "Davetiye"].map((label,i) => (
        <g key={label} transform={`translate(0,${55+36*i})`}>
          <rect x={198} width={21} height={21} fill={[blue,mint,amber][i]} rx={4} />
          <text x={231} y={17} textAnchor="start">{label}</text>
        </g>
      ))}
    </>),
    prompt: "Grafikte eş dilimlerle gösterilen biletlerin hepsi dağıtılıyor. Tam bilet 12,50 TL’dir. Öğrenciler tam bilet fiyatı üzerinden %40 indirim alıyor. Davetiyeler ücretsiz olduğuna göre toplam bilet geliri kaç liradır?",
    answer: "Bir dilim 120 ÷ 8 = 15 bilet gösterir. 60 tam bilet 750 TL getirir. Öğrenci bileti 12,50 − 5 = 7,50 TL’dir. 45 öğrenci 337,50 TL öder. Davetiyelerden gelir yoktur. Toplam 1 087,50 TL’dir.",
  },
  {
    ...problem,
    prompt: "Bir meyve suyu karışımının 3/5’i elma, %25’i vişne, kalanı nardır. Karışımda 1,8 L nar suyu kullanılmıştır. Karışımın tamamı 0,4 L’lik bardaklara doldurulursa kaç bardak gerekir?",
    answer: "3/5 = %60 olduğundan narın payı %100 − %60 − %25 = %15’tir. %15’i 1,8 L ise %5’i 0,6 L, tamamı 20 × 0,6 = 12 L’dir. 12 ÷ 0,4 = 30 bardak gerekir.",
  },
  {
    ...uzunluk,
    figure: figure("Bir duvarda yan yana dört çerçeve yerleştirilmiş. Her biri 42 cm genişliğinde. Aralarında 8 cm, iki kenarda 1,5 dm boşluk var.", 163, <>
      <rect x={8} y={43} width={344} height={72} rx={3} fill="#f1eadf" stroke={ink} />
      {indices(4).map(i => (
        <g key={i} transform={`translate(${32 + 78*i},0)`}>
          <rect y={53} width={62} height={52} rx={3} fill={pale} stroke={blue} strokeWidth={2} />
          <text x={31} y={84} fontSize={15}>42 cm</text>
        </g>
      ))}
      <text x={180} y={24}>Her ara boşluk 8 cm</text>
      {[102,180,258].map(x => <path key={x} d={`M${x} 30V78`} stroke={ink} strokeDasharray="3 3" />)}
      <path d="M20 93v30H48 M340 93v30H312" fill="none" stroke={ink} />
      <text x={48} y={145}>1,5 dm</text><text x={312} y={145}>1,5 dm</text>
    </>),
    prompt: "Şekildeki çerçeveler belirtilen boşluklarla tam olarak yerleştirildiğinde duvarın genişliği kaç metredir? Bir öğrenci dört çerçeve için dört ara boşluk sayarsa sonucu kaç milimetre hatalı olur?",
    answer: "1,5 dm = 15 cm’dir. Dört çerçevenin arasında üç boşluk vardır. Toplam 4 × 42 + 3 × 8 + 2 × 15 = 222 cm = 2,22 m’dir. Bir fazla boşluk 8 cm, yani 80 mm fazla ölçmeye yol açar.",
  },
  // 5. tur
  {
    ...ondalik,
    figure: figure("Üç koşucunun süreleri saniye cinsinden Ece 12,508, Can 12,58 ve Ada 12,085.", 146, <>
      {["Ece", "Can", "Ada"].map((name, i) => (
        <g key={name} transform={`translate(${62 + i * 118},0)`}>
          <rect x={-12} y={8} width={24} height={13} rx={3} fill={ink} />
          <circle cy={65} r={48} fill={ink} stroke={["#6798ea","#4ecdbf",amber][i]} strokeWidth={5} />
          <text y={65} fontSize={19} fill="white">{["12,508", "12,58", "12,085"][i]}</text>
          <text y={86} fontSize={13} fill="#caedff">saniye</text>
          <text y={138}>{name}</text>
        </g>
      ))}
    </>),
    prompt: "Kronometrelerdeki süreleri binde birler basamağına kadar yazarak birinciden sonuncuya doğru koşucuları sıralayın. 8 rakamı her sürede kaç saniyeyi gösterir? Bu değerlerin en büyüğü en küçüğünün kaç katıdır?",
    answer: "12,085 < 12,508 < 12,580 olduğundan sıralama Ada, Ece, Can olur. 8’in değeri Ada’da 8/100, Ece’de 8/1 000, Can’da 8/100 saniyedir. 8/100 = 80/1 000 olduğu için en büyük değer en küçüğün 10 katıdır.",
  },
  {
    ...ondalik,
    prompt: "Bir makinenin ayar değeri 3,4’tür. Tuşlardan biri değeri her basışta 1/100, diğeri 1/1 000 artırır. Toplam 12 kez tuşa basıldığında değer 3,448 olmuştur. Her tuşa kaç kez basılmıştır? Çözümünüzü binde birlerle gösterin.",
    answer: "Artış 3,448 − 3,400 = 48/1 000’dir. On iki basışın hepsi binde bir olsaydı artış 12/1 000 olurdu. Bir basışı yüzde bire çevirmek 9/1 000 ekler. 36 ÷ 9 = 4 kez yüzde bir, 8 kez binde bir tuşuna basılmıştır.",
  },
  {
    ...bolme,
    prompt: "Ali 5 ÷ 4 ve 9 ÷ 4 işlemlerinin sonuçlarını 1 tam 1/4 ve 2 tam 1/4 olarak yazıyor. Sonra “13 ÷ 4 işleminde kalan 1 olacağı için sonuç 3,1’dir.” diyor. İlk iki örnekten bir kural çıkarıp Ali’nin son yorumunu kesir ve ondalık gösterimle değerlendirin.",
    answer: "Pay 4 arttıkça sonuç 1 tam artar, kalan 1 ise kesir kısmı 1/4 olur. 13 ÷ 4 = 13/4 = 3 tam 1/4 = 3,25’tir. Kalan 1, dört eş paya ayrılır. Bu nedenle 1/10 olarak yazılamaz.",
  },
  {
    ...problem,
    figure: figure("Aynı sırt çantası iki mağazada da 250 TL. K mağazası önce yüzde 20, sonra indirimli fiyatın yüzde 10’u kadar indirim yapıyor. L mağazası tek seferde yüzde 30 indirim yapıyor.", 158, <>
      <text x={180} y={24}>Çantanın etiket fiyatı 250 TL</text>
      {badge(39, 64, 47, "K", "#ffdea6")}
      {badge(143, 64, 131, "Önce %20")}
      <path d="M216 64H235m-7-6 7 6-7 6" stroke={ink} strokeWidth={2} fill="none" />
      {badge(295, 64, 104, "Sonra %10")}
      {badge(39, 119, 47, "L", "#ffdea6")}
      {badge(212, 119, 270, "Tek seferde %30", "#d1f2e7")}
    </>),
    prompt: "K mağazasındaki ikinci indirim, ilk indirimden sonraki fiyat üzerinden yapılıyor. K’de kargo ücretsiz, L’de ise 3,50 TL’dir. İndirimlerin eşit olup olmadığını açıklayın. Kargo dâhil hangi mağaza kaç lira daha avantajlıdır?",
    answer: "K’de önce 250 − 50 = 200 TL, sonra 200 − 20 = 180 TL ödenir. Toplam indirim 70/250 = %28’dir. L’de %30 indirimle 175 TL’ye, kargoyla 178,50 TL’ye alınır. L mağazası 1,50 TL daha avantajlıdır.",
  },
  {
    ...problem,
    figure: figure("Bir fırının altı tepsisinden oluşan çizimde her tepside on iki kurabiye var, üç sıra ve dört sütun şeklinde dizilmiş.", 176, <>
      {indices(6).map(i => (
        <g key={i} transform={`translate(${14 + (i%3)*114},${10 + Math.floor(i/3)*82})`}>
          <rect width={104} height={74} rx={8} stroke={ink} strokeWidth={2} fill="#e1e7f0" />
          {indices(12).map(j => (
            <g key={j} transform={`translate(${17 + (j%4)*23},${15 + Math.floor(j/4)*22})`}>
              <circle r={9} fill="#f5bf76" stroke="#9e582b" />
              <path d="M-4 0h2 M1-4h2 M2 4h2" stroke="#76481c" strokeWidth={3} />
            </g>
          ))}
        </g>
      ))}
    </>),
    prompt: "Şekildeki kurabiyelerin 1/3’ü okul şenliğine ayrılıyor. Kalanların %25’i komşulara dağıtılıyor. Son kalanlar dörderli paketleniyor ve her paket 7,50 TL’den satılıyor. 70 TL gelir hedefine ulaşılıyor mu? Aradaki farkı bulun.",
    answer: "6 × 12 = 72 kurabiyenin 24’ü şenliğe ayrılır. Kalan 48’in %25’i 12’dir. 36 kurabiye, 36 ÷ 4 = 9 paket eder. Gelir 9 × 7,50 = 67,50 TL olur. Hedefe 2,50 TL eksik kalır.",
  },
  {
    ...uzunluk,
    figure: figure("Dikdörtgen bahçenin uzun kenarı 8,4 m, kısa kenarı 560 cm. Uzun kenarlarından birinde 18 dm genişliğinde kapı var.", 187, <>
      <rect x={76} y={39} width={240} height={98} rx={2} fill="#ddf4df" />
      <path d="M170 137H76V39H316V137H222" stroke={mint} strokeWidth={5} fill="none" />
      <path d="M170 137H222M170 130v14m52-14v14" fill="none" stroke={ink} strokeWidth={2} strokeDasharray="4 2" />
      <text x={196} y={25}>8,4 m</text><text x={36} y={94} fontSize={15}>560 cm</text>
      <text x={196} y={93}>Bahçe</text><text x={196} y={168}>Kapı 18 dm</text>
    </>),
    prompt: "Dikdörtgen bahçenin kapı boşluğu dışında kalan çevresine iki sıra tel çekilecek. Tel yalnızca 5 m’lik rulolarla satılıyor. Birleştirmelerde kayıp olmadığına göre en az kaç rulo alınmalıdır? Artan tel kaç santimetredir?",
    answer: "560 cm = 5,6 m ve 18 dm = 1,8 m’dir. Çevre 2 × (8,4 + 5,6) = 28 m’dir. Her sırada kapı boşluğu çıkarılır. 2 × (28 − 1,8) = 52,4 m gerekir. On rulo yetmez. 11 rulo ile 55 − 52,4 = 2,6 m, yani 260 cm artar.",
  },
];
