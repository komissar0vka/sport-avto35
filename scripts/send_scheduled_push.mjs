// Fires weekly push campaigns (see server/src/push.js and the admin "конструктор" at
// /admin/push) whose scheduled weekday+time matches right now. Runs on cron every 15 min
// (matches the send_time granularity admins can pick — hour:minute).
//
// "Now" (one-off) campaigns are sent synchronously when created in admin.js, not by this script.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'
import pg from 'pg'
import { sendCampaign } from '../server/src/push.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })

const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })

// Within this many minutes of the scheduled time counts as "due now" — cron runs every 15 min,
// so a 20-minute window guarantees the run that's actually closest to send_time catches it even
// with a little clock/cron drift, without double-firing on the next run (guarded separately by
// last_sent_at below).
const DUE_WINDOW_MINUTES = 20

async function main() {
  const now = new Date()
  const weekday = now.getDay() // 0=Sunday..6=Saturday, matches push_campaigns.weekday
  const { rows: campaigns } = await pool.query(
    `SELECT * FROM push_campaigns WHERE active = true AND schedule_type = 'weekly' AND weekday = $1`,
    [weekday],
  )

  let fired = 0
  for (const c of campaigns) {
    if (!c.send_time) continue
    const [h, m] = c.send_time.split(':').map(Number)
    const scheduled = new Date(now)
    scheduled.setHours(h, m, 0, 0)
    const diffMinutes = Math.abs(now - scheduled) / 60000
    if (diffMinutes > DUE_WINDOW_MINUTES) continue

    // Already sent today? last_sent_at is a full timestamp — compare calendar dates so a
    // still-active weekly campaign only fires once per matching day.
    if (c.last_sent_at) {
      const last = new Date(c.last_sent_at)
      if (last.toDateString() === now.toDateString()) continue
    }

    const sent = await sendCampaign(c)
    await pool.query('UPDATE push_campaigns SET last_sent_at = now(), last_sent_count = $1 WHERE id = $2', [sent, c.id])
    console.log(`Sent campaign "${c.title}" to ${sent} subscribers`)
    fired++
  }

  console.log(`Checked ${campaigns.length} weekly campaigns for today, fired ${fired}.`)
  await pool.end()
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
