// Test data for the СТО side (sto.komissarovka.ru, incl. /testnewdesign): invented masters across
// the 3 branches (two of them working in two branches), realistic 5/2 and 2/2 schedules with a
// vacation, a sick day, next-week drafts and a short-rest case, ~60 invented clients with cars,
// and bookings from 3 weeks back to 3 weeks ahead in every status, plus chats and staff notes.
//
//   node scripts/seed_sto_testdata.mjs --wipe   delete ALL masters + ALL bookings, then seed
//   node scripts/seed_sto_testdata.mjs --clean  delete only what this script created
//   node scripts/seed_sto_testdata.mjs --history  add only the sample «История» entries
//
// Everything created here is tagged so --clean can find it: masters' username starts with
// `demo_master_`, clients' email is `*@demo.sportavto35.local` (site account) or
// `guest.demo*@guest.sportavto35.local` (booked by phone via the front desk).
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID, randomBytes, scryptSync } from 'node:crypto'
import dotenv from 'dotenv'
import pg from 'pg'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.join(__dirname, '..', 'server', '.env'), quiet: true })
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v)
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL })
const q = (text, params) => pool.query(text, params)

// ---- deterministic randomness, so reruns give the same picture ----
let seed = 20260923
function rnd() {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}
const pick = (arr) => arr[Math.floor(rnd() * arr.length)]
const chance = (p) => rnd() < p

// ---- dates (Moscow local, same as the server) ----
const pad = (n) => String(n).padStart(2, '0')
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00`)
  d.setDate(d.getDate() + n)
  return iso(d)
}
const weekday = (s) => new Date(`${s}T00:00:00`).getDay()
const toMin = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))
const hhmm = (m) => `${pad(Math.floor(m / 60))}:${pad(m % 60)}`
const NOW = new Date()
const TODAY = iso(NOW)
const NOW_MIN = NOW.getHours() * 60 + NOW.getMinutes()
const FROM = addDays(TODAY, -21)
const TO = addDays(TODAY, 21)
const mondayOf = (s) => addDays(s, -((weekday(s) + 6) % 7))
const NEXT_MONDAY = addDays(mondayOf(TODAY), 7)

// ---- masters ----
// services: null = all services (no master_services rows).
const SVC = { TO: 's1', DIAG: 's2', REPAIR: 's3', TIRE: 's4', ALIGN: 's5', OIL: 's6', AC: 's7', BRAKE: 's8', SUSP: 's9', ELEC: 's10', OTHER: 's11' }
const MASTERS = [
  { key: 'smirnov', name: 'Смирнов Андрей', position: 'Автослесарь', shop: 'sh3', plan: '5/2', hours: ['09:00', '18:00'], norm: 168, services: null },
  { key: 'kuznetsov', name: 'Кузнецов Павел', position: 'Шиномонтажник', shop: 'sh3', plan: '2/2', offset: 0, hours: ['09:00', '21:00'], norm: 180, services: [SVC.TIRE, SVC.ALIGN, SVC.OTHER] },
  { key: 'volkov', name: 'Волков Игорь', position: 'Автоэлектрик', shop: 'sh3', plan: '5/2', hours: ['10:00', '19:00'], norm: 168, services: [SVC.ELEC, SVC.DIAG, SVC.AC] },
  { key: 'morozov', name: 'Морозов Денис', position: 'Моторист', shop: 'sh3', plan: '2/2', offset: 2, hours: ['09:00', '21:00'], norm: 160, services: [SVC.TO, SVC.OIL, SVC.REPAIR, SVC.DIAG] },
  { key: 'popov', name: 'Попов Артём', position: 'Автослесарь', shop: 'sh1', plan: '5/2', hours: ['09:00', '18:00'], norm: 168, services: null },
  { key: 'lebedev', name: 'Лебедев Роман', position: 'Шиномонтажник (стажёр)', shop: 'sh1', plan: '2/2', offset: 1, hours: ['09:00', '21:00'], norm: 180, services: [SVC.TIRE, SVC.ALIGN], online: false },
  // Home Ильюшина, Tue/Thu at Гончарная.
  { key: 'sokolov', name: 'Соколов Максим', position: 'Диагност', shop: 'sh1', extraShops: ['sh3'], plan: '5/2', hours: ['09:00', '18:00'], norm: 168, services: [SVC.DIAG, SVC.ELEC, SVC.AC, SVC.SUSP], weeklyShop: { 2: 'sh3', 4: 'sh3' } },
  { key: 'novikov', name: 'Новиков Евгений', position: 'Автослесарь', shop: 'sh2', plan: '5/2', hours: ['09:00', '18:00'], norm: 168, services: null },
  { key: 'fedorov', name: 'Фёдоров Олег', position: 'Мастер по подвеске', shop: 'sh2', plan: '2/2', offset: 0, hours: ['10:00', '21:00'], norm: 170, services: [SVC.SUSP, SVC.BRAKE, SVC.ALIGN, SVC.REPAIR] },
  // Home Можайского Mon/Wed/Fri, Saturdays at Гончарная.
  { key: 'kozlov', name: 'Козлов Алексей', position: 'Моторист', shop: 'sh2', extraShops: ['sh3'], plan: 'custom', hours: ['09:00', '18:00'], norm: 120, services: [SVC.TO, SVC.OIL, SVC.REPAIR] },
]

// ---- clients ----
const FIRST = ['Иван', 'Сергей', 'Алексей', 'Дмитрий', 'Николай', 'Михаил', 'Владимир', 'Александр', 'Евгений', 'Андрей', 'Ольга', 'Мария', 'Елена', 'Наталья', 'Анна', 'Татьяна', 'Юрий', 'Роман', 'Виктор', 'Константин']
const LAST_M = ['Петров', 'Иванов', 'Сидоров', 'Смирнов', 'Васильев', 'Павлов', 'Семёнов', 'Голубев', 'Виноградов', 'Богданов', 'Воробьёв', 'Фролов', 'Беляев', 'Тарасов', 'Белов', 'Комаров', 'Орлов', 'Киселёв', 'Макаров', 'Андреев']
const CARS = [
  ['Lada', 'Vesta'], ['Lada', 'Granta'], ['Lada', 'Largus'], ['Kia', 'Rio'], ['Kia', 'Sportage'], ['Hyundai', 'Solaris'], ['Hyundai', 'Creta'],
  ['Toyota', 'Camry'], ['Toyota', 'RAV4'], ['Volkswagen', 'Polo'], ['Volkswagen', 'Tiguan'], ['Skoda', 'Octavia'], ['Skoda', 'Rapid'], ['Renault', 'Logan'],
  ['Renault', 'Duster'], ['Nissan', 'Qashqai'], ['BMW', 'X5'], ['Mercedes-Benz', 'E-Class'], ['Haval', 'Jolion'], ['Chery', 'Tiggo 7 Pro'], ['Geely', 'Coolray'], ['Mazda', 'CX-5'],
]
const PLATE_L = 'АВЕКМНОРСТУХ'
const COMMENTS = [
  'Стук спереди справа на неровностях', 'Горит check engine', 'Плановое ТО по пробегу', 'Скрип тормозов', 'Не дует холодным кондиционер',
  'Сезонная смена шин, свои колёса', 'Тянет вправо', 'Не заводится с утра, подозреваю АКБ', 'Масло + фильтры, своё масло', 'Вибрация руля на 100 км/ч', '', '', '', '',
]
const CUSTOMER_MSGS = [
  'Здравствуйте! Можно приехать на 15 минут раньше?', 'Подскажите, сколько примерно по времени займёт?', 'Добрый день, нужно ли брать с собой масло?',
  'Я немного опаздываю, минут на 10', 'Можно заодно посмотреть подвеску?', 'Спасибо, всё отлично!', 'Можно перенести на вечер?', 'Сколько будет стоить с работой?',
]
const STAFF_MSGS = ['Здравствуйте! Да, конечно, ждём вас.', 'Примерно 1–1,5 часа, мастер позвонит, если найдёт что-то ещё.', 'Масло есть у нас, можно не брать.', 'Хорошо, предупредили мастера.']
const NOTES = ['Клиент постоянный, скидка 10% на работы', 'Просил позвонить перед началом работ', 'Машина на гарантии дилера — ничего не вскрывать без согласования', 'Привезёт свои запчасти']

function hashPassword(pw) {
  const salt = randomBytes(16).toString('hex')
  return `${salt}:${scryptSync(pw, salt, 64).toString('hex')}`
}

async function clean() {
  const demoUsers = `SELECT id FROM users WHERE email LIKE '%@demo.sportavto35.local' OR email LIKE 'guest.demo%@guest.sportavto35.local'`
  const b = await q(`DELETE FROM bookings WHERE user_id IN (${demoUsers})`)
  const u = await q(`DELETE FROM users WHERE id IN (${demoUsers})`)
  const m = await q(`DELETE FROM admin_users WHERE role = 'master' AND username LIKE 'demo_master_%'`)
  console.log(`clean: bookings ${b.rowCount}, clients ${u.rowCount}, masters ${m.rowCount}`)
}

async function wipe() {
  const b = await q('DELETE FROM bookings')
  const m = await q("DELETE FROM admin_users WHERE role = 'master'")
  console.log(`wipe: bookings ${b.rowCount}, masters ${m.rowCount}`)
}

async function seedMasters() {
  const services = (await q('SELECT id, duration_minutes FROM service_types WHERE is_active')).rows
  const created = []
  let order = 0
  for (const m of MASTERS) {
    const id = randomUUID()
    await q(
      `INSERT INTO admin_users (id, username, password_hash, full_name, role, shop_id, position, display_order, online_booking_enabled, norm_hours_month, phone)
       VALUES ($1,$2,$3,$4,'master',$5,$6,$7,$8,$9,$10)`,
      [id, `demo_master_${m.key}`, hashPassword(randomBytes(24).toString('hex')), m.name, m.shop, m.position, order++, m.online !== false, m.norm, `+7 921 ${pad(Math.floor(rnd() * 900) + 100)}-${pad(Math.floor(rnd() * 90) + 10)}-${pad(Math.floor(rnd() * 90) + 10)}`],
    )
    for (const s of m.extraShops ?? []) await q('INSERT INTO master_shops (master_id, shop_id) VALUES ($1,$2)', [id, s])
    for (const s of m.services ?? []) await q('INSERT INTO master_services (master_id, service_id) VALUES ($1,$2)', [id, s])
    created.push({ ...m, id, serviceIds: m.services ?? services.map((s) => s.id) })
  }
  return { masters: created, durations: new Map(services.map((s) => [s.id, s.duration_minutes])) }
}

async function insertShift(masterId, fields) {
  const f = { weekday: null, date: null, start: null, end: null, dayOff: false, type: 'work', breakMin: 0, status: 'published', shopId: null, comment: null, ...fields }
  await q(
    `INSERT INTO master_schedules (id, master_id, weekday, date, start_time, end_time, is_day_off, shift_type, break_minutes, status, shop_id, comment)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (master_id, date) WHERE date IS NOT NULL
     DO UPDATE SET start_time = $5, end_time = $6, is_day_off = $7, shift_type = $8, break_minutes = $9, status = $10, shop_id = $11, comment = $12`,
    [randomUUID(), masterId, f.weekday, f.date, f.start, f.end, f.dayOff, f.type, f.breakMin, f.status, f.shopId, f.comment],
  )
}

async function seedSchedules(masters) {
  const by = Object.fromEntries(masters.map((m) => [m.key, m]))
  for (const m of masters) {
    if (m.plan === '5/2') {
      for (let wd = 0; wd <= 6; wd++) {
        if (wd === 0 || wd === 6) await insertShift(m.id, { weekday: wd, dayOff: true, type: 'day_off' })
        else await insertShift(m.id, { weekday: wd, start: m.hours[0], end: m.hours[1], breakMin: 60, shopId: m.weeklyShop?.[wd] ?? null })
      }
    } else if (m.plan === '2/2') {
      // 2/2 can't be a weekly template — it's a run of dated shifts.
      let d = addDays(FROM, -7)
      let i = m.offset
      while (d <= addDays(TO, 7)) {
        const working = i % 4 < 2
        await insertShift(m.id, working ? { date: d, start: m.hours[0], end: m.hours[1], breakMin: 60 } : { date: d, dayOff: true, type: 'day_off' })
        d = addDays(d, 1)
        i++
      }
    } else if (m.key === 'kozlov') {
      for (let wd = 0; wd <= 6; wd++) {
        if ([1, 3, 5].includes(wd)) await insertShift(m.id, { weekday: wd, start: '09:00', end: '18:00', breakMin: 60 })
        else if (wd === 6) await insertShift(m.id, { weekday: wd, start: '10:00', end: '16:00', breakMin: 0, shopId: 'sh3' })
        else await insertShift(m.id, { weekday: wd, dayOff: true, type: 'day_off' })
      }
    }
  }
  // Story cases the new schedule page should surface.
  for (let i = 0; i < 5; i++) {
    await insertShift(by.volkov.id, { date: addDays(NEXT_MONDAY, i), dayOff: true, type: 'vacation', comment: 'Ежегодный отпуск' })
  }
  await insertShift(by.smirnov.id, { date: addDays(TODAY, 2), dayOff: true, type: 'sick', comment: 'Больничный, справка будет' })
  await insertShift(by.popov.id, { date: addDays(TODAY, 1), type: 'training', dayOff: true, comment: 'Обучение Bosch Car Service' })
  // Short rest: Морозов closes late, next day opens early — first pair of his 2/2 working days
  // from tomorrow on.
  for (let d = addDays(TODAY, 1); d <= addDays(TODAY, 10); d = addDays(d, 1)) {
    if ((await hoursOn(by.morozov, d)) && (await hoursOn(by.morozov, addDays(d, 1)))) {
      await insertShift(by.morozov.id, { date: d, start: '12:00', end: '22:00', breakMin: 30 })
      await insertShift(by.morozov.id, { date: addDays(d, 1), start: '07:00', end: '16:00', breakMin: 30 })
      break
    }
  }
  // Next week's shifts for Кузнецов are still a draft (not visible to customers yet).
  await q(
    "UPDATE master_schedules SET status = 'draft' WHERE master_id = $1 AND date BETWEEN $2 AND $3",
    [by.kuznetsov.id, NEXT_MONDAY, addDays(NEXT_MONDAY, 6)],
  )
}

// Resolve a master's hours on a date the same way the server does (published only).
async function hoursOn(master, date) {
  const r = (
    await q(
      `SELECT * FROM master_schedules WHERE master_id = $1 AND status = 'published' AND (date = $2 OR (date IS NULL AND weekday = $3))
       ORDER BY date NULLS LAST LIMIT 1`,
      [master.id, date, weekday(date)],
    )
  ).rows[0]
  if (!r || r.is_day_off) return null
  return { start: toMin(r.start_time.slice(0, 5)), end: toMin(r.end_time.slice(0, 5)), shopId: r.shop_id ?? master.shop }
}

async function seedClients() {
  const clients = []
  const usedPhones = new Set()
  for (let i = 0; i < 60; i++) {
    const female = chance(0.2)
    const first = female ? pick(['Ольга', 'Мария', 'Елена', 'Наталья', 'Анна', 'Татьяна']) : pick(FIRST.filter((n) => !['Ольга', 'Мария', 'Елена', 'Наталья', 'Анна', 'Татьяна'].includes(n)))
    const last = pick(LAST_M) + (female ? 'а' : '')
    let phone
    do phone = `+7 9${pad(Math.floor(rnd() * 90) + 10)} ${Math.floor(rnd() * 900) + 100}-${pad(Math.floor(rnd() * 100))}-${pad(Math.floor(rnd() * 100))}`
    while (usedPhones.has(phone))
    usedPhones.add(phone)
    const digits = phone.replace(/\D/g, '')
    // ~35% booked themselves on the site (have a chat), the rest came through the front desk.
    const registered = chance(0.35)
    const email = registered ? `client${i + 1}@demo.sportavto35.local` : `guest.demo${digits}@guest.sportavto35.local`
    const id = randomUUID()
    await q('INSERT INTO users (id, email, name, phone, bonus_balance) VALUES ($1,$2,$3,$4,$5)', [id, email, `${first} ${last}`, phone, registered ? Math.floor(rnd() * 12) * 50 : 0])
    const [make, model] = pick(CARS)
    const vehicleId = randomUUID()
    const plate = `${pick(PLATE_L)}${Math.floor(rnd() * 900) + 100}${pick(PLATE_L)}${pick(PLATE_L)}35`
    await q(
      'INSERT INTO vehicles (id, user_id, make, model, year, plate, mileage, engine, transmission) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
      [vehicleId, id, make, model, 2010 + Math.floor(rnd() * 15), plate, (Math.floor(rnd() * 25) + 1) * 10000, pick(['1.6', '2.0', '1.4 TSI', '2.5', '1.6 MPI']), pick(['МКПП', 'АКПП', 'Вариатор', 'Робот'])],
    )
    clients.push({ id, name: `${first} ${last}`, phone, registered, vehicleId })
  }
  return clients
}

async function seedBookings(masters, durations, clients) {
  const staff = (await q("SELECT id, role, shop_id FROM admin_users WHERE role IN ('call_center', 'sto_admin')")).rows
  const busy = new Map() // masterId|date -> [[start,end]]
  const stats = {}
  const bookingsOut = []
  const bump = (s) => (stats[s] = (stats[s] ?? 0) + 1)

  function place(master, date, hours, dur) {
    const key = `${master.id}|${date}`
    const taken = busy.get(key) ?? []
    for (let tries = 0; tries < 12; tries++) {
      const slots = Math.floor((hours.end - hours.start - dur) / 30)
      if (slots < 0) return null
      const start = hours.start + Math.floor(rnd() * (slots + 1)) * 30
      if (taken.every(([s, e]) => start >= e || start + dur <= s)) {
        taken.push([start, start + dur])
        busy.set(key, taken)
        return start
      }
    }
    return null
  }

  function statusFor(date, start, dur) {
    if (date < TODAY) {
      const r = rnd()
      return r < 0.84 ? 'completed' : r < 0.92 ? 'no_show' : 'cancelled'
    }
    if (date === TODAY) {
      if (start + dur <= NOW_MIN - 5) return chance(0.9) ? 'completed' : 'no_show'
      if (start <= NOW_MIN) return start >= NOW_MIN - 25 && chance(0.5) ? 'arrived' : 'in_progress'
      return chance(0.75) ? 'confirmed' : 'pending'
    }
    const days = (new Date(`${date}T00:00:00`) - new Date(`${TODAY}T00:00:00`)) / 86400000
    if (chance(0.04)) return 'cancelled'
    return chance(days <= 3 ? 0.7 : 0.45) ? 'confirmed' : 'pending'
  }

  async function insert({ master, shopId, date, start, serviceId, client, status, comment, createdBy }) {
    const id = randomUUID()
    const createdAt = new Date(`${addDays(date, -(1 + Math.floor(rnd() * 6)))}T${hhmm(9 * 60 + Math.floor(rnd() * 600))}:00`)
    await q(
      `INSERT INTO bookings (id, user_id, vehicle_id, service_id, shop_id, master_id, date, time, status, contact_name, contact_phone, comment, created_by_admin_id, created_at, staff_read_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, now())`,
      [id, client.id, client.vehicleId, serviceId, shopId, master?.id ?? null, date, hhmm(start), status, client.name, client.phone, comment || null, createdBy, createdAt],
    )
    bump(status)
    const b = { id, date, time: hhmm(start), status, client, master }
    bookingsOut.push(b)
    return b
  }

  function reserve(master, date, start, dur) {
    const key = `${master.id}|${date}`
    const taken = busy.get(key) ?? []
    if (!taken.every(([s, e]) => start >= e || start + dur <= s)) return false
    taken.push([start, start + dur])
    busy.set(key, taken)
    return true
  }

  // Front-desk stories for today at Гончарная (the branch the sto_admins work in).
  const sh3 = masters.filter((m) => m.shop === 'sh3')
  const slotSoon = Math.min(Math.max(Math.ceil((NOW_MIN + 30) / 30) * 30, 9 * 60), 20 * 60)
  // Late client: confirmed ~20 min ago, not marked arrived.
  const lateMaster = sh3.find((m) => m.key === 'smirnov')
  const lateStart = Math.max(9 * 60, Math.floor((NOW_MIN - 20) / 30) * 30)
  if (NOW_MIN > 9 * 60 + 15 && NOW_MIN < 21 * 60) {
    if (reserve(lateMaster, TODAY, lateStart, 30)) await insert({ master: lateMaster, shopId: 'sh3', date: TODAY, start: lateStart, serviceId: SVC.OIL, client: pick(clients), status: 'confirmed', comment: 'Замена масла, своё масло', createdBy: null })
  }
  // New bookings without a master (need assignment + confirmation).
  for (const [date, start, svc] of [[TODAY, slotSoon, SVC.DIAG], [addDays(TODAY, 1), 11 * 60, SVC.TIRE], [addDays(TODAY, 1), 15 * 60 + 30, SVC.BRAKE]]) {
    await insert({ master: null, shopId: 'sh3', date, start, serviceId: svc, client: pick(clients.filter((c) => c.registered)), status: 'pending', comment: 'Записался на сайте, мастера не выбрал', createdBy: null })
  }
  // Bookings stranded by Смирнов's sick day (created before he fell ill).
  for (const start of [10 * 60, 14 * 60]) {
    if (reserve(lateMaster, addDays(TODAY, 2), start, 90)) await insert({ master: lateMaster, shopId: 'sh3', date: addDays(TODAY, 2), start, serviceId: SVC.TO, client: pick(clients), status: 'confirmed', comment: 'Плановое ТО', createdBy: null })
  }

  for (let date = FROM; date <= TO; date = addDays(date, 1)) {
    for (const m of masters) {
      const hours = await hoursOn(m, date)
      if (!hours) continue
      const near = Math.abs((new Date(`${date}T00:00:00`) - new Date(`${TODAY}T00:00:00`)) / 86400000)
      const count = date === TODAY ? 3 + Math.floor(rnd() * 2) : near <= 7 ? 1 + Math.floor(rnd() * 3) : Math.floor(rnd() * 2.4)
      for (let i = 0; i < count; i++) {
        const serviceId = pick(m.serviceIds)
        const dur = durations.get(serviceId) || 60
        const start = place(m, date, hours, dur)
        if (start === null) continue
        const client = pick(clients)
        const status = statusFor(date, start, dur)
        const createdBy = client.registered ? null : pick(staff.filter((s) => s.role === 'call_center' || s.shop_id === hours.shopId))?.id ?? null
        await insert({ master: m, shopId: hours.shopId, date, start, serviceId, client, status, comment: pick(COMMENTS), createdBy })
      }
    }
  }

  return { stats, bookings: bookingsOut }
}

async function seedChats(bookings) {
  const upcoming = bookings.filter((b) => b.client.registered && b.date >= TODAY && ['pending', 'confirmed', 'arrived'].includes(b.status))
  const staffId = (await q("SELECT id FROM admin_users WHERE role = 'sto_admin' LIMIT 1")).rows[0]?.id ?? null
  let threads = 0
  let unread = 0
  for (const b of upcoming.slice(0, 14)) {
    const t0 = new Date(Date.now() - (2 + Math.floor(rnd() * 40)) * 3600000)
    await q("INSERT INTO booking_messages (id, booking_id, sender_type, sender_user_id, body, created_at) VALUES ($1,$2,'customer',$3,$4,$5)", [randomUUID(), b.id, b.client.id, pick(CUSTOMER_MSGS), t0])
    const answered = chance(0.55)
    if (answered) {
      await q("INSERT INTO booking_messages (id, booking_id, sender_type, sender_admin_id, body, created_at) VALUES ($1,$2,'staff',$3,$4,$5)", [randomUUID(), b.id, staffId, pick(STAFF_MSGS), new Date(t0.getTime() + 20 * 60000)])
      await q('UPDATE bookings SET staff_read_at = $2, customer_read_at = $2 WHERE id = $1', [b.id, new Date(t0.getTime() + 20 * 60000)])
    } else {
      // Unread by staff: shows up in «Чаты» and on the desk.
      await q('UPDATE bookings SET staff_read_at = NULL WHERE id = $1', [b.id])
      unread++
    }
    threads++
  }
  const withNotes = bookings.filter((b) => b.date >= addDays(TODAY, -3)).slice(0, 60)
  for (let i = 0; i < 10 && withNotes.length; i++) {
    const b = pick(withNotes)
    await q('INSERT INTO booking_notes (id, booking_id, admin_id, body) VALUES ($1,$2,$3,$4)', [randomUUID(), b.id, staffId, pick(NOTES)])
  }
  return { threads, unread }
}

// A few days of plausible admin actions so «История» isn't empty on a fresh seed.
async function seedHistory() {
  const staff = (await q("SELECT id, full_name, username, shop_id, role FROM admin_users WHERE role IN ('sto_admin', 'call_center')")).rows
  const who = (shopId) => staff.find((s) => s.shop_id === shopId) ?? staff.find((s) => s.role === 'call_center') ?? staff[0]
  const LABEL = { confirmed: 'Подтвердил', arrived: 'Пришёл', in_progress: 'В работе', completed: 'Завершена', no_show: 'Не пришёл', cancelled: 'Отменена' }
  const rows = (
    await q(
      `SELECT id, shop_id, status, date, time, created_at FROM bookings
       WHERE date BETWEEN $1 AND $2 AND status <> 'pending' ORDER BY date, time`,
      [addDays(TODAY, -3), TODAY],
    )
  ).rows
  let n = 0
  for (const b of rows) {
    const actor = who(b.shop_id)
    if (!actor) break
    const name = actor.full_name || actor.username
    const at = (min) => new Date(`${b.date}T${b.time}:00`).getTime() + min * 60000
    const steps = [['pending', 'confirmed', -24 * 60]]
    if (['arrived', 'in_progress', 'completed'].includes(b.status)) steps.push(['confirmed', 'arrived', -3])
    if (['in_progress', 'completed'].includes(b.status)) steps.push(['arrived', 'in_progress', 5])
    if (b.status === 'completed') steps.push(['in_progress', 'completed', 60])
    if (b.status === 'no_show') steps.push(['confirmed', 'no_show', 25])
    if (b.status === 'cancelled') steps.push(['confirmed', 'cancelled', -120])
    for (const [from, to, min] of steps) {
      const when = at(min)
      if (when > Date.now()) continue
      await q('INSERT INTO booking_events (id, booking_id, type, message, actor_name, actor_id, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [
        randomUUID(),
        b.id,
        'status',
        `Статус записи изменён: ${from === 'pending' ? 'Ожидание' : LABEL[from]} → ${LABEL[to]}`,
        name,
        actor.id,
        new Date(when),
      ])
      n++
    }
  }
  const smirnov = (await q("SELECT id FROM admin_users WHERE username = 'demo_master_smirnov'")).rows[0]
  const sto = staff.find((s) => s.shop_id === 'sh3')
  if (smirnov && sto) {
    await q(
      `INSERT INTO schedule_history (id, master_id, date, action, before_json, after_json, actor_id, actor_name, created_at)
       VALUES ($1,$2,$3,'shift_updated',$4,$5,$6,$7, now() - interval '3 hours')`,
      [randomUUID(), smirnov.id, addDays(TODAY, 2), JSON.stringify({ startTime: '09:00', endTime: '18:00', isDayOff: false }), JSON.stringify({ isDayOff: true, shiftType: 'sick' }), sto.id, sto.full_name || sto.username],
    )
  }
  return n
}

async function main() {
  const mode = process.argv[2]
  if (mode === '--clean') {
    await clean()
  } else if (mode === '--history') {
    console.log(`history events ${await seedHistory()}`)
  } else if (mode === '--wipe') {
    await clean()
    await wipe()
    const { masters, durations } = await seedMasters()
    await seedSchedules(masters)
    const clients = await seedClients()
    const { stats, bookings } = await seedBookings(masters, durations, clients)
    const chats = await seedChats(bookings)
    const events = await seedHistory()
    console.log(`history events ${events}`)
    console.log(`masters ${masters.length}, clients ${clients.length}, bookings ${bookings.length}`, stats, `chats ${chats.threads} (unread ${chats.unread})`)
  } else {
    console.log('usage: node scripts/seed_sto_testdata.mjs --wipe | --clean')
  }
  await pool.end()
}

main().catch(async (err) => {
  console.error(err)
  await pool.end()
  process.exit(1)
})
