import pg from 'pg'

// Return DATE columns as plain 'YYYY-MM-DD' strings instead of pg's default JS Date
// (which shifts by local timezone and stringifies to a locale-formatted sentence).
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value)

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

export function query(text, params) {
  return pool.query(text, params)
}

export async function one(text, params) {
  const { rows } = await pool.query(text, params)
  return rows[0] ?? null
}

export async function many(text, params) {
  const { rows } = await pool.query(text, params)
  return rows
}
