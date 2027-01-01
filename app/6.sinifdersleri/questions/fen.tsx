import React from "react";
import type { Question } from "./types";

const navy = "#163554";
const blue = "#11669c";
const teal = "#057565";
const rust = "#b54121";

function Diagram({ label, h, children }: { label: string; h: number; children: React.ReactNode }) {
  return (
    <svg role="img" aria-label={label} viewBox={`0 0 400 ${h}`}
      style={{ width: "100%", maxWidth: 510, display: "block", margin: "auto", background: "#f8fafc" }}
      fontFamily="Arial, sans-serif" fontWeight={600} fontSize={15} fill={navy} textAnchor="middle">
      {children}
    </svg>
  );
}

function Arrow({ a, b, color = blue }: { a: [number, number]; b: [number, number]; color?: string }) {
  const [x, y] = a;
  const dx = b[0] - x, dy = b[1] - y;
  const length = Math.hypot(dx, dy);
  return (
    <g transform={`translate(${x} ${y}) rotate(${Math.atan2(dy, dx) * 180 / Math.PI})`} fill={color}>
      <path d={`M0 -1.8 H${length - 10} V-6 L${length} 0 l-10 6 V1.8 H0 Z`} />
    </g>
  );
}

function Box({ x, y, w, label, tint = "#dbeafe" }: { x: number; y: number; w: number; label: string; tint?: string }) {
  return (
    <g>
      <rect x={x - w / 2} y={y - 16} width={w} height="32" rx="8" fill={tint} />
      <text x={x} y={y + 5}>{label}</text>
    </g>
  );
}

function Forces({ label, left, right }: { label: string; left: string[]; right: string[] }) {
  return (
    <Diagram label={label} h={146}>
      <path d="M10 116 H390" stroke="#94a3b8" strokeWidth={3} />
      <rect x="148" y="25" width="104" height="90" rx="6" fill="#ffdfa5" stroke="#b07533" strokeWidth={2} />
      <path d="M156 33 L244 107 M156 107 L244 33" stroke="#b07533" opacity=".45" strokeWidth={7} />
      {[left, right].map((list, side) => list.map((value, i) => {
        const y = list.length === 1 ? 72 : 45 + i * 55;
        return (
          <g key={side + "-" + i}>
            <Arrow a={[side ? 252 : 148, y]} b={[side ? 383 : 17, y]} color={side ? teal : rust} />
            <text x={side ? 314 : 86} y={y - 10}>{value}</text>
          </g>
        );
      }))}
      <text x="200" y="138" fontSize="13">Oklar yalnızca kuvvetlerin yönünü gösterir.</text>
    </Diagram>
  );
}

function SeedCup({ x, name, wet, temp }: { x: number; name: string; wet: boolean; temp: string }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <text y="22">{name}</text>
      <path d="M-45 33 L-38 91 H38 L45 33" fill="#e2e8f0" stroke={navy} strokeWidth={2}/>
      <path d="M-37 65 Q-15 60 0 66 T37 65 L34 87 H-34Z" fill={wet ? "#73cefd" : "#fff"}/>
      {[-21, 0, 21].map(n => <ellipse key={n} cx={n} cy="61" rx="8" ry="5" fill="#bb6b33" transform={`rotate(-20 ${n} 61)`} />)}
      <text y="116">{wet ? "Nemli" : "Kuru"}</text>
      <text y="138">{temp}</text>
    </g>
  );
}

function Plant({ x, small = false }: { x: number; small?: boolean }) {
  return (
    <g transform={`translate(${x} 90) scale(${small ? 0.72 : 1})`}>
      <path d="M0 0 V-35 M0 -23 L-21 -34 M0 -15 L21 -26" fill="none" stroke={teal} strokeWidth="3" />
      <path d="M-6 -27 Q-12 -48 -33 -39 Q-30 -20 -6 -27 M6 -18 Q11 -38 33 -30 Q29 -12 6 -18" fill="#309b6b" />
      <circle cy="-42" r="10" fill="#db6973" /><circle cy="-42" r="4" fill="#ffe192" />
      <path d="M-17 0 H17 L12 20 H-12 Z" fill="#ba6542"/>
    </g>
  );
}

function Reflection({ rough, x }: { rough: boolean; x: number }) {
  return (
    <g transform={`translate(${x} 0)`}>
      <text x={87} y={21}>{rough ? "L" : "K"}</text>
      {[39, 87, 135].map((n, i) => (
        <g key={n}>
          <Arrow a={[n - 19, 35]} b={[n, 111]} color={rust} />
          <Arrow a={[n, 111]} b={[rough ? [20, 87, 170][i] : n + 19, rough ? [55, 38, 60][i] : 35]} color={blue} />
        </g>
      ))}
      <path d={rough ? "M2 113 L20 120 L39 112 L68 103 L84 114 L105 110 L121 116 L135 112 L150 117 L174 111" : "M2 113 H174"} stroke={navy} strokeWidth="3" fill="none"/>
    </g>
  );
}

export const fen: Question[] = [
  {
    code: "FB.6.2.1", topic: "Bileşke kuvvet",
    figure: <Forces label="Sandığa sola 7 ve 3 N, sağa 12 N kuvvet etki ediyor." left={["7 N", "3 N"]} right={["12 N"]}/>,
    prompt: "Sandığa etki eden yatay kuvvetlerin bileşkesini bulun. Hangi yönde ve kaç newtonluk tek bir kuvvet eklerseniz sandık dengelenir? İşleminizi gösterin.",
    answer: "Sola doğru 7 + 3 = 10 N, sağa doğru 12 N etki eder. Bileşke sağa 12 − 10 = 2 N olur. Sola 2 N daha uygulanırsa bileşke sıfırlanır.",
  },
  {
    code: "FB.6.3.1", topic: "Üreme çeşitleri",
    figure: (
      <Diagram label="K yolunda bir çilek bitkisi sürünücü gövdeyle yeni bir bitki oluşturuyor. L yolunda iki çileğin polen ve yumurta hücresi katkısıyla tohum oluşuyor." h={168}>
        <text x="97" y="21">K yolu</text><text x="298" y="21">L yolu</text>
        <path stroke="#cbd5e1" strokeWidth="2" d="M198 10 V158"/>
        <Plant x={44}/><Plant x={151} small/>
        <path d="M44 86 Q88 54 151 90" stroke={teal} fill="none" strokeWidth="3"/>
        <text x="97" y="139">Sürünücü gövde</text>
        <Plant x={246}/><Plant x={352}/>
        <Arrow a={[260, 42]} b={[338, 42]} /><text x="299" y="68">Polen</text>
        <text x="299" y="133">Döllenmeyle</text><text x="299" y="152">tohum oluşumu</text>
      </Diagram>
    ),
    prompt: "Bir çiftçi tadını beğendiği çileğin kalıtsal özelliklerini korumak, başka bir çiftçi ise farklı özelliklerde çilekler elde etmek istiyor. Her biri hangi yolu tercih etmelidir? Üreme türlerini de belirterek açıklayın.",
    answer: "İlk çiftçi K yolunu seçmelidir. Sürünücü gövdeyle eşeysiz üremede ana bitkiyle aynı kalıtsal özellikler aktarılır. İkinci çiftçi L yolunu seçmelidir. Eşeyli üremede iki bitkiden gelen özellikler farklı biçimlerde birleşebilir.",
  },
  {
    code: "FB.6.3.2", topic: "Çiçekli bitkiler",
    figure: (
      <Diagram label="K poleni dişi organın tepeciğine, L poleni taç yaprağa ulaşmış. Yumurtalık dişi organın tabanında." h={211}>
        <path d="M200 198 V142" stroke={teal} strokeWidth={7}/>
        <path d="M200 163 Q101 156 94 74 Q134 64 200 146 Q266 64 306 74 Q299 156 200 163" fill="#ffbfd1" stroke="#bf426b" strokeWidth={2}/>
        <path d="M200 144 V56" stroke={teal} strokeWidth="10"/>
        <ellipse cx="200" cy="147" rx="25" ry="24" fill="#72c7a3" stroke={teal} strokeWidth={2}/>
        <ellipse cx="200" cy="55" rx="19" ry="7" fill={teal}/>
        <circle cx="200" cy="41" r="6" fill="#f59e0b"/><circle cx="296" cy="66" r="6" fill="#f59e0b"/>
        <text x="200" y="24">K</text><text x="296" y="48">L</text>
        <text x="71" y="47">Tepecik</text><path d="M106 47 L179 55" stroke={navy}/>
        <text x="344" y="132">Taç yaprak</text><path d="M302 126 L266 100" stroke={navy}/>
        <text x="98" y="169">Yumurtalık</text><path d="M144 163 L174 151" stroke={navy}/>
      </Diagram>
    ),
    prompt: "Aynı türün çiçeklerinden gelen K ve L polenlerinden hangisi bulunduğu yerde tozlaşmayı gerçekleştirmiştir? Bu aşamada tohum oluştuğu kesin söylenebilir mi? Gerekçenizi yazın.",
    answer: "K dişi organın tepeciğine ulaştığı için tozlaşma gerçekleşmiştir. L taç yaprağa düşmüştür. Tozlaşma tek başına yeterli değildir. Erkek üreme hücresi yumurta hücresini döllemeli, döllenmiş tohum taslağı gelişmelidir.",
  },
  {
    code: "FB.6.3.3", topic: "Çimlenme deneyi",
    figure: (
      <Diagram label="K kabında nemli pamuk 24 °C, L kabında kuru pamuk 24 °C, M kabında nemli pamuk 5 °C." h={154}>
        <SeedCup x={68} name="K" wet temp="24 °C"/><SeedCup x={200} name="L" wet={false} temp="24 °C"/><SeedCup x={332} name="M" wet temp="5 °C"/>
      </Diagram>
    ),
    prompt: "Kaplarda aynı türden eşit sayıda sağlıklı tohum var. Işık ve hava koşulları aynı. Sıcaklığın çimlenmeye etkisini araştıran bir hipotez yazın. Hangi iki kabı karşılaştırır ve bir hafta sonunda neyi ölçersiniz?",
    answer: "Örnek hipoteze göre bu tohumlardan 24 °C’de bir haftada çimlenenlerin sayısı 5 °C’dekinden fazladır. K ve M seçilir çünkü nemleri aynıdır ve yalnız sıcaklıkları farklıdır. Her iki kapta kökçüğü çıkan tohumlar sayılır.",
  },
  {
    code: "FB.6.3.4", topic: "Hayvanlarda gelişme",
    figure: (
      <Diagram label="K kanatlı kelebek, L yaprakta yumurtalar, M dala bağlı pupa, N tırtıl." h={129}>
        <g fill="#faa65d" stroke={navy} strokeWidth={2}>
          <path d="M50 47 C1 -13 1 71 33 54 C10 76 45 95 50 57 C55 95 90 76 67 54 C99 71 99 -13 50 47Z"/>
          <path d="M50 61 V37 L42 28 M50 37 L58 28" fill="none" strokeWidth={3}/>
        </g>
        <path d="M115 75 Q107 21 186 20 Q183 88 115 75" fill="#389862"/>
        <path d="M110 80 L176 31" stroke={teal} strokeWidth="3"/>
        {[135,147,159].map(x => <circle key={x} cx={x} cy="54" r="5" fill="#fff3bf"/>)}
        <path d="M219 20 H281" stroke="#854d25" strokeWidth="6"/>
        <path d="M250 21 Q215 57 250 85 Q285 57 250 21" fill="#97bb62" stroke={teal} strokeWidth="2"/>
        <path d="M236 52 L264 60 M240 69 L263 46" stroke={teal} strokeWidth={2}/>
        {[0,1,2,3,4].map(i => <circle key={i} cx={321+14*i} cy={54+Math.sin(i*2)*7} r="11" fill="#8cc36b" stroke={teal} strokeWidth="2"/>)}
        <circle cx="317" cy="51" r="2"/>
        {["K","L","M","N"].map((l,i) => <text key={l} x={50+100*i} y="111">{l}</text>)}
      </Diagram>
    ),
    prompt: "Bir kelebeğin gelişimini gösteren kartları yumurtadan başlayarak sıralayın. N ile K arasında yalnızca büyüklük farkı olduğunu söyleyen bir öğrenciye nasıl yanıt verirsiniz?",
    answer: "L → N → M → K, yani yumurta → tırtıl → pupa → ergin kelebek. Tırtılın kanadı yoktur, yaprak üzerinde sürünür. Pupa evresinde vücut yeniden biçimlenir ve kanatlı ergin oluşur. Bu değişim başkalaşımdır.",
  },
  {
    code: "FB.6.3.6", topic: "Sinir sistemi",
    figure: (
      <Diagram label="Yandan sinir sistemi modeli. K büyük üst bölüm, L arka alttaki küçük kıvrımlı bölüm, M omuriliğe bağlanan sap, N aşağı uzanan kordon." h={222}>
        <path d="M199 125 Q178 154 187 210" stroke="#e3ac64" fill="none" strokeWidth={15}/>
        <path d="M181 93 L221 102 L199 151 L177 141Z" fill="#ba7354" stroke={navy} strokeWidth={2}/>
        <path d="M209 105 Q216 83 256 92 C299 115 257 152 219 139 Q203 130 209 105" fill="#b5abea" stroke={navy} strokeWidth={2}/>
        <path d="M215 110 Q240 118 268 109 M215 122 Q244 132 265 122" fill="none" stroke="#6557a6" strokeWidth={3}/>
        <path d="M118 89 C85 49 142 8 176 16 C200 0 262 22 265 47 C310 65 266 119 222 99 Q177 116 160 97 Q138 111 118 89" fill="#ffb1a8" stroke={navy} strokeWidth={2}/>
        <path d="M133 72 Q147 61 131 45 M172 29 Q158 56 187 52 T215 33 M165 84 Q178 62 204 75 T233 61 Q240 47 255 69" fill="none" stroke="#ca6665" strokeWidth={5} strokeLinecap="round"/>
        <path d="M74 53 H146 M258 125 H326 M70 126 H189 M191 180 H326" stroke={navy} strokeWidth={2}/>
        <text x="56" y="59">K</text><text x="342" y="130">L</text><text x="55" y="131">M</text><text x="342" y="185">N</text>
      </Diagram>
    ),
    prompt: "Bisiklet süren Deniz yol işaretini yorumluyor, virajda dengesini koruyor ve bu sırada solunumu kendiliğinden sürüyor. Bu üç işlevin yönetiminde öne çıkan bölümleri modeldeki harflerle ve adlarıyla eşleştirin.",
    answer: "K, beyin, yol işaretini yorumlar. L, beyincik, dengenin ve kasların uyumlu çalışmasının düzenlenmesine yardım eder. M, omurilik soğanı, solunum gibi yaşamsal olayları düzenler.",
  },
  {
    code: "FB.6.3.8", topic: "Ergenliğe geçiş",
    prompt: "Aynı yaştaki Ece’nin boyu hızla uzuyor, yakın arkadaşı ise henüz böyle bir değişiklik görmüyor. İkisi de bazen yalnız kalma isteği duyuyor. Bu gözlemleri bedensel ve ruhsal olarak sınıflandırın. İki arkadaşın farklı hızlarda gelişmesi hakkında hangi sonuca ulaşılabilir?",
    answer: "Boy uzaması bedensel, bazen yalnız kalmak istemek ruhsal bir değişimdir. Ergenlikte değişimlerin başlama zamanı ve hızı kişiden kişiye farklılık gösterebilir. Yalnız bu gözlemlerden bir gelişim sorunu olduğu sonucuna varılamaz.",
  },
  {
    code: "FB.6.4.1", topic: "Işığın yansıması",
    figure: (
      <Diagram label="Paralel gelen kırmızı ışınlar K yüzeyinden paralel, L yüzeyinden değişik yönlerde mavi ışınlar olarak yansıyor." h={148}>
        <Reflection x={9} rough={false}/><Reflection x={214} rough/>
        <text x={200} y="141" fontSize={13}>Kırmızı oklar gelen, mavi oklar yansıyan ışınlardır.</text>
      </Diagram>
    ),
    prompt: "K ve L yüzeylerinden hangisi cilalı metal, hangisi mat kâğıt olabilir? Mat kâğıtta kendi yüzümüzü net göremediğimiz hâlde kâğıdı nasıl görebildiğimizi modelden yararlanarak açıklayın.",
    answer: "K cilalı metal olabilir. Paralel ışınlar düzenli yansır. L mat kâğıt olabilir. Küçük pürüzler ışığı farklı yönlere dağıtır. Işığın bir bölümü gözümüze ulaştığı için kâğıdı görürüz, ancak yüzümüzün net görüntüsü oluşmaz.",
  },
  {
    code: "FB.6.2.1", topic: "Dengelenmiş kuvvetler",
    figure: <Forces label="Sola 18 N, sağa 11 N ve büyüklüğü bilinmeyen F kuvveti uygulanıyor." left={["18 N"]} right={["11 N","F"]}/>,
    prompt: "Yatay kuvvetler dengededir. Önce F kuvvetini bulun. Ardından sadece F’nin yönü ters çevrilirse yeni bileşke kaç newton olur ve hangi yöne doğrudur?",
    answer: "Sağ ve sol toplamları eşit olduğundan 11 + F = 18, buradan F = 7 N bulunur. Yönü değişince sola 18 + 7 = 25 N, sağa 11 N etki eder. Yeni bileşke sola 14 N olur.",
  },
  {
    code: "FB.6.3.1", topic: "Üreme çeşitleri",
    figure: (
      <Diagram label="A'da bir maya hücresinin yüzeyindeki çıkıntı büyüyüp ayrılıyor. B'de yumurta ve sperm birleşerek tek hücre oluşturuyor." h={176}>
        <text x="22" y="48">A</text><text x="22" y="138">B</text>
        {[81,205,325].map((x,i)=><g key={x}><ellipse cx={x} cy="45" rx="20" ry="26" fill="#ffdfa5" stroke={rust} strokeWidth={2}/>{i>0 && <ellipse cx={x+(i===1?21:40)} cy="30" rx={10+i} ry={12+i} fill="#ffdfa5" stroke={rust} strokeWidth={2}/>}</g>)}
        <Arrow a={[116,45]} b={[170,45]}/><Arrow a={[255,45]} b={[295,45]}/>
        <path d="M42 88 H387" stroke="#94a3b8"/>
        <circle cx="82" cy="133" r="24" fill="#ffcbca" stroke={rust} strokeWidth={2}/>
        <text x="128" y="139">+</text>
        <ellipse cx="167" cy="133" rx="10" ry="6" fill={teal}/>
        <path d="M176 133 Q190 121 201 133 T226 133" fill="none" stroke={teal} strokeWidth="3"/>
        <Arrow a={[240,133]} b={[295,133]}/>
        <circle cx="333" cy="133" r="26" fill="#ffe4e6" stroke={rust} strokeWidth={2}/>
        <circle cx="333" cy="133" r="9" fill={teal}/>
      </Diagram>
    ),
    prompt: "A ve B süreçlerinde yeni bir canlı oluşmaya başlıyor. Döllenme ve kalıtsal çeşitlilik açısından karşılaştırın. A’da görülen üreme biçiminin özel adını yazın.",
    answer: "A tomurcuklanmadır. Eşeysizdir, döllenme olmaz ve yavru kural olarak ana canlıyla aynı kalıtsal özellikleri taşır. B’de yumurta ile sperm birleşir. Döllenme ile gerçekleşen bu eşeyli üreme kalıtsal çeşitlilik sağlar.",
  },
  {
    code: "FB.6.3.2", topic: "Tozlaşma ve meyve",
    prompt: "Aynı bahçede böceklerle tozlaşan bir bitkinin benzer 20 çiçeğinden 10’u ışık ve hava geçiren, böcek geçirmeyen ince tülle örtülüyor. Açık çiçeklerin sekizi, örtülülerin biri meyve veriyor. Sonuç böceklerin hangi görevini destekler? Neden örtülü tek bir çiçeğin meyve vermesi bu yorumu geçersiz kılmaz?",
    answer: "Böcekler polenleri tepeciğe taşıyarak tozlaşmayı kolaylaştırır. Açık grupta meyve oluşumunun fazla olması bu görüşü destekler. Örtülü çiçeklerden biri kendi poleniyle tozlaşmış olabilir. Sonuç, böceklerin her durumda zorunlu olduğunu göstermez.",
  },
  {
    code: "FB.6.3.3", topic: "Çimlenme deneyi",
    figure: (
      <Diagram label="Beşinci gün 20 tohumdan çimlenenlerin sayısı. 0 mL su ile 0, 5 mL ile 12, 10 mL ile 18, 40 mL ile 5." h={218}>
        <text x="200" y="21">5. gün çimlenen tohum sayısı</text>
        {[0,5,10,15,20].map(t=><g key={t}><text x="20" y={169-t*6}>{t}</text><path d={`M40 ${164-t*6} H389`} stroke="#cbd5e1"/></g>)}
        {[0,12,18,5].map((n,i)=><g key={n}>
          <rect x={60+i*87} y={164-n*6} width="44" height={n*6} fill={teal}/>
          <text x={82+i*87} y={157-n*6}>{n}</text>
          <text x={82+i*87} y="186">{[0,5,10,40][i]} mL</text>
        </g>)}
        <text x="200" y="210" fontSize="14">Kap başına eklenen su miktarı</text>
      </Diagram>
    ),
    prompt: "Her kapta aynı türden 20 tohum bulunuyor. Diğer koşullar eşit. “Eklenen su arttıkça çimlenen tohum sayısı daima artar.” hipotezini iki veriyle değerlendirin. En fazla su verilen kaptaki sonucu açıklayabilecek yeni bir hipotez yazın.",
    answer: "10 mL’de 18, 40 mL’de yalnız 5 tohum çimlenmiştir. Bu iki veri sürekli artış hipotezini çürütür. Yeni hipotez olarak fazla suyun tohumların oksijen almasını sınırladığı ve bu yüzden çimlenmeyi azalttığı öne sürülebilir.",
  },
  {
    code: "FB.6.3.4", topic: "Hayvanlarda gelişme",
    figure: (
      <Diagram label="K yumurta, solungaçlı iribaş, ergin kurbağa sırasıyla gelişiyor. L yumurta, civciv, tavuk sırasıyla gelişiyor." h={136}>
        {["K","L"].map((l,i)=><g key={l} transform={`translate(0 ${37+i*61})`}>
          <text x="16" y="5">{l}</text>
          <Box x={70} y={0} w={80} label="Yumurta"/>
          <Arrow a={[112,0]} b={[134,0]}/>
          <Box x={206} y={0} w={140} label={i?"Civciv":"Solungaçlı iribaş"} tint="#ccfbf1"/>
          <Arrow a={[278,0]} b={[300,0]}/>
          <Box x={347} y={0} w={88} label={i?"Tavuk":"Kurbağa"}/>
        </g>)}
      </Diagram>
    ),
    prompt: "“Yumurtadan çıkan her hayvan başkalaşım geçirir.” iddiasını K ve L’deki gelişim basamaklarına dayanarak değerlendirin. İki hayvanın yavrularını ergin biçimleriyle karşılaştırın.",
    answer: "İddia yanlıştır. K’de iribaş solungaçlı ve kuyrukludur. Bacakları gelişir, kuyruğu kaybolur ve solunumu değişir. Bu bir başkalaşımdır. L’de civciv ergin tavuğun genel vücut planına sahiptir, başkalaşım geçirmeden gelişir.",
  },
  {
    code: "FB.6.3.6", topic: "Refleks ve sinirler",
    figure: (
      <Diagram label="El derisinden K yoluyla omuriliğe ileti gidiyor. Omurilikten L yoluyla kol kasına ve M yoluyla beyne ileti gidiyor." h={158}>
        <Box x={65} y={111} w={99} label="El derisi"/>
        <Box x={200} y={111} w={94} label="Omurilik" tint="#ffdfa5"/>
        <Box x={337} y={111} w={100} label="Kol kası"/>
        <Box x={200} y={28} w={94} label="Beyin" tint="#ffdfa5"/>
        <Arrow a={[116,111]} b={[151,111]}/><Arrow a={[249,111]} b={[285,111]}/><Arrow a={[200,93]} b={[200,46]}/>
        <text x="133" y="96">K</text><text x="267" y="96">L</text><text x="217" y="75">M</text>
      </Diagram>
    ),
    prompt: "Sıcak tepsiye dokunan elin hızla çekilmesini gösteren modelde hangi iki yol bu refleks için gereklidir? M yolunun görevi nedir? Bu modelde elin çekilmesi için beynin karar vermesini beklemek gerekir mi?",
    answer: "K uyarıyı deriden omuriliğe taşır, L omurilikten kasa komut iletir. Bu iki yol çekme refleksi için gereklidir. M, bilginin beyne ulaşıp sıcaklığın bilinçli olarak algılanmasını sağlar. Refleks için beynin karar vermesi beklenmez.",
  },
  {
    code: "FB.6.3.8", topic: "Ergenliğe geçiş",
    prompt: "Bir öğrencinin günlüğünde “Bu ay daha çok terliyorum. Dün sevindiğim bir şeye bugün çok alındım. Arkadaşlarımın düşüncelerini eskisinden fazla önemsiyorum.” yazıyor. Bir bedensel ve iki ruhsal değişimi belirleyin. Her sınıf arkadaşının aynı hafta bu deneyimleri yaşayacağı söylenebilir mi?",
    answer: "Terlemenin artması bedenseldir. Duygu durumunun değişmesi ve arkadaş görüşlerine daha fazla önem verilmesi ruhsal ve sosyal değişimlerdir. Gelişim zamanı ve değişimlerin şiddeti kişiden kişiye farklılık gösterir.",
  },
  {
    code: "FB.6.4.1", topic: "Işığın yansıması",
    figure: (
      <Diagram label="Lamba soldan bir yüzeyi aydınlatıyor. K, L ve M farklı yönlerden gözlem yapıyor. Düz yüzeyde yansıma doğrultusu M’ye uzanıyor." h={198}>
        <circle cx="43" cy="48" r="18" fill="#fbbf24"/>
        <text x="43" y="87">Lamba</text>
        <Arrow a={[64,63]} b={[195,155]} color={rust}/>
        <path d="M100 157 H302" stroke={navy} strokeWidth={6}/>
        <path d="M201 155 L350 48" fill="none" stroke={blue} strokeWidth={3} strokeDasharray="7 5"/>
        {["K","L","M"].map((k,i)=><g key={k} transform={`translate(${127+113*i} 46)`}>
          <text y="-24">{k}</text>
          <path d="M-19 0 Q0 -19 19 0 Q0 19 -19 0" stroke={navy} fill="#fff" strokeWidth={2}/>
          <circle r="6"/>
        </g>)}
        <text x={200} y={185} fontSize={14}>Kesik çizgi, aynadaki yansıma yönüdür.</text>
      </Diagram>
    ),
    prompt: "Lambadan çıkan dar ışık demeti önce düz aynaya, sonra aynı yere konulan mat beyaz kartona düşüyor. Aynadan yansıyan ışık hangi gözlemciye ulaşır? Karton kullanıldığında diğer gözlemciler de aydınlık bir leke görebilir mi? Açıklayın.",
    answer: "Aynada düzenli yansıma olduğundan gösterilen demet M’ye ulaşır. Mat karton ışığı birçok yöne dağıtır. Bu yüzden K ve L de karton üzerindeki aydınlık lekeyi görebilir.",
  },
  {
    code: "FB.6.2.1", topic: "Bileşke kuvvet",
    figure: (
      <Diagram label="K arabası sola 16 N ve sağa 24 N, L arabası sola 21 N ve sağa 13 N kuvvetlerin etkisinde." h={172}>
        {["K","L"].map((k,i)=><g key={k} transform={`translate(0 ${48+i*79})`}>
          <rect x="156" y="-25" width="88" height="42" rx="7" fill={i?"#bbf7d0":"#ffdfa5"}/>
          <circle cx="174" cy="21" r="10"/><circle cx="226" cy="21" r="10"/>
          <text x="200" y="3">{k}</text>
          <Arrow a={[156,0]} b={[156-[16,21][i]*5,0]} color={rust}/>
          <Arrow a={[244,0]} b={[244+[24,13][i]*5,0]} color={teal}/>
          <text x="99" y="-9">{i?21:16} N</text><text x="294" y="-9">{i?13:24} N</text>
        </g>)}
      </Diagram>
    ),
    prompt: "“K ve L arabalarına etki eden bileşke kuvvetler aynıdır.” diyen öğrenci hangi özelliği gözden kaçırmıştır? İşlemlerinizi yazarak arabaları dengeleyecek kuvvetleri ayrı ayrı belirtin.",
    answer: "K için 24 − 16 = 8 N sağa, L için 21 − 13 = 8 N sola bulunur. Büyüklükler eşit olsa da yönler zıttır. K’yi sola 8 N, L’yi sağa 8 N kuvvet dengeler.",
  },
  {
    code: "FB.6.3.1", topic: "Kalıtsal çeşitlilik",
    prompt: "Bir tarlaya tek bir sağlıklı patates bitkisinin yumrularından, başka bir tarlaya ise farklı patates bitkilerinin çapraz tozlaşması ve döllenmesiyle oluşan tohumlardan ekim yapılıyor. Belirli bir kalıtsal özelliğe sahip bitkilerde etkili olan hastalık iki tarlaya da ulaşırsa hangi tarlada bitkilerin hastalığa tepkilerinin birbirine daha çok benzemesi beklenir? Neden?",
    answer: "Yumrularla ekilen tarlada benzer tepkiler beklenir. Tek bitkiden eşeysiz üremeyle yetişenler aynı kalıtsal özellikleri taşır. Eşeyli üremeyle oluşan tohumlardan yetişenler arasında farklılıklar olabilir. Bu, ikinci tarladaki bütün bitkilerin dayanıklı olduğu anlamına gelmez.",
  },
  {
    code: "FB.6.3.2", topic: "Bitkilerde büyüme",
    figure: (
      <Diagram label="Başlangıçta her iki fide 4 cm. Yedinci gün K aydınlıkta 10 cm yeşil ve dik, L karanlıkta 15 cm sarı ve ince." h={195}>
        {[0,1].map(i=><g key={i} transform={`translate(${107+i*186} 0)`}>
          <text y="21">{i?"L · Karanlık":"K · Aydınlık"}</text>
          <path d="M-62 42 V146 M-66 42 h8 M-66 76 h8 M-66 146 h8" fill="none" stroke={navy}/>
          <text x="-80" y="47">15</text><text x="-80" y="81">10</text><text x="-80" y="151">0</text>
          <path d="M-26 146 h52 l-5 23 h-42 Z" fill="#b36446"/>
          <path d={i?"M0 146 Q7 91 0 42":"M0 146 V76"} stroke={i?"#cb9c21":teal} strokeWidth={i?3:7} fill="none"/>
          <path d="M0 106 Q20 76 42 89 Q32 112 0 106 M0 94 Q-30 90 -36 70 Q-4 64 0 94" fill={i?"#eac544":"#309b6b"} transform={i?"translate(0 -19) scale(.8)":undefined}/>
          <text y="188">{i?"Sarı, ince":"Yeşil, dik"}</text>
        </g>)}
        <text x="200" y="125" fontSize={14}>cm</text>
      </Diagram>
    ),
    prompt: "Başlangıçta boyları 4 cm olan aynı tür iki fidenin bir hafta sonundaki durumları verilmiştir. Su, toprak ve sıcaklık aynıdır. Her iki fidenin boy artışını bulun. Yalnızca uzamaya bakarak daha sağlıklı gelişen fideyi seçmek neden yanıltıcı olur?",
    answer: "K 10 − 4 = 6 cm, L 15 − 4 = 11 cm uzamıştır. L daha çok uzasa da sarı ve incedir. K ışıkta yeşil ve dik kalmıştır. Boy artışı tek başına sağlıklı gelişimi göstermez. Bitki ışık yardımıyla besin üretir.",
  },
  {
    code: "FB.6.3.3", topic: "Çimlenme deneyi",
    figure: (
      <Diagram label="X ve Y’de eşit sayıda nohut aynı miktar suda, aynı sıcaklıktadır. Y’ye hava pompası bağlanmıştır." h={187}>
        {[0,1].map(i=><g key={i} transform={`translate(${84+i*165} 0)`}>
          <text y="24">{i?"Y":"X"}</text>
          <rect x="-48" y="81" width="96" height="69" fill="#bce6fa"/>
          <path d="M-48 46 V150 H48 V46" fill="none" stroke={navy} strokeWidth="3"/>
          {[-32,-12,10,30].map(n=><circle key={n} cx={n} cy="139" r="9" fill="#d39146" stroke="#9e4c20"/>)}
          <text y="174">22 °C</text>
        </g>)}
        <path d="M249 126 V59 Q249 38 268 38 H352 V96" stroke={teal} strokeWidth={4} fill="none"/>
        {[0,1,2].map(i=><circle key={i} cx={235-7*(i%2)} cy={118-i*14} r={5-i} stroke={blue} fill="#fff"/>)}
        <rect x="312" y="94" width="79" height="50" fill="#ccfbf1" rx="7"/>
        <text x="352" y="115">Hava</text><text x="352" y="133">pompası</text>
      </Diagram>
    ),
    prompt: "Aynı tür nohutlarla kurulan bu düzeneklerde su miktarı, ışık ve sıcaklık eşittir. Araştırılan etkenle ilgili sınanabilir bir hipotez yazın. Hangi sonuç hipotezinizi destekler? X kabında hiç oksijen bulunmadığı söylenebilir mi?",
    answer: "Örnek hipoteze göre suda kullanılabilir oksijen arttığında aynı sürede daha çok nohut çimlenir. Hava verilen Y’de daha fazla nohut çimlenmesi bunu destekler. X’te pompa bulunmasa da suda çözünmüş oksijen olabilir.",
  },
  {
    code: "FB.6.3.4", topic: "Hayvanlarda üreme",
    prompt: "Bir yunus yavrusunu doğurup sütle besler. Bir penguen yumurtlar ve yavrusuna yiyecek taşır. Birçok balık türünde ise yumurta ve spermler suda birleşir. Bu örneklerden yararlanarak “Suda yaşayanların hepsinde döllenme dışarıda olur.” ve “Yumurtlayan hayvanlar yavru bakımı yapmaz.” yargılarını değerlendirin.",
    answer: "Her iki genelleme de yanlıştır. Yunus suda yaşasa da bir memelidir, döllenme anne vücudunda gerçekleşir. Penguen ise yumurtladığı hâlde yavrusunu besler. Bazı balıklardaki dış döllenme bütün su canlılarına genellenemez.",
  },
  {
    code: "FB.6.3.6", topic: "Sinir sistemi modeli",
    figure: (
      <Diagram label="Bir robotta A kamera verilerini yorumlayıp hedef seçiyor. B sağ ve sol tekerleri uyumlu çalıştırıyor. C motorun soğutma sistemini otomatik düzenliyor." h={178}>
        {["Hedef seçimi","Denge ve uyum","Otomatik soğutma"].map((text,i)=><g key={text}>
          <Box x={38} y={34+54*i} w={44} label={"ABC"[i]} tint="#ffdfa5"/>
          <Box x={152} y={34+54*i} w={172} label={text}/>
          <path d={`M238 ${34+54*i} H259 L288 ${64+26*i}`} stroke={navy} strokeWidth="2" fill="none"/>
        </g>)}
        <rect x="289" y="40" width="88" height="94" rx="12" fill="#cbd5e1" stroke={navy} strokeWidth={2}/>
        <rect x="300" y="51" width="66" height="31" rx="12" fill={navy}/>
        {[313,353].map(x=><circle key={x} cx={x} cy="66" r="6" fill="#a7f3d0"/>)}
        <path d="M333 40 V22 M308 101 H358 M308 114 H358" stroke={navy} strokeWidth={4}/><circle cx="333" cy="20" r="7" fill={rust}/>
        {[308,358].map(x=><rect key={x} x={x-10} y={134} width="20" height="20" rx="5"/>)}
      </Diagram>
    ),
    prompt: "Robotu, insanın sinir sistemini anlatan bir benzetme olarak kullanın. A, B ve C birimlerini beyin, beyincik ve omurilik soğanıyla eşleştirin. C biriminin insan vücudundaki karşılığının yönettiği iki yaşamsal olayı yazın.",
    answer: "A, bilgiyi yorumlayıp karar veren beyne benzer. B, hareketlerin uyumunu sağlayan beyinciğe benzer. C, yaşamsal işlevleri kendiliğinden düzenleyen omurilik soğanını temsil eder. Örnekler solunum ve kalp atışıdır.",
  },
  {
    code: "FB.6.3.8", topic: "Ergenliğe geçiş",
    prompt: "Bir sınıfta ergenlikle ilgili üç görüş dile getiriliyor. “Yalnız erkeklerin boyu uzar.” “Ergenlikte kişisel alan istemek mümkündür.” “Ses değişimi herkeste aynı ölçüde olur.” Her görüşü değerlendirip yanlış olanları düzeltin. Hangisi ruhsal bir değişimle ilgilidir?",
    answer: "İlk görüş yanlıştır. Hem kızların hem erkeklerin boyu uzar. İkinci görüş doğrudur ve ruhsal bir değişimle ilgilidir. Üçüncü görüş yanlıştır. Sesin değişme derecesi kişiden kişiye farklılık gösterir.",
  },
  {
    code: "FB.6.4.1", topic: "Işığın yansıması",
    figure: (
      <Diagram label="A’da bir ağacın sudaki ters görüntüsü bütün, B’de ise aynı ağaç dalgalı su üzerinde kesik ve bozuk görünüyor." h={201}>
        {[0,1].map(i=><g key={i} transform={`translate(${10+197*i} 4)`}>
          <rect width="183" height="172" rx="10" fill="#dbeafe"/>
          <path d="M0 87 H183 V172 H0Z" fill="#8ed3e7"/>
          <path d="M91 87 V56" stroke="#895025" strokeWidth="10"/>
          <path d="M91 10 L60 66 H122Z" fill={teal}/>
          {i?(
            <g>
              <path d="M106 88 V100 M92 102 V109" stroke="#895025" strokeWidth="9"/>
              <path d="M71 110 h56 M54 120 h51 M86 130 h34 M77 143 h28 M107 153 h12" stroke={teal} strokeWidth="7"/>
              {[0,1,2,3].map(n=><path key={n} d={`M0 ${88+20*n} q15 -8 30 0 t30 0 t30 0 t30 0 t30 0 t30 0`} fill="none" stroke="#fff" strokeWidth="2"/>)}
            </g>
          ):(
            <g><path d="M91 88 V114" stroke="#895025" strokeWidth="10"/><path d="M91 164 L60 108 H122Z" fill={teal}/><path d="M0 88 H183" stroke="#fff" strokeWidth="2"/></g>
          )}
          <text x="91" y="191">{i?"B":"A"}</text>
        </g>)}
      </Diagram>
    ),
    prompt: "Aynı gölde, aynı noktadan ve aynı aydınlatmada iki fotoğraf çekiliyor. Hangisinde rüzgârın daha güçlü estiğini düşünürsünüz? Görüntünün bozulmasını su yüzeyi ve yansıyan ışığın yönleriyle ilişkilendirin.",
    answer: "B’de rüzgârın daha güçlü olması beklenir. Dalgalar yüzeyin farklı yerlerinde eğimi değiştirir. Işık farklı yönlere yansıdığından görüntü parçalı görünür. A’da durgun suyun daha düzgün yüzeyi net bir görüntü oluşturur.",
  },
  {
    code: "FB.6.2.1", topic: "Bileşke kuvvet",
    prompt: "Bir kızağı Ayşe doğuya 26 N, Can batıya 18 N kuvvetle çekiyor. Deniz de aynı doğrultuda çekmeye başlayınca bileşke batıya 5 N oluyor. Başka yatay kuvvet yoksa Deniz’in uyguladığı kuvvetin büyüklüğü ve yönü nedir? Bu üç kuvveti dengelemek için gereken ek kuvveti de bulun.",
    answer: "Başlangıçta bileşke doğuya doğru 26 − 18 = 8 N olur. Deniz bu kuvveti dengeleyip ayrıca batıya 5 N büyüklüğünde bir bileşke oluşturmalıdır. Bu nedenle batıya 8 + 5 = 13 N uygular. Son durumda denge için doğuya 5 N daha gerekir.",
  },
  {
    code: "FB.6.3.1", topic: "Üreme çeşitleri",
    prompt: "Tek bir fasulye bitkisinin çiçeğinde kendi poleniyle tozlaşma, ardından döllenme ve tohum oluşumu gözleniyor. Bir sardunyanın kesilen dalı ise suda köklenip yeni bir bitki oluşturuyor. “Her iki durumda da tek bitki kullanıldığı için üreme eşeysizdir.” yorumundaki hatayı açıklayın.",
    answer: "Ayırt edici ölçüt döllenmenin olup olmamasıdır. Fasulyede aynı bitkiden gelen üreme hücreleri birleştiği için üreme eşeylidir. Sardunyada gövde parçası döllenme olmadan gelişir, bu yüzden üreme eşeysizdir.",
  },
  {
    code: "FB.6.3.2", topic: "Meyve ve tohum",
    figure: (
      <Diagram label="Çiçek kesitinde K dışta bulunan yumurtalığı, L içteki tohum taslaklarından birini gösteriyor. Gelişim sonunda oluşan meyvede P dış etli kısmı, R içteki tanelerden birini gösteriyor." h={196}>
        <text x="88" y="23">Çiçek kesiti</text><text x="312" y="23">Meyve kesiti</text>
        <path d="M89 171 V43 M72 44 H106" stroke={teal} strokeWidth="9" strokeLinecap="round"/>
        <ellipse cx="89" cy="119" rx="42" ry="46" fill="#86d7ac" stroke={teal} strokeWidth="3"/>
        <ellipse cx="89" cy="119" rx="24" ry="33" fill="#eefcf4"/>
        <circle cx="89" cy="109" r="7" fill="#e7b349"/><circle cx="89" cy="131" r="7" fill="#e7b349"/>
        <Arrow a={[149,119]} b={[243,119]}/>
        <circle cx="312" cy="119" r="59" fill="#ff8e78" stroke={rust} strokeWidth={2}/>
        <ellipse cx="312" cy="119" rx="28" ry="39" fill="#fce2b2"/>
        <ellipse cx="312" cy="104" rx="7" ry="11" fill="#754126"/><ellipse cx="312" cy="134" rx="7" ry="11" fill="#754126"/>
        <path d="M312 60 Q313 47 325 40" stroke={teal} strokeWidth="6" fill="none"/>
        <path d="M25 85 L56 100 M29 153 L86 131 M248 76 L270 99 M375 159 L315 134" stroke={navy} fill="none" strokeWidth="2"/>
        <text x="18" y="80">K</text><text x="21" y="163">L</text><text x="239" y="71">P</text><text x="383" y="168">R</text>
      </Diagram>
    ),
    prompt: "Modelde K yumurtalığı, L bir tohum taslağını gösteriyor. Döllenmeden sonra K ve L’nin hangi harflerle gösterilen yapılara dönüştüğünü yazın. Aynı çiçekte tek yumurtalık olmasına rağmen meyvede iki tohum bulunmasını açıklayın.",
    answer: "K, P ile gösterilen meyve kısmını oluşturur. L’den R ile gösterilen tohum gelişir. Bir yumurtalık içinde birden çok tohum taslağı bulunabilir. İki taslakta döllenme ve gelişme gerçekleştiğinde aynı meyvede iki tohum oluşabilir.",
  },
  {
    code: "FB.6.3.3", topic: "Deney tasarımı",
    prompt: "Arda, ışığın fasulye tohumlarının çimlenmesi için zorunlu olduğunu düşünüyor. Bir kabı güneş alan sıcak pencere önüne, diğerini karanlık ve soğuk bir dolaba koyuyor. Yalnız ilk kapta çimlenme olursa Arda’nın iddiası kanıtlanır mı? Deneyi düzeltin ve hangi gözlemin iddiayı çürüteceğini yazın.",
    answer: "Hayır, aynı anda ışık ve sıcaklık değişmiştir. Aynı türden eşit sayıda sağlıklı tohum, aynı uygun sıcaklık, nem ve hava koşullarında tutulmalıdır. Sadece bir kap ışık almalıdır. Karanlık kaptaki bir fasulye tohumunun bile çimlenmesi ışığın zorunlu olduğu iddiasını çürütür.",
  },
  {
    code: "FB.6.3.4", topic: "Yavru gelişimi",
    prompt: "Bir göletteki kurbağalar yumurtalarını suya, kıyıdaki ördekler ise kabuklu yumurtalarını karadaki yuvalarına bırakıyor. Göletin su seviyesi hızla düşerse hangi türün yumurtaları ve ilk gelişim evresi doğrudan daha büyük risk taşır? İki canlının yumurta ve yavru gelişimini karşılaştırın.",
    answer: "Kurbağa yumurtaları ile suda yaşayan ve solungaçla soluyan iribaşlar daha doğrudan risk altındadır. Ördeğin kabuklu yumurtaları karada gelişir ve yavru akciğerle solur. Kuraklık ördeklerin beslenmesini de etkileyebilir, ancak yumurtalarının gelişmesi için su altında kalmaları gerekmez.",
  },
  {
    code: "FB.6.3.6", topic: "Sinirsel iletim",
    figure: (
      <Diagram label="Merkezde omurilik var. Ayak derisinden omuriliğe ve omurilikten beyne ileti yolları açık. Omurilikten bacak kasına giden yol X noktasında kesilmiş." h={190}>
        <Box x={201} y={26} w={110} label="Beyin" tint="#ffdfa5"/>
        <Box x={201} y={99} w={102} label="Omurilik" tint="#ffdfa5"/>
        <Box x={71} y={159} w={120} label="Ayak derisi"/>
        <Box x={328} y={159} w={122} label="Bacak kası"/>
        <Arrow a={[201,82]} b={[201,45]}/>
        <Arrow a={[93,139]} b={[146,106]}/>
        <path d="M255 105 L278 119" stroke={blue} strokeWidth="4"/>
        <Arrow a={[296,131]} b={[316,143]}/>
        <path d="M279 116 l16 16 M295 116 l-16 16" stroke={rust} strokeWidth="4"/>
        <text x="307" y="110" fill={rust}>X</text>
      </Diagram>
    ),
    prompt: "Modelde yalnızca X noktasındaki bağlantı kesiliyor. Ayağa dokunan sivri bir cismin uyarısı beyne ulaşabilir mi? Gösterilen bacak kası bu yoldan gelen komutla ayağı geri çekebilir mi? Okları izleyerek iki cevabınızı da gerekçelendirin.",
    answer: "Ayak derisinden omuriliğe ve oradan beyne uzanan yol açık olduğundan uyarı beyne ulaşabilir. Omurilikten bacak kasına giden yol X’te kesildiği için bu kas gösterilen yoldan komut alamaz. Uyarının algılanmasıyla hareketin oluşması ayrı aşamalardır.",
  },
];
