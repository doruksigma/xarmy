import type { Course } from "./courses";

// The subject covers share a hand-drawn outline and their own local gradient.
export default function Art({ id }: { id: Course["id"] }) {
  const fill = "url(#shade-" + id + ")";
  return <svg viewBox="0 0 210 152" aria-hidden="true" fill="none" stroke="#14223d" strokeWidth="3.6" strokeLinejoin="round" strokeLinecap="round">
    <defs>
      <linearGradient id={"shade-" + id} x2=".8" y2="1">
        <stop stopColor="white"/><stop offset="1" stopColor="currentColor"/>
      </linearGradient>
    </defs>
    <circle cx="105" cy="76" r="60" stroke="currentColor" strokeOpacity=".15" strokeWidth="1"/>
    <circle cx="105" cy="76" r="49" fill="currentColor" fillOpacity=".1" stroke="none"/>
    <ellipse cx="106" cy="132" rx="58" ry="6" fill="#091229" opacity=".5" stroke="none"/>
    <g fill="currentColor" stroke="none">
      <path d="M43 32q0 10-10 10 10 0 10 10 0-10 10-10-10 0-10-10M172 88q0 9-9 9 9 0 9 9 0-9 9-9-9 0-9-9"/>
      <circle cx="37" cy="97" r="2"/><circle cx="154" cy="28" r="2"/><circle cx="168" cy="47" r="3"/>
    </g>
    {id === "matematik" && <>
      <g transform="rotate(-13 98 77)">
        <rect x="58" y="26" width="77" height="103" rx="11" fill="#7956b6"/>
        <rect x="58" y="20" width="77" height="103" rx="11" fill={fill}/>
        <rect x="67" y="30" width="59" height="26" rx="5" fill="#153858"/>
        <path d="M79 42h9M83.5 37v10m13-2 7-7m-6 0 6 7m8-5h7m-7 5h7" stroke="#8affdf" strokeWidth="2.6"/>
        {Array.from({length:9},(_,i)=><rect key={i} x={68+i%3*20} y={65+Math.floor(i/3)*17} width="14" height="12" fill={i===6?"#ffb746":"#f8f7ff"} rx="3" strokeWidth="2.4"/>)}
      </g>
      <path fill="#ffc762" fillRule="evenodd" d="m98 117 57-53 5 65Zm27-7 19-17 2 21Z"/>
      <path strokeWidth="2" d="m113 116-1 4m9-2-1 4m10-3-1 4m10-2-1 4m10-3-1 4"/>
    </>}
    {id === "fen" && <>
      <g transform="rotate(21 136 81)">
        <rect x="121" y="45" width="24" height="80" rx="12" fill="#b4dbff"/>
        <path d="M125 71h16v41a8 8 0 0 1-16 0Z" fill="#a265dc" stroke="none"/>
        <rect x="117" y="39" width="32" height="9" rx="4" fill="#d2e8ff"/>
        <path stroke="#fff" strokeWidth="3" d="M138 57v34"/>
      </g>
      <path d="M77 35v29l-29 46q-8 17 9 17h69q16 0 8-17l-29-46V35" fill={fill}/>
      <path d="M70 84q9-6 21-1t22-1l17 30q5 10-7 10H60q-12 0-7-10Z" fill="#07ba9e" stroke="none"/>
      <path d="m78 73-16 28" stroke="white" strokeWidth="5"/>
      <rect x="71" y="29" width="41" height="10" rx="5" fill="#e7f8fd"/>
      <g fill="#bbffee" strokeWidth="2"><circle cx="87" cy="97" r="5"/><circle cx="107" cy="111" r="7"/><circle cx="103" cy="72" r="4"/><circle cx="118" cy="18" r="6" fill="#69e7c0"/><circle cx="75" cy="18" r="4"/></g>
    </>}
    {id === "sosyal" && <>
      <path d="M101 102v19h-19q-9 0-10 10h68q0-10-10-10h-19v-19Z" fill="#ffbc53"/>
      <path d="M77 115Q167 125 156 54q-5-23-25-34l-5 8q39 27 13 64-19 23-57 15Z" fill="#ffbc53" />
      <path d="m73 118 61-104" stroke="#ffcc72" strokeWidth="5"/>
      <circle cx="104" cy="66" r="44" fill="#4fa8f8"/>
      <path d="M65 50q46 0 68 46m-47 8q30-17 38-76m-31-2q-26 48 16 82m-47-33q44-9 85-9" stroke="#daeefe" strokeWidth="1.8" opacity=".7"/>
      <path d="M62 58q6-27 35-34l15 7-9 9-15-3-7 7 3 12-10 6 5 10 11 3 2 8-11 16q-24-17-19-41Zm84 1-11 6-4 10-12 2-6 14-11-1-1-14-9-9 8-13 14 4 1-10 11-2 5-12q12 10 15 25Z" strokeWidth="2.3" fill="#85dc93"/>
      <circle cx="104" cy="66" r="44"/>
      <path stroke="white" strokeWidth="4" opacity=".65" d="M75 46q6-9 14-12"/>
    </>}
    {id === "turkce" && <>
      <path d="M45 51q30-9 59 8 28-17 61-8v73q-30-8-61 6-32-14-59-6Z" fill="#e45d64"/>
      <path d="M51 41q24-5 53 9 28-15 54-9v72q-27-6-54 11-25-15-53-11Z" fill="#ffebcd"/>
      <path d="M58 33q20 1 46 17 21-15 46-17v69q-25 1-46 18-26-16-46-18Z" fill={fill}/>
      <path d="M104 51v69"/>
      <path d="M68 53q12 2 24 9M68 66q12 2 24 9M68 79q12 2 17 6M115 62q10-7 22-9M115 75q10-7 22-9M115 88l9-5" stroke="#874352" strokeWidth="3"/>
      <path d="M80 109v24l6-5 6 8v-22Z" fill="#f35555" strokeWidth="2.5"/>
      <g transform="rotate(32 148 65)">
        <path d="M140 27q8-7 16 0v59l-8 18-8-18Z" fill="#ffbf41"/>
        <path d="M141 86h14l-7 17Z" fill="#fff3cb" strokeWidth="2"/>
        <path d="M140 39h16m-16-6h16"/>
      </g>
    </>}
    {id === "din" && <>
      <path d="M88 20a18 18 0 1 0 25 24A20 20 0 0 1 88 20Z" fill="#fff0b5" strokeWidth="2"/>
      <path d="M117 17l3 7 8 1-6 5 1 7-6-4-7 4 2-7-6-5 8-1Z" fill="#ffce72" strokeWidth="2"/>
      {[57,153].map(x=><g key={x}>
        <path d={`M${x-6} 124V56l6-20 6 20v68Z`} fill="#ffe4bf"/>
        <path d={`M${x-6} 56h12l-6-21Z`} fill="#46b8b3"/>
        <rect x={x-10} y="67" width="20" height="7" rx="3" fill="#ffc667" strokeWidth="2.5"/>
      </g>)}
      <path d="M67 91q0-23 38-37 38 14 38 37Z" fill="#55c7bb"/>
      <path d="M85 90q1-17 20-35 19 18 20 35" strokeWidth="2.2"/>
      <path d="M65 89h80v36H65Z" fill={fill}/>
      <path d="M95 125v-16q0-8 10-11 10 3 10 11v16Z" fill="#305773"/>
      <path d="M78 102v8m54-8v8" strokeWidth="5"/>
      <rect x="43" y="122" width="124" height="8" rx="4" fill="#e6a150"/>
    </>}
  </svg>;
}
