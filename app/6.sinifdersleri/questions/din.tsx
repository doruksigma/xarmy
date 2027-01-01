import type { Question } from "./types";
import React from "react";

const ink = "#172f4a";
const teal = "#0b7069";
const rose = "#a13752";
const gold = "#efac3a";
const line = "#71879c";

function diagram(label: string, height: number, content: React.ReactNode) {
  return (
    <svg
      role="img"
      aria-label={label}
      viewBox={`0 0 400 ${height}`}
      style={{ display: "block", width: "100%", maxWidth: 510, margin: "auto", background: "#f8fafc" }}
      fill={ink}
      fontFamily="Arial, sans-serif"
      fontWeight={600}
      fontSize={17}
      textAnchor="middle"
    >
      {content}
    </svg>
  );
}

function caption(x: number, y: number, words: string, color = ink) {
  return <text x={x} y={y} fill={color}>{words}</text>;
}

function arrow(x: number, y: number, x2: number, y2: number, color = line) {
  const angle = Math.atan2(y2 - y, x2 - x) * 180 / Math.PI;
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`} fill={color}>
      <path d={`M0 0H${Math.hypot(x2 - x, y2 - y) - 6}`} stroke={color} strokeWidth={3} />
      <path transform={`translate(${Math.hypot(x2 - x, y2 - y)} 0)`} d="M0 0l-11 -6v12z" />
    </g>
  );
}

function pin(x: number, y: number, name: string, color = teal) {
  return (
    <g>
      <circle cx={x} cy={y} r={16} fill={color} />
      {caption(x, y + 6, name, "white")}
    </g>
  );
}

function moon(x: number, y: number) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <path d="M-3 -21A21 21 0 1 0 21 4A18 18 0 0 1 -3 -21" fill={gold} />
      <path d="M14 -22l3 7 7 2-7 2-3 7-2-7-7-2 7-2z" fill="#ffedb8" />
    </g>
  );
}

function bars(
  label: string, title: string, units: string[], counts: [number, number][],
  keys: [string, string],
) {
  const max = Math.max(...counts.flat());
  return diagram(label, 222,
    <>
      {caption(200, 23, title)}
      <path d="M15 157H385" stroke={line} strokeWidth={2} />
      {counts.map((group, i) => {
        const center = 20 + (i + 0.5) * (360 / counts.length);
        return (
          <g key={units[i]}>
            {group.map((n, j) => {
              const h = n * 100 / max;
              const x = center + (j ? 18 : -18);
              return (
                <g key={j}>
                  <rect x={x-15} y={157-h} width={30} height={h} rx={3} fill={j ? teal : ink} />
                  {caption(x, 151-h, String(n))}
                </g>
              );
            })}
            {caption(center, 177, units[i])}
          </g>
        );
      })}
      <rect x="39" y="195" width="16" height="16" fill={ink} rx="3" />
      {caption(121, 209, keys[0])}
      <rect x="218" y="195" width="16" height="16" fill={teal} rx="3" />
      {caption(301, 209, keys[1])}
    </>
  );
}

const vahiy = { code: "6.1.2", topic: "Vahyin gönderiliş amacı" };
const felak = { code: "6.1.4", topic: "Felak suresi ve anlamı" };
const ramazan = { code: "6.2.1", topic: "Oruç ve Kur’an ayı ramazan" };
const oruc = { code: "6.2.3", topic: "Orucun insana kazandırdıkları" };
const iftar = { code: "6.2.4", topic: "İftar duası ve anlamı" };

export const din: Question[] = [
  // 1
  {
    ...vahiy,
    figure: diagram("Vahyin rehberliği üç dala ayrılıyor. A Allah’ın birliğine inanmak, B namaz kılmak, C emaneti korumak.", 183,
      <>
        <path d="M200 35V61M62 82V61H338V82M200 61V82" stroke={line} strokeWidth="3" fill="none" />
        <rect x="99" y="8" width="202" height="37" rx="18" fill={ink} />
        {caption(200, 32, "Vahyin rehberliği", "white")}
        {pin(62, 88, "A")}{pin(200, 88, "B")}{pin(338, 88, "C")}
        {caption(62, 127, "Allah’ın")}{caption(62, 149, "birliğine")}
        {caption(62, 172, "inanmak")}
        {caption(200, 127, "Namaz")}{caption(200, 149, "kılmak")}
        {caption(338, 127, "Emaneti")}{caption(338, 149, "korumak")}
      </>
    ),
    prompt: "A, B ve C dallarını inanç, ahlak ve ibadet başlıklarıyla eşleştiriniz. C dalındaki davranış yaygınlaşırsa toplumda ne değişebilir? Vahyin amacıyla ilişki kurunuz.",
    answer: "A inanç, B ibadet, C ahlaktır. Emaneti koruyan kişiler birbirinin hakkını gözetir. Böylece insanlar birbirine daha çok güvenir. Vahyin amaçlarından biri de insanlara iyi ve doğru davranışlarda yol göstermektir.",
  },
  {
    ...felak,
    figure: diagram("K yerinde yıldızlı gece, L yerinde düğümlü bir ip görülüyor. M simgesi eksik.", 135,
      <>
        <rect x="10" y="10" width="114" height="82" rx="18" fill={ink} />
        {moon(65, 50)}
        <path d="M141 52H186C218 52 224 19 194 22C170 24 169 75 204 76C234 77 234 43 210 43H182M201 43L218 56H258" fill="none" stroke="#925014" strokeWidth="8" strokeLinecap="round" />
        <path d="M179 41Q187 51 207 58" stroke="#f8fafc" strokeWidth="14" fill="none" />
        <path d="M179 41Q187 51 207 58" stroke="#925014" strokeWidth="8" fill="none" />
        <circle cx="333" cy="51" r="38" strokeDasharray="6 4" stroke={teal} fill="#daf1ec" strokeWidth="2" />
        <text x="333" y="64" fontSize="38" fill={teal}>?</text>
        {caption(67, 120, "K")}{caption(200, 120, "L")}{caption(333, 120, "M")}
      </>
    ),
    prompt: "Bir öğrenci Felak suresinin son üç ayetini sırayla simgeliyor. K ve L hangi tehlikeleri hatırlatır? M için bir simge önerip anlamını açıklayınız.",
    answer: "K, karanlığı çöktüğünde gecenin şerrini, L düğümlere üfleyenlerin şerrini hatırlatır. M için arkadaşının ödülünün elinden alınmasını dileyen bir çocuğu çizebilirim. Bu, haset ettiğinde hasetçinin şerrinden Allah’a sığınmayı anlatır.",
  },
  {
    ...ramazan,
    figure: diagram("Ay şeridinde şabandan sonra K, ardından şevval geliyor. K ayının içinde L gecesi, şevvalin başında M bayramı işaretli.", 157,
      <>
        <rect x="10" y="59" width="94" height="42" fill="#dce6ef" rx="5" />
        <rect x="107" y="59" width="171" height="42" fill={teal} rx="5" />
        <rect x="281" y="59" width="109" height="42" fill="#dce6ef" rx="5" />
        {caption(57, 86, "Şaban")}{caption(192, 86, "K", "white")}{caption(335, 86, "Şevval")}
        {caption(195, 22, "L gecesi")}{arrow(195, 29, 195, 55)}
        {arrow(286, 128, 286, 104)}{caption(286, 149, "M bayramı")}
      </>
    ),
    prompt: "Genişlikleri gün sayısını göstermeyen bu ay şeridinde K, L ve M nedir? L gecesinde başlayan olayın K ayında yapılan bir ibadetle bağını açıklayınız.",
    answer: "K ramazan, L Kadir Gecesi, M Ramazan Bayramı’dır. Kur’an’ın indirilmeye başlanması Kadir Gecesi’ndedir. Ramazanda Kur’an okumaya ve anlamını öğrenmeye önem verilmesi bu bağı hatırlatır.",
  },
  {
    ...oruc,
    figure: bars("İftar paketlerini hazırlayan gönüllüler ilk ve son hafta A sınıfında 12 ve 18, B’de 8 ve 20, C’de 16 ve 24 kişidir.", "İftar için gönüllü olan öğrenci sayısı", ["A", "B", "C"], [[12,18],[8,20],[16,24]], ["İlk hafta", "Son hafta"]),
    prompt: "Son hafta en kalabalık ekip ile gönüllü sayısı en çok artan ekip aynı mıdır? Sayılardan yararlanarak açıklayınız. Çalışmayı orucun toplumsal bir kazanımıyla ilişkilendiriniz.",
    answer: "Son hafta 24 kişiyle C en kalabalıktır. Artışlar A’da 6, B’de 12, C’de 8 kişi olduğundan en büyük artış B’dedir. Birlikte iftar hazırlamak, başkalarının ihtiyacını fark edip dayanışmaya katılmaya örnektir.",
  },
  {
    ...oruc,
    passage: "Volkan oruçluyken bir arkadaşını oyun grubundan dışlıyor. Akşam yemeğine kadar hiçbir şey yemediğini söyleyerek davranışını düşünmeye gerek duymuyor.",
    prompt: "Volkan’ın oruçla ilgili düşüncesinde eksik kalan yönü açıklayınız. Arkadaşına karşı yapabileceği iki somut davranış öneriniz.",
    answer: "Oruç kişiye kırıcı davranışlardan da uzak durmayı ve kendini denetlemeyi öğretir. Volkan arkadaşından özür dileyip onu oyuna çağırabilir. Sonraki oyunda herkesin katılacağı adil bir sıra da oluşturabilir.",
  },
  {
    ...iftar,
    prompt: "İftar duasında oruç tutmanın amacıyla yiyeceğin kaynağı nasıl ifade edilir? Bu iki anlamdan hareketle sofrada yapılabilecek bilinçli bir davranışı gerekçesiyle yazınız.",
    answer: "Kişi Allah’ın rızası için oruç tuttuğunu ve O’nun verdiği rızıkla orucunu açtığını dile getirir. Yiyeceği nimet bilen birinin tüketebileceği kadar yemek alması, şükrünü davranışıyla göstermesine örnektir.",
  },

  // 2
  {
    ...vahiy,
    passage: "Bir sınıfta oylamayla, okula yeni gelen öğrencinin bir hafta boyunca herkesin görevini üstlenmesi kararlaştırılıyor. Çoğunluğun oy verdiği her kararın adil olacağı öne sürülüyor.",
    prompt: "Bu görüşü vahyin insanlara rehberlik etme amacı açısından değerlendiriniz. Kararı adalet ilkesine uygun hâle getiriniz.",
    answer: "Çoğunluk kendi yararına olan bir uygulamayı seçebilir. Vahiy, başkasının hakkını gözetmek gibi ölçülerle davranışlarımızı sorgulamamıza yardım eder. Görevler yeni öğrenci de gözetilerek herkese güçleri ölçüsünde sırayla verilebilir.",
  },
  {
    ...felak,
    figure: diagram("Bir arkadaşın ödül alması üzerine iki ayrı yol açılıyor. K, onun gibi emek vermeyi, L, ödülün arkadaşından alınmasını istemeyi gösteriyor.", 182,
      <>
        <path d="M36 52H88V77Q88 102 62 104Q36 102 36 77ZM62 104V126M40 126H84M36 61H20Q20 86 36 86M88 61H104Q104 86 88 86" fill={gold} stroke="#935017" strokeWidth="3" />
        {caption(62, 155, "Ödül")}
        {arrow(110, 86, 159, 41)}{arrow(110, 92, 159, 136)}
        {pin(177, 38, "K", ink)}{pin(177, 140, "L", ink)}
        {caption(293, 31, "Onun gibi emek")}{caption(293, 53, "vermek isterim.")}
        {caption(293, 133, "Ödülü ondan")}{caption(293, 155, "alsınlar isterim.")}
      </>
    ),
    prompt: "Hangi yol Felak suresinin son ayetinde sözü edilen tutuma örnektir? İki yol arasındaki temel farkı açıklayıp bu tutumu önleyecek bir öneri yazınız.",
    answer: "L yolunda haset vardır. Arkadaşının elindeki iyiliği kaybetmesi istenir. K yolunda kişi kendi çabasıyla benzer bir başarıya ulaşmayı ister. Arkadaşını tebrik edip ondan çalışma önerisi istemek olumlu bir başlangıç olabilir.",
  },
  {
    ...ramazan,
    figure: diagram("Bir ramazan gününde sırayla 04.35 sahur, 05.12 A, 06.38 güneşin doğuşu, 18.46 B görülüyor. Oruç A ile B arasında.", 159,
      <>
        <rect x="105" y="58" width="253" height="47" rx="18" fill="#c6ede4" />
        {caption(231, 87, "Oruç süresi", teal)}
        <path d="M12 59H387" stroke={line} strokeWidth="3" />
        {[42,105,223,358].map(x => <circle key={x} cx={x} cy={59} r={6} fill={ink} />)}
        {caption(42, 34, "04.35")}{caption(105, 34, "05.12")}{caption(223, 34, "06.38")}{caption(358, 34, "18.46")}
        {caption(42, 137, "Sahur")}{caption(105, 137, "A")}{caption(223, 128, "Güneşin")}{caption(223, 148, "doğuşu")}{caption(358, 137, "B")}
      </>
    ),
    prompt: "Vakitler eşit aralıklarla çizilmemiştir. A ve B vakitlerinin adlarını yazınız. Bir öğrenci, güneş doğmadığı için saat 06.00’da sahura devam edebileceğini düşünüyor. Şeritten kanıt göstererek hatasını açıklayınız.",
    answer: "A imsak, B iftar vaktidir. Şeritte oruç 05.12’de başlar. Saat 06.00, güneşin doğuşundan önce olsa da imsaktan sonradır. Yeme içme imsak vaktinde bırakılır.",
  },
  {
    ...oruc,
    figure: diagram("Aynı sayıda konuğun katıldığı iki iftardan ilkinde dört, ikincisinde bir tam ekmek kadar artık var. Her ekmek resmi bir ekmek miktarını gösteriyor.", 167,
      <>
        {[0,1].map(i => (
          <g key={i} transform={`translate(0 ${i*59})`}>
            {caption(54, 43, i ? "2. iftar" : "1. iftar")}
            {Array.from({length:i?1:4}, (_,k) => (
              <g key={k} transform={`translate(${105+k*72} 21)`}>
                <rect width={58} height={32} rx={16} fill="#ebb666" stroke="#9d5b19" strokeWidth={2}/>
                <path d="M14 13l7 -10m5 10 7 -10m5 10 7 -10" stroke="#9d5b19" fill="none" strokeWidth={3} />
              </g>
            ))}
          </g>
        ))}
        {caption(200, 149, "Her simge 1 ekmek kadar artığı gösterir.")}
      </>
    ),
    prompt: "Konuk sayısı aynı olan iki iftarda çöpe giden ekmek miktarı nasıl değişmiştir? İkinci sonucu açıklayabilecek bir sofra alışkanlığı öneriniz. Bu alışkanlığın oruçla kazanılan hangi değerle ilgili olduğunu açıklayınız.",
    answer: "Artık miktarı dört ekmekten bir ekmeğe düşmüş, üç ekmek azalmıştır. Herkes ihtiyacı kadar dilim almış olabilir. Oruç, nimetin değerini fark etmeyi ve ölçülü davranarak israfı önlemeyi destekler.",
  },
  {
    ...oruc,
    passage: "Nil her gün sahura zamanında kalkıyor ama okul yolunda arkadaşını beklerken hemen öfkeleniyor.",
    prompt: "Nil’in geliştirdiği bir özelliği ve geliştirmesi gereken bir özelliği belirleyiniz. İkinci özellik için ertesi sabah uygulayabileceği bir yöntem öneriniz.",
    answer: "Sahura düzenli kalkması zamanını planladığını ve öz disiplin geliştirdiğini gösterir. Beklerken sabrını korumakta zorlanıyor. Birlikte net bir saat belirleyebilir ve gecikme olursa kırıcı konuşmadan önce sebebini sorabilir.",
  },
  {
    ...iftar,
    figure: diagram("Duanın anlamında iki bağlantı çizilmiş. Senin rızan için sözü nimete, senin verdiğin rızıkla sözü amaca bağlanmış.", 147,
      <>
        {caption(94, 30, "Senin rızan")}{caption(94, 51, "için")}
        {caption(94, 101, "Senin verdiğin")}{caption(94, 122, "rızıkla")}
        {arrow(175, 37, 289, 37, rose)}{arrow(175, 110, 289, 110, teal)}
        {caption(340, 43, "Nimet")}{caption(340, 116, "Amaç")}
      </>
    ),
    prompt: "Şemada iki bağlantı yanlış kurulmuştur. Doğru bağlantıları yazınız. Her iki ifadeyi de kullanarak iftar duasının ana düşüncesini bir cümleyle anlatınız.",
    answer: "“Senin rızan için” amaçla, “senin verdiğin rızıkla” nimetle eşleşir. Kişi Allah’ın hoşnutluğunu kazanmak için oruç tuttuğunu, O’nun sunduğu nimetle orucunu açtığını söyler.",
  },

  // 3
  {
    ...vahiy,
    figure: diagram("Her iki kefede aynı birim kütlelerden var. Müşteri için ayrılan ürün iki, ödenen bedelin karşılığı üç birim geliyor. Sağ kefe daha aşağıda.", 209,
      <>
        <path d="M136 153H264L200 42Z" fill="#c6ede4" />
        <path d="M70 24L330 73M200 48V153M141 153H259" stroke={ink} strokeWidth="6" strokeLinecap="round" />
        <circle cx="200" cy="48" r="10" fill={gold} stroke={ink} strokeWidth="2" />
        {[0,1].map(i => (
          <g key={i} transform={`translate(${70+i*260} ${24+i*49})`}>
            <path d="M-53 68L0 0 53 68Z" fill="none" stroke={line} strokeWidth="2" />
            <path d="M-57 68Q0 105 57 68Z" fill={teal} />
            {[0,1,2].slice(0,2+i).map(j=>
              <rect key={j} x={-24+j%2*25+(j===2?12:0)} y={43-25*Math.floor(j/2)} width="23" height="23" rx="3" fill={gold} stroke="#8b4708" />
            )}
          </g>
        ))}
        {caption(70, 174, "Verilen ürün")}{caption(324, 177, "Parası")}{caption(324, 199, "ödenen ürün")}
      </>
    ),
    prompt: "Her sarı kutu aynı miktarı gösteriyor. Satıcının davranışını ölçü ve tartıda adalet ilkesiyle değerlendiriniz. Vahyin ticaret hayatına rehberliğini bu durum üzerinden açıklayınız.",
    answer: "Üç birimin parası ödendiği hâlde iki birim ürün verilmiş. Satıcı eksik birimi tamamlamalı veya karşılığını iade etmelidir. Vahyin dürüst ölçmeyi öğütlemesi kul hakkını korur ve alışverişte güveni destekler.",
  },
  {
    ...felak,
    passage: "Ege karanlıkta eve dönerken yolu aydınlatan lambaları sönmüş görüyor. Felak suresini okuyunca artık hangi yoldan giderse gitsin önlem almaya gerek kalmayacağını düşünüyor.",
    prompt: "Felak suresinin verdiği mesajı dikkate alarak Ege’nin doğru yaptığı şeyi ve gözden geçirmesi gereken düşünceyi yazınız. Bir önlem öneriniz.",
    answer: "Ege’nin kötülüklerden Allah’a sığınması surenin mesajına uygundur. Dua, insanın alacağı güvenlik önlemlerini gereksiz kılmaz. Ege aydınlık ve güvenli bir yol seçebilir veya güvendiği bir yetişkinden yardım isteyebilir.",
  },
  {
    ...ramazan,
    figure: diagram("Otuz kutu, Kur’an’ın otuz cüzünü gösteriyor. İlk on sekiz kutu boyalı. Bir kişi sesli okuyor, diğerleri takip ediyor.", 191,
      <>
        {caption(200, 24, "Bir kişi okuyor, diğerleri takip ediyor.")}
        {Array.from({length:30},(_,i)=>(
          <rect key={i} x={23+36*(i%10)} y={42+34*Math.floor(i/10)} width={29} height={26}
            rx="4" stroke={teal} strokeWidth="2" fill={i<18?teal:"white"} />
        ))}
        {caption(200, 169, "Her kutu bir cüzdür.")}
      </>
    ),
    prompt: "Boyanan her kutu okunan bir cüzü gösteriyor. Ramazandaki bu okuma geleneğinin adını yazınız. Altı buluşmada Kur’an’ı tamamlamak için her buluşmada eşit kaç cüz okunmalıdır? Tamamlandığında buna ne denir?",
    answer: "Bir kişinin okuyup diğerlerinin takip etmesi mukabeledir. 30 cüzden 18’i okunmuş, 12’si kalmıştır. Altı buluşmada ikişer cüz okunursa Kur’an baştan sona okunmuş, yani hatim yapılmış olur.",
  },
  {
    ...oruc,
    figure: bars("İki arkadaşın sakin kaldıkları tartışma sayıları. Birinci hafta Duru 2, Can 4. İkinci hafta Duru 4, Can 3. Üçüncü hafta Duru 5, Can 4. Her biri haftada beş tartışma kaydetti.", "Sakin karşılanan tartışma sayısı", ["1. hafta","2. hafta","3. hafta"], [[2,4],[4,3],[5,4]], ["Duru","Can"]),
    prompt: "Ramazanda iki arkadaş her hafta beşer tartışmada nasıl davrandıklarını kaydetti. Kimin öz denetiminde düzenli bir ilerleme gözleniyor? Grafiğe dayanarak bu değişimin tek sebebinin oruç olduğunu söyleyebilir miyiz? Neden?",
    answer: "Duru’nun sakin kaldığı tartışma sayısı 2’den 4’e, sonra 5’e yükselmiş. Can’ınki önce düşmüş, sonra artmış. Oruç sabrı geliştirebilir. Ancak grafik aile desteği veya yapılan alıştırmalar gibi başka etkenleri göstermediği için tek sebebi kanıtlamaz.",
  },
  {
    ...oruc,
    passage: "İftar paketi veren bir öğrenci, yardım alan kişinin adını ve fotoğrafını izinsiz paylaşarak arkadaşlarını da iyiliğe özendirmek istiyor.",
    prompt: "Öğrencinin amacıyla kullandığı yöntemi empati açısından ayrı ayrı değerlendiriniz. Yardımı alanı incitmeden nasıl örnek olabilir?",
    answer: "Öğrencinin başkalarını paylaşmaya teşvik etmesi güzeldir. Ancak yardım alan kişi tanınmaktan rahatsız olabilir. Onun yerine kendini koyan öğrenci isim ve fotoğraf paylaşmadan ihtiyaç listesini duyurabilir.",
  },
  {
    ...iftar,
    figure: diagram("Bir sofrada ortada hurma ve su var. A, sofradan önceki niyete, B ise sofradaki nimete işaret ediyor.", 152,
      <>
        {pin(37, 43, "A")}{arrow(58,43,141,43)}
        {caption(202, 48, "Niyet")}
        <path d="M188 75h35l-4 51h-26z" stroke="#176780" strokeWidth="3" fill="#d5f0fb" />
        <path d="M191 92H220L217 124H195Z" fill="#58b6dc" />
        {[143,163].map(x=><ellipse key={x} cx={x} cy="113" rx="9" ry="17" fill="#99512c" transform={`rotate(35 ${x} 113)`} />)}
        <path d="M112 133H249" stroke={ink} strokeWidth="4" strokeLinecap="round" />
        {pin(363, 104, "B")}{arrow(341,104,235,104)}
      </>
    ),
    prompt: "A için “Oruç tutarken kimin hoşnutluğunu amaçladım?”, B için “Bu sofraya bakınca neyi hatırlamalıyım?” sorularına iftar duasının anlamına göre cevap veriniz. Bu iki cevabın ifade ettiği değerleri adlandırınız.",
    answer: "A için Allah’ın rızasını amaçladım. Bu, ibadette samimiyeti anlatır. B için sofradaki yiyecek ve suyun Allah’ın verdiği rızık olduğunu hatırlamalıyım. Bu bilinci nimetlere şükrederek gösterebilirim.",
  },

  // 4
  {
    ...vahiy,
    prompt: "Bir öğrenci vahyin yalnızca geçmişte yaşananları anlattığını düşünüyor. Okulda bulduğunuz ve sahibini bilmediğiniz bir eşya üzerinden vahyin bugünkü kararlarınıza nasıl rehberlik edebileceğini iki aşamada açıklayınız.",
    answer: "Önce başkasının hakkını koruma ve emaneti sahibine verme ilkelerini hatırlarım. Sonra eşyayı kendime ayırmadan sahibine ulaşması için okulun kayıp eşya birimine teslim ederim. Böylece ilahî rehberliği bugünkü bir soruna uygulamış olurum.",
  },
  {
    ...felak,
    figure: diagram("K'de karanlık ve ay, L'de ufukta beliren ilk aydınlık, M'de gökyüzünde yüksekte duran güneş görülüyor.", 143,
      <>
        <rect x="8" y="10" width="120" height="91" rx="10" fill={ink} />
        {moon(63, 49)}
        <rect x="140" y="10" width="120" height="91" rx="10" fill="#527794" />
        <path d="M140 73Q200 26 260 73V92H140Z" fill="#ffbe79" />
        <path d="M140 78Q200 55 260 78V92H140Z" fill="#fff1ae" />
        <rect x="272" y="10" width="120" height="91" rx="10" fill="#aadaed" />
        <circle cx="332" cy="38" r="17" fill="#ffb531" />
        {[8,140,272].map(x=><path key={x} d={`M${x} 83l30 -12 45 10 23 -9 22 7v20h-120z`} fill="#22534d" />)}
        {caption(68, 128, "K")}{caption(200, 128, "L")}{caption(332, 128, "M")}
      </>
    ),
    prompt: "Hangi görüntü “felak” kelimesinin suredeki anlamını, hangisi üçüncü ayette sözü edilen vakti çağrıştırır? İlk ayette kime sığınıldığını bu görüntülerle ilişkilendirerek açıklayınız.",
    answer: "L, felak kelimesinin ifade ettiği sabah aydınlığını, K karanlığı çöken geceyi çağrıştırır. İlk ayette sabah aydınlığının Rabbine, yani Allah’a sığınılır. Karanlıktaki tehlikelerden korunmak için aydınlığı var eden Allah’tan yardım istenir.",
  },
  {
    ...ramazan,
    passage: "Ders panosunda “Ramazan oruç ayıdır.” yazıyor. Bir öğrenci bu ifadeye “Kur’an ayıdır.” sözünü de eklemeyi öneriyor.",
    prompt: "Pano için bu iki adı açıklayan kısa bir metin yazınız. Metninizde orucun hükmüne, Kur’an’ın indirilmeye başlandığı geceye ve ramazandaki bir okuma geleneğine yer veriniz.",
    answer: "Ramazan, şartlarını taşıyan Müslümanlara orucun farz olduğu aydır. Kur’an bu ayın içindeki Kadir Gecesi’nde indirilmeye başlanmıştır. Ramazanda insanlar mukabelelerde bir araya gelerek Kur’an okur ve dinler.",
  },
  {
    ...oruc,
    figure: diagram("Soldaki küme bireyin kendisiyle ilgili kazanımları, sağdaki toplumsal kazanımları gösteriyor. A solda, B kesişimde, C sağda.", 191,
      <>
        {caption(107, 24, "Bireysel")}{caption(293, 24, "Toplumsal")}
        <ellipse cx="141" cy="110" rx="114" ry="71" fill="#d4e4fb" />
        <ellipse cx="259" cy="110" rx="114" ry="71" fill="#b6e8dc" fillOpacity=".7" stroke={teal} strokeWidth="2" />
        <ellipse cx="141" cy="110" rx="114" ry="71" fill="none" stroke={ink} strokeWidth="2" />
        {pin(88, 110, "A", ink)}{pin(200, 110, "B", ink)}{pin(312, 110, "C", ink)}
      </>
    ),
    prompt: "Öncelikli etkilerini düşünerek “kendi isteklerini denetleme” ve “mahallede yardımlaşmanın artması” ifadelerini A ve C’ye yerleştiriniz. B için hem kişiye hem çevresine yararı olan bir örnek yazıp iki yararını açıklayınız.",
    answer: "A kendi isteklerini denetleme, C mahallede yardımlaşmanın artmasıdır. B için öfkelenince kırıcı söz söylememeyi örnek verebilirim. Kişi sabrını geliştirir, çevresindekilerle olan ilişkileri de korunur.",
  },
  {
    ...oruc,
    figure: diagram("Dayanışma ağında okuldan Güneş ve Çınar sokağına doğrudan yardım gidiyor. Dere sokağına giden yol kapalı. Çınar ile Dere arasında açık bir yaya yolu var.", 201,
      <>
        <path d="M64 98L182 39M64 98L182 153M182 153L334 153" fill="none" stroke={teal} strokeWidth="6" strokeLinecap="round" />
        <path d="M64 98L334 153" fill="none" stroke={rose} strokeDasharray="6 6" strokeWidth="3" />
        <path d="M229 119l24 24m0 -24-24 24" stroke={rose} strokeWidth="5" />
        {pin(64,98,"O",ink)}{pin(182,39,"G")}{pin(182,153,"Ç")}{pin(334,153,"D")}
        {caption(42, 69, "Okul")}{caption(262, 44, "Güneş")}
        {caption(182, 192, "Çınar")}{caption(334, 192, "Dere")}
        {caption(304, 88, "× Kapalı", rose)}
      </>
    ),
    prompt: "İftar paketlerini ulaştıran okul ekibi bir sokak için doğrudan yolu kullanamıyor. Hangi sokağa hangi açık güzergâhı kullanarak ulaşabilir? Bu sokaktaki insanları da düşünmenin orucun iki kazanımıyla ilişkisini açıklayınız.",
    answer: "Dere’ye giden doğrudan yol kapalıdır. Okuldan Çınar’a, oradan Dere’ye ulaşılabilir. Payını alamayan birinin duygusunu anlamak empatiye, açık yolu kullanarak yardımı birlikte ulaştırmak dayanışmaya örnektir.",
  },
  {
    ...iftar,
    figure: diagram("Bir imsakiyede ikindi 15.34, akşam 18.12, yatsı 19.37. A saati 17.55, B saati 18.12 gösteriyor.", 188,
      <>
        {caption(200, 22, "İkindi 15.34   ·   Akşam 18.12   ·   Yatsı 19.37")}
        {[0,1].map(i=>(
          <g key={i} transform={`translate(${i?290:110} 89)`}>
            <circle r="51" fill="#e2edf6" stroke={ink} strokeWidth="3"/>
            {Array.from({length:12},(_,j)=><path key={j} d="M0 -48V-41" stroke={ink} strokeWidth="2" transform={`rotate(${30*j})`}/>)}
            <path d="M0 0V-27" stroke={ink} strokeWidth="6" strokeLinecap="round" transform={`rotate(${i?186:177.5})`} />
            <path d="M0 0V-38" stroke={rose} strokeWidth="4" strokeLinecap="round" transform={`rotate(${i?72:330})`} />
            <circle r="5" fill={ink} />
            {caption(0, 80, i?"B · 18.12":"A · 17.55")}
          </g>
        ))}
      </>
    ),
    prompt: "Bu imsakiyeye göre hangi saat iftarın başladığını gösterir? Diğer saatte kaç dakika kalmıştır? Duadaki “senin verdiğin rızıkla” ifadesi o anda neyi hatırlatır?",
    answer: "B, akşam vaktinin girdiği 18.12’yi gösterir. A’da iftara 17 dakika vardır. Dua, kişinin orucunu Allah’ın verdiği nimetlerle açtığını ve bu nimetler için şükretmesi gerektiğini hatırlatır.",
  },

  // 5
  {
    ...vahiy,
    figure: diagram("Yolun başlangıcında doğru sözlü olma öğüdü, sonunda güven duygusunun artması yer alıyor. Aradaki davranış basamağı eksik.", 161,
      <>
        {caption(80, 25, "Doğru sözlü ol.")}
        {caption(315, 125, "Güven duygusu")}{caption(315,147,"artar.")}
        <path d="M79 67Q79 144 200 85T321 65" fill="none" stroke="#a1bacd" strokeWidth="17" strokeLinecap="round" />
        <path d="M79 67Q79 144 200 85T321 65" fill="none" stroke="white" strokeWidth="3" strokeDasharray="6 5" />
        {pin(79, 62, "1")}{pin(200, 85, "?", ink)}{pin(321, 67, "3")}
        {caption(200, 123, "Davranış")}
      </>
    ),
    prompt: "Vahyin bir öğüdünden toplumsal bir sonuca uzanan yolda eksik basamağı, kendi hatasını fark eden bir öğrenci örneğiyle tamamlayınız. İkinci basamak olmadan sonuca ulaşmak niçin zorlaşır?",
    answer: "Örneğin bir öğrenci, kendisinin kırdığı bir eşya için başkası suçlanınca gerçeği anlatır ve zararı gidermeyi önerir. Doğruluk öğüdünü bilmek, davranışımıza yansıtmadığımızda insanlara bize güvenmeleri için bir neden sunmaz.",
  },
  {
    ...felak,
    prompt: "Bir öğrenci Felak suresinin yalnızca geceleyin karşılaşılan tehlikelerle ilgili olduğunu söylüyor. Surenin iki farklı ayetinin anlamından yararlanarak bu yorumu değerlendiriniz.",
    answer: "Bu yorum surenin kapsamını daraltır. İkinci ayette yaratılanların şerrinden genel olarak Allah’a sığınılır. Son ayette haset ettiğinde hasetçinin şerrinden söz edilir. Her iki anlatım da günün herhangi bir saatinde karşılaşılabilecek kötülükleri kapsar.",
  },
  {
    ...ramazan,
    figure: diagram("İki ramazan etkinliğini gösteren programda K bir kişinin Kur’an okuyup grubun takip etmesi, L yatsıdan sonra kılınan ramazana özgü namaz. İki etkinlik de aynı gün yapılmış.", 190,
      <>
        <path d="M44 52V140" stroke={line} strokeWidth="3" strokeDasharray="5 5" />
        {pin(44, 47, "K")}{pin(44, 139, "L")}
        <path d="M82 26L112 34L142 26V66L112 73L82 66Z" stroke={teal} fill="#d2eee6" strokeWidth="3"/>
        <path d="M112 34V73M90 40L105 44M90 49L105 53M120 44L135 40M120 53L135 49" stroke={teal} strokeWidth="2"/>
        <rect x="81" y="108" width="63" height="63" rx="15" fill={ink} />
        {moon(111,139)}
        {caption(268, 24, "Bir kişi Kur’an okur,")}
        {caption(268, 46, "diğerleri kitaptan")}
        {caption(268, 68, "takip eder.")}
        {caption(268, 124, "Yatsıdan sonra")}
        {caption(268, 146, "ramazana özgü")}
        {caption(268, 168, "namaz kılınır.")}
      </>
    ),
    prompt: "K ve L etkinliklerini adlandırınız. Bir öğrenci “K etkinliği sadece ramazanda yapılabilir.” diyor. Ramazan ile Kur’an arasındaki bağı da belirterek bu görüşü değerlendiriniz.",
    answer: "K mukabele, L teravih namazıdır. Kur’an’ın ramazan ayında indirilmeye başlanması nedeniyle bu ayda mukabele yaygınlaşır. Ancak Kur’an’ı karşılıklı okumak veya dinleyip takip etmek diğer aylarda da mümkündür.",
  },
  {
    ...oruc,
    figure: diagram("Üç hanenin iftar için ihtiyaç ve teslim aldığı porsiyon sayıları. K hanesi ihtiyaç 4, teslim 6. L hanesi ihtiyaç 5, teslim 3. M hanesi ihtiyaç 3, teslim 3.", 200,
      <>
        {caption(200, 22, "İftar yemeği dağıtımı")}
        {["K","L","M"].map((id,i)=>(
          <g key={id} transform={`translate(${72+i*128} 0)`}>
            <path d="M-45 76L0 39L45 76V128H-45Z" fill="#d1ebe5" stroke={teal} strokeWidth="3"/>
            <path d="M-53 82L0 39L53 82" stroke={ink} strokeWidth="5" strokeLinejoin="round" fill="none"/>
            {pin(0, 94, id)}
            {caption(0, 154, "İhtiyaç " + [4,5,3][i])}
            {caption(0, 181, "Teslim " + [6,3,3][i],teal)}
          </g>
        ))}
      </>
    ),
    prompt: "Her sayı bir öğünlük porsiyon miktarını gösteriyor. Ailelerin onayıyla, yeni yemek eklemeden dağıtımı ihtiyaçlara göre nasıl düzeltebilirsiniz? Paylaşma ve ölçülü davranma açısından çözümünüzü açıklayınız.",
    answer: "K’de iki porsiyon fazlalık, L’de iki porsiyon eksiklik var. M’nin ihtiyacı karşılanmış. K ailesi kullanmayacağı iki porsiyonu L’ye ayırabilir. Böylece hem gereğinden fazla almaktan kaçınılır hem de ihtiyacı olanla paylaşılır.",
  },
  {
    ...oruc,
    prompt: "Ramazanda kazandığınız sabır ve yardımlaşma alışkanlıklarını sonraki ayda da sürdürdüğünüzü gösterecek bir haftalık plan yazınız. Her alışkanlık için bir davranış ve bunu nasıl takip edeceğinizi belirtiniz.",
    answer: "Örnek planımda her gün arkadaşlarımın sözünü kesmeden dinlemeye çalışır, akşam hangi durumda sabırlı kaldığımı not ederim. Salı ve cuma günleri komşuma alışverişte yardım teklif eder, yaptığım yardımları haftalık çizelgemde işaretlerim.",
  },
  {
    ...iftar,
    figure: diagram("İki ifadenin başlangıcı eksik. K boşluğundan sonra oruç tuttum, L boşluğundan sonra orucumu açtım yazıyor.", 157,
      <>
        {pin(30, 43, "K")}{pin(30, 114, "L")}
        <path d="M57 50H165M57 121H165" stroke={teal} strokeDasharray="6 5" strokeWidth="3" />
        {caption(111, 40, "?")}{caption(111, 111, "?")}
        {arrow(173,43,209,43)}{arrow(173,114,209,114)}
        {caption(300, 49, "Oruç tuttum.")}{caption(300, 120, "Orucumu açtım.")}
      </>
    ),
    prompt: "İftar duasının anlamına uygun olarak K ve L boşluklarını Allah’a hitap ederek tamamlayınız. İki sözden hangisi ibadetin amacını belirtir? Bu amaca aykırı bir niyet örneği veriniz.",
    answer: "K için “Senin rızan için”, L için “Senin verdiğin rızıkla” yazılabilir. İlk ifade orucun amacını açıklar. Sırf arkadaşlarının övgüsünü kazanmak için oruç tutmak bu amaçla bağdaşmaz.",
  },
];
