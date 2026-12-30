import { create } from 'zustand'
import { io } from 'socket.io-client'
import type { Campaign, Chat, Patch, Player, RoomInfo } from './protocol'
import { merge } from './protocol'
import type { Command, SceneProps } from './contract'
import type { Lang } from './panels'
import { canStartGraphics, whenGraphicsReady } from './graphics'
import { SiteClient, type Slot, type SaveCard } from './site-client'
import { world, regions } from './atlas'
import { readWorld, type WireCampaign } from './site-protocol'

const key = 'ballfront:1936:'
const read = (k: string) => {
  try {
    return localStorage.getItem(key + k)
  } catch {
    return null
  }
}
const save = (k: string, v: string) => {
  try {
    localStorage.setItem(key + k, v)
  } catch {
    /* session-only play */
  }
}
const token =
  read('token') ||
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) => n.toString(16).padStart(2, '0')).join('')
save('token', token)
const name =
  read('name') ||
  'Oyuncu ' + crypto.getRandomValues(new Uint16Array(1))[0].toString(16).toUpperCase().padStart(4, '0')
const quality = Number(
  read('quality') ?? (matchMedia('(pointer:coarse)').matches ? 1 : 2),
) as SceneProps['quality']
type Store = {
  slots?: SaveCard[]
  temporary: boolean
  saving: boolean
  saved?: number
  saveError: boolean
  connected: boolean
  session?: Campaign
  rooms: RoomInfo[]
  profile: Player
  rank: Player[]
  chat: Chat[]
  muted: string[]
  ping: number
  toast?: string
  lang: Lang
  quality: typeof quality
  volume: number
  paused: boolean
  speed: number
  joining: boolean
  ack?: { type: string; at: number }
}
export const useStore = create<Store>(() => ({
  temporary: false,
  saving: false,
  saveError: false,
  connected: false,
  rooms: [],
  profile: { name, games: 0, wins: 0, regions: 0 },
  rank: [],
  chat: [],
  muted: [],
  ping: 0,
  lang: read('lang') === 'en' ? 'en' : 'tr',
  quality,
  volume: Number(read('volume') ?? 0.32),
  paused: false,
  speed: 1,
  joining: false,
}))
export const set = useStore.setState,
  get = useStore.getState
const msg = (trText: string, enText: string) => (get().lang === 'en' ? enText : trText)
const integrated = import.meta.env.MODE === 'site'
const standard = integrated
  ? null
  : io({
      path: world ? '/world/socket.io' : '/socket.io',
      auth: { name, token, atlas: regions.length },
      autoConnect: false,
    })
export const site = integrated ? new SiteClient({ name, token }) : null
export const socket = site ?? standard!
site?.on('slots', (slots: SaveCard[]) => set({ slots }))
site?.on('temporary', (temporary: boolean) => set({ temporary }))
site?.on('saving', (saving: boolean) => set({ saving }))
site?.on('saved', (saved: number) => set({ saved, saveError: false }))
site?.on('saveError', (saveError: boolean) => set({ saveError }))
site?.on('speed', (speed: number) => set({ speed }))
export function setGameSpeed(speed: number) {
  if (!site) return
  const clamped = Math.max(1, Math.min(5, Math.round(speed)))
  set({ speed: clamped })
  site.emit('speed', clamped)
}
export function resumeLocal(code: Slot) {
  if (!site || get().joining || !canStartGraphics()) return
  set({ joining: true, saved: undefined, saveError: false })
  site.emit('resume', code)
}
site?.on('frame', (session: Campaign) => set({ session }))
site?.on('ping', (ping: number) => set({ ping }))
function listen<T>(event: string, fn: (data: T) => void) {
  if (site) site.on(event, fn)
  else standard!.on(event, fn)
}
let timer = 0
export function toast(text: string) {
  clearTimeout(timer)
  set({ toast: text })
  timer = window.setTimeout(() => set({ toast: undefined }), 3400)
}
export function prefs(value: Partial<Pick<Store, 'lang' | 'volume' | 'quality'>>) {
  for (const [k, v] of Object.entries(value)) save(k, String(v))
  set(value)
}
function mark(code: string) {
  try {
    sessionStorage.setItem(key + (world ? 'world:room' : 'room'), code)
  } catch {}
}
const leave = () => {
  mark('')
  set({
    session: undefined,
    paused: false,
    speed: 1,
    joining: false,
    chat: [],
    muted: [],
    ack: undefined,
    slots: undefined,
    saved: undefined,
    saving: false,
    saveError: false,
  })
  void site?.refreshSaves()
  socket.emit('rooms')
  socket.emit('profile', get().profile.name)
}
export function send(cmd: Command) {
  const { session: s, paused, connected } = get()
  if (!connected || !s) return toast(msg('Bağlantı bekleniyor', 'Waiting for connection'))
  if (paused) return toast(msg('Oyun duraklatıldı', 'Game is paused'))
  socket.emit('cmd', cmd)
}
export function switchCountry(id: string) {
  const { session, joining, connected } = get()
  if (!connected) return toast(msg('Bağlantı bekleniyor', 'Waiting for connection'))
  if (!session || joining || id === session.country) return
  set({ joining: true })
  socket.emit('switch', id)
}
export function join(input: unknown) {
  if (!canStartGraphics() || get().joining) return
  if (!get().connected) return toast(msg('Bağlantı bekleniyor', 'Waiting for connection'))
  set({ joining: true })
  socket.emit('join', input)
}
function lobby() {
  if (!socket.connected) return
  const t = performance.now()
  standard?.timeout(3000).emit('pingTime', (err: unknown) => {
    if (!err) set({ ping: Math.max(1, Math.round(performance.now() - t)) })
  })
  if (!get().session) socket.emit('rooms')
}
listen('connect', () => {
  set({ connected: true })
  let code = get().session?.room.code
  try {
    code = code || sessionStorage.getItem(key + (world ? 'world:room' : 'room')) || undefined
  } catch {}
  if (site && !get().session) void site.refreshSaves()
  if (code && (!site || /^[A-F0-9]{6}$/.test(code))) {
    set({ joining: true })
    whenGraphicsReady(() => {
      if (socket.connected) socket.emit('resume', code)
    })
  }
  lobby()
})
listen('disconnect', () => set({ connected: false, joining: false }))
listen('profile', (profile: Player) => {
  save('name', profile.name)
  socket.auth = { name: profile.name, token, atlas: regions.length }
  set({ profile })
})
listen('rooms', (rooms: RoomInfo[]) => set({ rooms }))
listen('rank', (rank: Player[]) => set({ rank }))
site?.on('world', begin)
standard?.on('world', (world: WireCampaign) => begin(readWorld(world)))
function begin(session: Campaign) {
  mark(site && session.room.training ? '' : session.room.code)
  const current = get().session
  const changed =
    !!current && (session.country !== current.country || session.room.code !== current.room.code)
  set({
    session,
    ...(current && current.localRound !== session.localRound ? { saved: undefined, saveError: false } : {}),
    joining: false,
    toast: undefined,
    ...(changed ? { chat: [], muted: [], ack: undefined } : {}),
  })
}
listen('delta', (p: Patch) => {
  const session = get().session
  if (!session || p.seq !== session.seq + 1) {
    socket.emit('resync')
    return
  }
  set({ session: { ...session, coop: p.coop ?? session.coop, game: merge(session.game, p), seq: p.seq } })
})
listen('chat', (m: Chat) => {
  if (!get().muted.includes(m.from)) set({ chat: [...get().chat.slice(-60), m] })
})
const noticeEn: Record<string, string> = {
  'Oda bağlantısı kurulamadı. Lütfen tekrar dene.': 'Could not connect to room. Please try again.',
  'Oda yeniden eşitlenmeli.': 'Room needs to resynchronize.',
  'Geçersiz istek': 'Invalid request',
  'Biraz bekle': 'Please wait a moment',
}
listen('notice', (v: string) => {
  set({ joining: false })
  toast(get().lang === 'en' ? (noticeEn[v] ?? v) : v)
})
listen('ok', (type: string) => set({ ack: { type, at: performance.now() } }))
listen('paused', (paused: boolean) => set({ paused }))
listen('left', leave)
listen('expired', () => {
  leave()
  toast(msg('Oda oturumu kapandı', 'Room session ended'))
})
socket.connect()
const check = setInterval(lobby, integrated ? 30000 : 5000)
if (import.meta.hot)
  import.meta.hot.dispose(() => {
    clearInterval(check)
    socket.disconnect()
  })
