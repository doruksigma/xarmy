import { operations } from './operation-list'
import type { Difficulty } from './contract'

export const slots = ['SOLO', 'TRAIN', 'THRACE', 'EAST', ...operations.map((o) => o.code)] as const
export type Slot = (typeof slots)[number]
export type SaveCard = {
  code: Slot
  country: string
  elapsed: number
  difficulty: Difficulty
  updated: number
  recovered: boolean
}
type Copy = { raw: string; updated: number }
type Row = { code: Slot; revision: number; current: Copy; backup?: Copy }
type Head = { revision: number; copy?: Copy; draft?: Copy }
import { world } from './atlas'
const legacyKey = world ? 'ballfront:1936:world:local:3' : 'ballfront:1936:local:3'
const table = 'slots'

// Resolve on transaction completion, never on a successful put alone. The
// compare-and-swap and both copies are always part of one read/write lock.
function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore, result: (v: T) => void) => void) {
  return new Promise<T>((resolve, reject) => {
    const open = indexedDB.open(world ? 'ballfront:1936:world:campaigns' : 'ballfront:1936:campaigns', 1)
    let blocked = false
    open.onblocked = () => {
      blocked = true
      reject(new Error('IndexedDB blocked'))
    }
    open.onupgradeneeded = () => open.result.createObjectStore(table, { keyPath: 'code' })
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      try {
        if (blocked) return
        const tx = db.transaction(table, mode)
        let value: T
        tx.oncomplete = () => resolve(value)
        tx.onabort = () => reject(tx.error ?? new Error('Save conflict'))
        run(tx.objectStore(table), (v) => (value = v))
      } catch (error) {
        reject(error)
      } finally {
        db.close()
      }
    }
  })
}

function readAll() {
  return transact<Row[]>('readonly', (store, result) => {
    const request = store.getAll()
    request.onsuccess = () => result(request.result)
  })
}

function commit(record: Row) {
  return transact<void>('readwrite', (store) => {
    const request = store.get(record.code)
    request.onsuccess = () => {
      const previous = request.result as Row | undefined
      if ((previous?.revision ?? 0) !== record.revision - 1) {
        store.transaction.abort()
        return
      }
      store.put(record)
    }
  })
}

export class LocalSaves {
  private heads = new Map<Slot, Head>()
  temporary = false

  // Only refresh between matches. A different tab must not move an active
  // match's expected revision forward behind its back.
  async refresh(): Promise<SaveCard[]> {
    let rows: Row[] = []
    let legacy: string | null = null
    try {
      rows = await readAll()
      this.temporary = false
    } catch {
      this.temporary = true
    }
    try {
      legacy = sessionStorage.getItem(legacyKey)
    } catch {}
    if (!rows.length && !legacy && !this.heads.size) return []
    // The map upgrade and full validation code is unnecessary on first launch.
    const { finished, readSnapshot } = await import('./local-snapshot')
    const old = legacy && readSnapshot(legacy)
    const cards: SaveCard[] = []
    const offline = this.temporary
    for (const code of slots) {
      const row = rows.find((r) => r.code === code)
      const cached = this.heads.get(code)
      const head: Head = offline ? (cached ?? { revision: 0 }) : { revision: row?.revision ?? 0 }
      // Keep a failed write available for this tab only unless a different
      // tab has committed a newer version of the same slot.
      if (cached?.revision === head.revision) head.draft = cached.draft
      this.heads.set(code, head)
      const inspect = (v?: Copy) =>
        v && typeof v.raw === 'string' && Number.isFinite(v.updated) ? readSnapshot(v.raw, code) : undefined
      let s = inspect(head.copy ?? row?.current)
      let recovered = false
      if (!offline) {
        if (s) head.copy = row?.current
        else if ((s = inspect(row?.backup))) {
          head.copy = row?.backup
          recovered = true
        }
      }
      if (legacy && old && old.room.code === code) {
        // Legacy session records have no trustworthy wall-clock timestamp.
        // Any verified persistent copy (including a finished one) wins.
        if (!s && !head.draft) {
          try {
            await this.write(code, legacy)
            s = old
          } catch {}
        }
        if (head.copy)
          try {
            sessionStorage.removeItem(legacyKey)
          } catch {}
      }
      if (head.draft) s = inspect(head.draft)
      const copy = head.draft ?? head.copy
      if (copy && s && !finished(s))
        cards.push({
          code,
          country: s.country,
          elapsed: s.game.elapsed,
          difficulty: s.game.difficulty,
          updated: copy.updated,
          recovered: recovered && !head.draft,
        })
    }
    this.temporary ||= [...this.heads.values()].some((head) => head.draft)
    return cards
  }

  read(code: Slot) {
    const head = this.heads.get(code)
    return (head?.draft ?? head?.copy)?.raw
  }

  async write(code: Slot, raw: string) {
    const head = this.heads.get(code) ?? { revision: 0 }
    this.heads.set(code, head)
    const revision = head.revision + 1
    const current = { raw, updated: Date.now() }
    try {
      await commit({ code, revision, current, backup: head.copy })
    } catch (error) {
      head.draft = current
      this.temporary = true
      throw error
    }
    head.copy = current
    head.revision = revision
    delete head.draft
    this.temporary = [...this.heads.values()].some((head) => head.draft)
    return current.updated
  }
}
