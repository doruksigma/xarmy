import type { Kind } from './contract'

// Side profiles on the enlistment rolls. Keep the silhouettes legible at 32px.
const artwork = {
  infantry: (
    <g transform="rotate(-42 24 24)">
      <path d="M6 20h23v6H18l-9 4H5Z" fill="#bd8551" />
      <path d="M16 20h16v-3h3v3h10v4H32v3h-5v-3H16Z" fill="#b4b9bc" />
      <path d="M20 25v3h5v-3" fill="none" stroke="#ddd" />
    </g>
  ),
  motor: (
    <>
      <path d="M4 14h23v16H4zm24 4h8l6 9v4H28Z" fill="#899558" />
      <path d="M31 20h4l3 5h-7Z" fill="#ddecdf" />
      <path d="M4 30h39" stroke="#d7caab" strokeWidth="3" />
      {[11, 21, 35].map((x) => (
        <circle key={x} cx={x} cy="32" r="4" fill="#756652" />
      ))}
    </>
  ),
  tank: <Armor />,
  heavy: <Armor heavy />,
  artillery: (
    <>
      <path d="M5 35l15-13 21-11 2 5-20 12-16 9Z" fill="#b9b39a" />
      <path d="M30 16 16 23l8 10 7-6Z" fill="#899558" />
      <circle cx="20" cy="30" r="8" fill="#545b45" />
      <circle cx="20" cy="30" r="3" fill="#deb779" />
    </>
  ),
  fighter: (
    <path d="m7 36 3-6 5 1 6-8-12-9 4-3 15 4 8-8 5 1-1 5-9 9 4 15-3 3-9-12-7 6 1 6-5 2Z" fill="#c4ccc9" />
  ),
  bomber: <path d="M21 7h6l1 10 15 5v6l-16-2-1 9 6 3v3H16v-3l6-3-1-9-16 2v-6l15-5Z" fill="#b3b68c" />,
  destroyer: <Vessel />,
  battleship: <Vessel heavy />,
  submarine: (
    <>
      <path d="M4 29q4-8 15-7v-6h6v6q25 1 13 9H9Z" fill="#a5a9a8" />
      <path d="M22 16v-5h4M6 35h35" fill="none" stroke="#a3ccdb" strokeWidth="2" />
    </>
  ),
}
function Armor({ heavy = false }: { heavy?: boolean }) {
  return (
    <>
      <rect x="5" y="25" width="36" height="10" rx="5" fill="#d1b87a" />
      {[11, 19, 27, 35].map((x) => (
        <circle key={x} cx={x} cy="30" r="3" fill="#514f49" />
      ))}
      <path d="M4 26 9 19h25l7 7Z" fill="#8f9968" />
      <path d={heavy ? 'M9 19 12 9h17l4 10Z' : 'M12 19 15 12h12l3 7Z'} fill="#969d61" />
      <path d="M26 14h18" stroke="#ded1a0" strokeWidth={heavy ? 4 : 2.5} />
    </>
  )
}
function Vessel({ heavy = false }: { heavy?: boolean }) {
  return (
    <>
      <path d="M5 26h38l-6 8H10Z" fill="#c7c6b9" />
      <path d="M9 26v-6h7v-5h5V9h3v6h3v5h4v6Z" fill="#99a7aa" />
      {heavy && <path d="M27 20h12v6H27Zm8 0 9-4" stroke="#dbd8c9" strokeWidth="2" />}
      <path d="M8 36h32" stroke="#98c6d6" strokeWidth="2" />
    </>
  )
}

export default function RegimentSeal({ kind }: { kind: Kind }) {
  return (
    <svg
      aria-hidden="true"
      className="regimentSeal"
      viewBox="0 0 48 48"
      stroke="#1e201d"
      strokeWidth="1.3"
      strokeLinejoin="round"
    >
      {artwork[kind]}
    </svg>
  )
}
