import { mkdir } from 'node:fs/promises'
import type { Game } from '../src/contract'
type DB = { query: (sql: string, params?: unknown[]) => Promise<{ rows: any[] }>; close: () => Promise<void> }
async function connect(store?: string): Promise<DB> {
  if (!store && process.env.DATABASE_URL) {
    const { Pool } = await import('pg')
    const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 })
    return { query: (sql, params) => pool.query(sql, params), close: () => pool.end() }
  }
  const { PGlite } = await import('@electric-sql/pglite')
  await mkdir('.local', { recursive: true })
  return new PGlite(store || process.env.BF_DB || '.local/pg')
}
export async function repository(store?: string) {
  const db = await connect(store)
  await db.query(
    'CREATE TABLE IF NOT EXISTS bf_users (id text PRIMARY KEY, name text NOT NULL, games int DEFAULT 0, wins int DEFAULT 0, regions int DEFAULT 0)',
  )
  await db.query(
    'CREATE TABLE IF NOT EXISTS bf_reports (id bigserial PRIMARY KEY, reporter text, sender text, message text, room text, created timestamptz DEFAULT now())',
  )
  await db.query(
    'CREATE TABLE IF NOT EXISTS bf_results (room text, player text, won int, captured int, PRIMARY KEY(room,player))',
  )
  return {
    async user(id: string, name: string) {
      return (
        await db.query(
          'INSERT INTO bf_users(id,name) VALUES ($1,$2) ON CONFLICT(id) DO UPDATE SET name=excluded.name RETURNING name,games,wins,regions',
          [id, name],
        )
      ).rows[0]
    },
    async rank() {
      return (
        await db.query(
          'SELECT name,games,wins,regions FROM bf_users WHERE games>0 ORDER BY wins DESC,regions DESC,games ASC LIMIT 50',
        )
      ).rows
    },
    async report(user: string, sender: string, text: string, room: string) {
      await db.query('INSERT INTO bf_reports(reporter,sender,message,room) VALUES($1,$2,$3,$4)', [
        user,
        sender,
        text,
        room,
      ])
    },
    async finish(game: Game, room: string, seats: Map<string, { user: string; country: string }>) {
      // Leaving while a previous result is being written cannot skip a partner.
      for (const seat of [...seats.values()]) {
        const { country } = seat
        await db.query(
          `WITH score AS (INSERT INTO bf_results (room,player,won,captured) VALUES ($1,$2,$3,$4)
      ON CONFLICT DO NOTHING RETURNING *) UPDATE bf_users SET games=games+1,wins=wins+score.won,regions=regions+score.captured FROM score WHERE bf_users.id=score.player`,
          [room, seat.user, Number(game.winners?.includes(country)), game.countries[country].stats.captured],
        )
      }
    },
    close: () => db.close(),
  }
}
