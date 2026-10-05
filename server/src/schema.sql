-- SPORT-AVTO35 schema (PostgreSQL)

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  name TEXT,
  phone TEXT,
  bonus_balance INTEGER NOT NULL DEFAULT 0,
  referral_source TEXT,
  onboarded_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  consent_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- 1C Catalog_Контрагенты Ref_Key (trade_cop base), resolved lazily by phone.
  -- Same GUID space as the "cr" base's loyalty ledger "Владелец" column — see loyalty_cards.
  onec_contragent_key TEXT,
  marketing_consent BOOLEAN NOT NULL DEFAULT false,
  -- Fallback when phone-based resolution fails (e.g. a different phone was given at the
  -- register) — customer can type their card number directly in account settings.
  manual_card_number TEXT
);

CREATE TABLE IF NOT EXISTS otp_codes (
  email TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_sent_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  image TEXT,
  icon TEXT,
  product_count INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'manual'
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  sku TEXT,
  title TEXT NOT NULL,
  brand TEXT,
  category_slug TEXT REFERENCES categories(slug) ON DELETE SET NULL,
  images JSONB NOT NULL DEFAULT '[]',
  price INTEGER NOT NULL DEFAULT 0,
  old_price INTEGER,
  currency TEXT NOT NULL DEFAULT 'RUB',
  stock TEXT NOT NULL DEFAULT 'in_stock',
  delivery_days INTEGER NOT NULL DEFAULT 0,
  rating NUMERIC NOT NULL DEFAULT 0,
  reviews_count INTEGER NOT NULL DEFAULT 0,
  is_original BOOLEAN NOT NULL DEFAULT false,
  compatible_vehicle_ids JSONB NOT NULL DEFAULT '[]',
  description TEXT,
  specs JSONB NOT NULL DEFAULT '{}',
  analog_skus JSONB NOT NULL DEFAULT '[]',
  original_sku TEXT,
  source TEXT NOT NULL DEFAULT 'manual',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_slug);

CREATE TABLE IF NOT EXISTS shops (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  address TEXT,
  city TEXT,
  phone TEXT,
  hours TEXT,
  services JSONB NOT NULL DEFAULT '[]',
  lat DOUBLE PRECISION,
  lng DOUBLE PRECISION,
  image TEXT,
  open_time TIME NOT NULL DEFAULT '09:00',
  close_time TIME NOT NULL DEFAULT '19:00',
  slot_step_minutes INTEGER NOT NULL DEFAULT 90
);

CREATE TABLE IF NOT EXISTS admin_users (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  full_name TEXT,
  email TEXT,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'call_center', 'sto_admin', 'master')),
  shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL,
  -- Job title shown under a master's name on the booking calendar (e.g. "Автослесарь") —
  -- distinct from `role`, which is the system permission level, not a real-world position.
  position TEXT,
  -- Manual drag-and-drop order on the Employees page; not tied to created_at.
  display_order INTEGER NOT NULL DEFAULT 0,
  -- Whether this master is offered by the availability engine (public booking widget +
  -- admin/staff booking creation both go through computeAvailability) — off = still a real
  -- account, just not auto-suggested for new bookings; admin can still assign them manually.
  online_booking_enabled BOOLEAN NOT NULL DEFAULT true,
  invite_token TEXT,
  invite_expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_invite_token ON admin_users(invite_token) WHERE invite_token IS NOT NULL;

-- Which services a master can perform. No rows for a given master = capable of every service
-- (backward-compatible default for masters onboarded before this table existed); once an admin
-- assigns specific services, availability narrows to just those.
CREATE TABLE IF NOT EXISTS master_services (
  master_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  service_id TEXT NOT NULL REFERENCES service_types(id) ON DELETE CASCADE,
  PRIMARY KEY (master_id, service_id)
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS service_types (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  short_description TEXT,
  description TEXT,
  price_from INTEGER NOT NULL DEFAULT 0,
  duration_minutes INTEGER NOT NULL DEFAULT 0,
  includes JSONB NOT NULL DEFAULT '[]',
  benefits JSONB NOT NULL DEFAULT '[]',
  image TEXT
);

CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  make TEXT,
  model TEXT,
  generation TEXT,
  year INTEGER,
  engine TEXT,
  transmission TEXT,
  vin TEXT,
  plate TEXT,
  mileage INTEGER,
  image TEXT,
  next_service_km INTEGER,
  next_service_date TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_vehicles_user ON vehicles(user_id);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  number TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  status TEXT NOT NULL DEFAULT 'new',
  total INTEGER NOT NULL DEFAULT 0,
  delivery_method TEXT NOT NULL,
  shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL,
  address TEXT,
  bonuses_used INTEGER NOT NULL DEFAULT 0,
  promo_code TEXT,
  -- payment_method/payment_id are null until a real gateway is wired up (see site_settings.yookassa_*);
  -- until then payment happens offline (cash on pickup/courier) and payment_status stays 'unpaid'.
  payment_method TEXT,
  payment_status TEXT NOT NULL DEFAULT 'unpaid',
  payment_id TEXT,
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

-- Set once 1C acknowledges it has pulled+imported this order (POST /api/1c/orders/:id/ack),
-- so 1C's own polling loop can filter ?unsynced=true instead of tracking a `since` cursor itself.
ALTER TABLE orders ADD COLUMN IF NOT EXISTS onec_synced_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  sku TEXT,
  image TEXT,
  quantity INTEGER NOT NULL,
  price INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  vehicle_id TEXT REFERENCES vehicles(id) ON DELETE SET NULL,
  service_id TEXT REFERENCES service_types(id) ON DELETE SET NULL,
  shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL,
  master_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  date DATE NOT NULL,
  time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  contact_name TEXT,
  contact_phone TEXT,
  comment TEXT,
  created_by_admin_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_bookings_user ON bookings(user_id);
CREATE INDEX IF NOT EXISTS idx_bookings_shop_date ON bookings(shop_id, date);
CREATE INDEX IF NOT EXISTS idx_bookings_master_date ON bookings(master_id, date);

-- Internal staff-only notes thread on a booking (not visible to the client — there is no
-- client-facing messaging channel yet, see project memory on the sto.komissarovka.ru booking UI).
CREATE TABLE IF NOT EXISTS booking_notes (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  admin_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_notes_booking_id_idx ON booking_notes(booking_id);

-- Client-visible chat thread on a booking (unlike booking_notes, which is staff-only).
CREATE TABLE IF NOT EXISTS booking_messages (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  sender_type TEXT NOT NULL CHECK (sender_type IN ('customer', 'staff')),
  sender_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  sender_admin_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_messages_booking ON booking_messages(booking_id);
-- Optional single attachment per message (image/video/pdf — see uploads.js's allowlist).
ALTER TABLE booking_messages ADD COLUMN IF NOT EXISTS attachment_url TEXT;
ALTER TABLE booking_messages ADD COLUMN IF NOT EXISTS attachment_type TEXT;
ALTER TABLE booking_messages ADD COLUMN IF NOT EXISTS attachment_name TEXT;

-- Audit trail of what happened to a booking (status change, master reassignment, reschedule) —
-- kept separate from booking_messages (the human chat) but merged with it chronologically when
-- rendering a booking's timeline, so staff/customer see "Мастер изменён" inline with the chat
-- without conflating system events with things a person actually typed.
CREATE TABLE IF NOT EXISTS booking_events (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  message TEXT NOT NULL,
  actor_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_booking_events_booking ON booking_events(booking_id);

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS customer_read_at TIMESTAMPTZ;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS staff_read_at TIMESTAMPTZ;
-- NULL = use the linked service's duration (the default, unchanged case); set when staff drags a
-- booking block's edge to lengthen/shorten it on the calendar for that one booking specifically.
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS duration_override_minutes INTEGER;

-- Recurring weekly hours (weekday set, date NULL) or one-off overrides (date set, weekday NULL)
-- for a specific master, e.g. day off or shortened shift on a holiday.
CREATE TABLE IF NOT EXISTS master_schedules (
  id TEXT PRIMARY KEY,
  master_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  weekday INTEGER CHECK (weekday BETWEEN 0 AND 6),
  date DATE,
  start_time TIME,
  end_time TIME,
  is_day_off BOOLEAN NOT NULL DEFAULT false,
  CHECK ((weekday IS NULL) <> (date IS NULL))
);
CREATE INDEX IF NOT EXISTS idx_master_schedules_master ON master_schedules(master_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_master_schedules_weekday ON master_schedules(master_id, weekday) WHERE weekday IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_master_schedules_date ON master_schedules(master_id, date) WHERE date IS NOT NULL;

-- Shift planner extensions (Aug 2026 rework of the schedule screen — see AdminScheduleOverviewPage).
-- shift_type labels *why* a day is or isn't worked; is_day_off stays the single source of truth
-- that masterHoursForDate/booking-availability already reads, so it must stay in lockstep with
-- shift_type via the CHECK below (never trust shift_type alone for availability).
ALTER TABLE master_schedules ADD COLUMN IF NOT EXISTS shift_type TEXT NOT NULL DEFAULT 'work';
ALTER TABLE master_schedules ADD COLUMN IF NOT EXISTS break_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE master_schedules ADD COLUMN IF NOT EXISTS comment TEXT;
-- 'draft' rows are invisible to booking-availability and to everyone except the editing admin's
-- own draft view — only 'published' rows are live. Quick single-day edits from the old per-cell
-- flow keep saving as 'published' immediately (unchanged behavior); bulk/template/copy actions
-- from the new planner default to 'draft' until explicitly published.
ALTER TABLE master_schedules ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published';
ALTER TABLE master_schedules ADD COLUMN IF NOT EXISTS updated_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL;
ALTER TABLE master_schedules ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE master_schedules DROP CONSTRAINT IF EXISTS master_schedules_shift_type_check;
ALTER TABLE master_schedules ADD CONSTRAINT master_schedules_shift_type_check
  CHECK (shift_type IN ('work','remote','day_off','vacation','sick','business_trip','training','absence'));
ALTER TABLE master_schedules DROP CONSTRAINT IF EXISTS master_schedules_status_check;
ALTER TABLE master_schedules ADD CONSTRAINT master_schedules_status_check CHECK (status IN ('draft','published'));
ALTER TABLE master_schedules DROP CONSTRAINT IF EXISTS master_schedules_type_matches_dayoff;
ALTER TABLE master_schedules ADD CONSTRAINT master_schedules_type_matches_dayoff
  CHECK ((is_day_off AND shift_type NOT IN ('work','remote')) OR (NOT is_day_off AND shift_type IN ('work','remote')));

-- Audit trail for schedule changes — every create/update/move/copy/delete/publish writes one row
-- here, surfaced as "История изменений" on the master card and the overview page.
CREATE TABLE IF NOT EXISTS schedule_history (
  id TEXT PRIMARY KEY,
  master_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  date DATE,
  action TEXT NOT NULL,
  before_json JSONB,
  after_json JSONB,
  actor_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  actor_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_schedule_history_master ON schedule_history(master_id, created_at DESC);

-- Named shift presets ("5/2", "2 через 2", "09:00-21:00"...) an admin builds once and re-applies
-- via bulk-assign. shop_id NULL = available to every branch.
CREATE TABLE IF NOT EXISTS schedule_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  shop_id TEXT REFERENCES shops(id) ON DELETE CASCADE,
  work_days INTEGER NOT NULL DEFAULT 1,
  off_days INTEGER NOT NULL DEFAULT 1,
  start_time TIME NOT NULL DEFAULT '09:00',
  end_time TIME NOT NULL DEFAULT '21:00',
  break_minutes INTEGER NOT NULL DEFAULT 60,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Employee-initiated day-off requests; approving one writes a 'day_off' override into
-- master_schedules and a schedule_history row.
CREATE TABLE IF NOT EXISTS day_off_requests (
  id TEXT PRIMARY KEY,
  master_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  reason TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  resolved_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_day_off_requests_master ON day_off_requests(master_id);

-- Employee-to-employee shift swap proposals for a single date; requires both the target
-- employee's acceptance and an admin's final approval before the shifts actually swap.
CREATE TABLE IF NOT EXISTS shift_swap_requests (
  id TEXT PRIMARY KEY,
  from_master_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  to_master_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined','approved','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_shift_swap_requests_masters ON shift_swap_requests(from_master_id, to_master_id);

-- Org-wide (shop_id NULL) or branch-specific non-working days. Purely informational — shown as a
-- marker on the schedule grid and flagged when a shift is created on one; never blocks a save.
CREATE TABLE IF NOT EXISTS schedule_holidays (
  id TEXT PRIMARY KEY,
  date DATE NOT NULL,
  name TEXT NOT NULL,
  shop_id TEXT REFERENCES shops(id) ON DELETE CASCADE,
  UNIQUE (date, shop_id)
);

ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS norm_hours_month INTEGER NOT NULL DEFAULT 0;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS phone TEXT;

-- Global scheduling defaults, edited from the planner's ⚙ Настройки. min_rest_hours drives the
-- "insufficient rest between shifts" warning; the rest are seed values for new shift modals.
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS schedule_default_start TIME NOT NULL DEFAULT '09:00';
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS schedule_default_end TIME NOT NULL DEFAULT '21:00';
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS schedule_min_rest_hours INTEGER NOT NULL DEFAULT 11;
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS schedule_work_days INTEGER[] NOT NULL DEFAULT '{1,2,3,4,5}';

-- MAX (VK's messenger) contact link, alongside vk_url/telegram_url/whatsapp_url.
ALTER TABLE site_settings ADD COLUMN IF NOT EXISTS max_url TEXT;

CREATE TABLE IF NOT EXISTS service_history (
  id TEXT PRIMARY KEY,
  vehicle_id TEXT NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  shop_name TEXT,
  works JSONB NOT NULL DEFAULT '[]',
  parts JSONB NOT NULL DEFAULT '[]',
  total INTEGER NOT NULL DEFAULT 0,
  document_url TEXT
);
CREATE INDEX IF NOT EXISTS idx_service_history_vehicle ON service_history(vehicle_id);

CREATE TABLE IF NOT EXISTS articles (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT,
  category TEXT,
  image TEXT,
  date DATE NOT NULL DEFAULT CURRENT_DATE,
  content TEXT,
  related_product_skus JSONB NOT NULL DEFAULT '[]',
  related_service_slug TEXT REFERENCES service_types(slug) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  type TEXT NOT NULL DEFAULT 'seasonal' CHECK (type IN ('product', 'service', 'seasonal', 'personal')),
  discount TEXT,
  image TEXT,
  valid_until DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_offers_valid_until ON offers(valid_until);

-- Placeholder for the outbound 1C stock-sync integration (see server/src/oneCSync.js) — there is
-- currently no live connection to 1C, only a one-way CommerceML XML import that reads *from* an
-- export dropped on disk. When an order is accepted, intended stock deltas are queued here so a
-- future worker can drain this table and push them to 1C once a real exchange endpoint exists,
-- instead of the order-acceptance hook having to know anything about that integration itself.
CREATE TABLE IF NOT EXISTS onec_export_queue (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  product_id TEXT REFERENCES products(id) ON DELETE SET NULL,
  delta INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'sent', 'failed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_onec_export_queue_status ON onec_export_queue(status);

CREATE TABLE IF NOT EXISTS favorites (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id)
);

CREATE TABLE IF NOT EXISTS reviews (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  author TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reviews_product ON reviews(product_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_reviews_product_user ON reviews(product_id, user_id);

CREATE TABLE IF NOT EXISTS bonus_transactions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date TIMESTAMPTZ NOT NULL DEFAULT now(),
  type TEXT NOT NULL,
  amount INTEGER NOT NULL,
  description TEXT
);
CREATE INDEX IF NOT EXISTS idx_bonus_tx_user ON bonus_transactions(user_id);

CREATE TABLE IF NOT EXISTS site_settings (
  id INTEGER PRIMARY KEY DEFAULT 1,
  company_name TEXT NOT NULL DEFAULT 'Спорт-авто',
  phone TEXT NOT NULL DEFAULT '+7 (8172) 54-00-44',
  email TEXT,
  vk_url TEXT,
  telegram_url TEXT,
  whatsapp_url TEXT,
  notify_order_email BOOLEAN NOT NULL DEFAULT true,
  notify_booking_email BOOLEAN NOT NULL DEFAULT true,
  -- Placeholder for the planned ЮKassa integration — fields exist so the admin UI has somewhere
  -- to store credentials, but no code reads these yet (checkout is still offline-payment-only).
  yookassa_enabled BOOLEAN NOT NULL DEFAULT false,
  yookassa_shop_id TEXT,
  yookassa_secret_key TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (id = 1)
);
INSERT INTO site_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- Physical in-store loyalty card + points, synced from the "cr" 1C base's БонусПокупателя
-- ledger (no clean OData there — scripts/sync_loyalty_cr.mjs scrapes the web client and
-- aggregates it). Keyed by the 1C contragent GUID, which is shared with trade_cop's
-- Catalog_Контрагенты (users.onec_contragent_key resolves a site user into this key).
-- Separate from bonus_transactions/users.bonus_balance above, which is the site's own
-- web-order bonus program, not the physical store card.
CREATE TABLE IF NOT EXISTS loyalty_cards (
  contragent_key TEXT PRIMARY KEY,
  card_number TEXT NOT NULL,
  balance NUMERIC NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Manual product-to-vehicle fitment marking. No free or paid cross-reference database was found
-- that covers this business's real catalog (checked NHTSA, all 6+ connected supplier APIs, and
-- several RU-market services — see project-sportavto35-vin-search memory) with the exception of
-- paid dealer-catalog platforms (ACAT/Laximo-style) not yet subscribed to — so this is filled in
-- by hand via /admin/fitment, one product at a time. make/model values come from the same
-- cars-base.ru-backed catalog as /auto/select's dropdowns (server/src/vehicleCatalog.js), so
-- entries stay consistent with what customers pick there. model = '' means "fits the whole make",
-- not tied to one model (kept as empty string rather than NULL so the UNIQUE constraint actually
-- dedupes — Postgres treats NULLs as distinct in unique indexes).
CREATE TABLE IF NOT EXISTS product_fitment (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  make TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (product_id, make, model)
);
CREATE INDEX IF NOT EXISTS idx_product_fitment_product ON product_fitment(product_id);
CREATE INDEX IF NOT EXISTS idx_product_fitment_make_model ON product_fitment(make, model);

-- Web Push subscriptions (PWA install + push notifications, see src/components/features/
-- InstallPrompt.tsx). One row per browser/device subscription; a user can have several
-- (multiple devices). endpoint is the unique subscription identity per the Push API spec.
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_user ON push_subscriptions(user_id);

-- Same idea as push_subscriptions but for staff (admin_users), so an admin/sto_admin/master can
-- be pushed when a customer messages them in a booking chat — a separate table because staff and
-- customer audiences/segments are entirely different concepts (see push.js's sendAdminPush).
CREATE TABLE IF NOT EXISTS admin_push_subscriptions (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_push_subscriptions_admin ON admin_push_subscriptions(admin_id);

-- Admin-built push campaigns ("конструктор" the user asked for): one-off ("now") or a weekly
-- recurring send (e.g. "every Tuesday at 10:00"). scripts/send_scheduled_push.mjs (cron) fires
-- weekly ones; "now" campaigns are sent synchronously when created (see admin.js).
CREATE TABLE IF NOT EXISTS push_campaigns (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  image_url TEXT,
  click_url TEXT,
  audience TEXT NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'has_card', 'consented')),
  schedule_type TEXT NOT NULL DEFAULT 'now' CHECK (schedule_type IN ('now', 'weekly')),
  weekday INTEGER CHECK (weekday BETWEEN 0 AND 6), -- 0=Sunday..6=Saturday, weekly only
  send_time TIME, -- weekly only
  active BOOLEAN NOT NULL DEFAULT true,
  created_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  last_sent_at TIMESTAMPTZ,
  last_sent_count INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Raw scrape of podbor.ravenol.ru's own fitment catalog (brand -> model -> modification ->
-- recommended motor oil + its approval codes). RAVENOL gave explicit written permission
-- (deputy director + IT whitelisted the office LAN's outbound IP so the scraper isn't
-- rate-limited/banned) — see project-sportavto35-vin-search memory for the full story.
-- This is raw/reusable scraped data, kept separate from product_fitment: the actual matching
-- of "this approval set -> our own catalog product" happens in a later pass, not while scraping.
CREATE TABLE IF NOT EXISTS ravenol_fitment_raw (
  id TEXT PRIMARY KEY,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  modification TEXT NOT NULL,
  modification_url TEXT NOT NULL UNIQUE,
  oil_product_name TEXT,
  approvals JSONB NOT NULL DEFAULT '[]',
  full_title TEXT,
  engine TEXT,
  displacement TEXT,
  transmission_oil_product TEXT,
  transmission_approvals JSONB NOT NULL DEFAULT '[]',
  coolant_product TEXT,
  coolant_approvals JSONB NOT NULL DEFAULT '[]',
  oil_filters JSONB NOT NULL DEFAULT '[]',
  air_filters JSONB NOT NULL DEFAULT '[]',
  cabin_filters JSONB NOT NULL DEFAULT '[]',
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Candidate product_fitment rows derived automatically from matching ravenol_fitment_raw's
-- approval codes against approval codes already present in our own products' 1C
-- title/description text. "certain" = matched on an OEM-specific code (VW/MB/BMW/Ford/...);
-- "questionable" = only matched on a generic class (ACEA/API) too weak to trust alone. Always
-- reviewed by a human (approve/reject in /admin/fitment-suggestions) before landing in the real
-- product_fitment table — this table itself is never read by the public site.
-- matched_models/matched_model_count: which real RAVENOL vehicle modifications carried the
-- matched code(s) (up to 6 sampled, matched_model_count is the true total) — the evidence trail
-- for a match. oil_approvals/vehicle_approvals capture the FULL picture behind matched_codes
-- (which is only the intersection) — oil_approvals is everything the product itself carries
-- (product_oil_specs at match time), vehicle_approvals is every code RAVENOL associates with this
-- make that's native to the make's own OEM family (see lib/oilSpecs.mjs OEM_FAMILIES). Lets a
-- reviewer see e.g. "this oil also carries 3 unrelated approvals" or "the car's real requirement
-- set is actually X, Y, Z, we only matched X" instead of just the pass/fail outcome.
CREATE TABLE IF NOT EXISTS fitment_suggestions (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  make TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  fluid_type TEXT NOT NULL DEFAULT 'oil',
  matched_codes JSONB NOT NULL DEFAULT '[]',
  matched_models JSONB NOT NULL DEFAULT '[]',
  matched_model_count INTEGER NOT NULL DEFAULT 0,
  oil_approvals JSONB NOT NULL DEFAULT '[]',
  vehicle_approvals JSONB NOT NULL DEFAULT '[]',
  confidence TEXT NOT NULL CHECK (confidence IN ('certain','questionable')),
  source TEXT NOT NULL DEFAULT 'ravenol',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  -- UNIQUE includes source (not just product_id/make/model) so independent sources (ravenol,
  -- maslomarket) can each propose a suggestion for the same product+make without one silently
  -- clobbering the other's matched_codes on ON CONFLICT — found 2026-08-21 after RAVENOL's matcher
  -- overwrote maslomarket-sourced Lada rows' matched_codes while leaving their source column
  -- untouched, so the row visibly said source='maslomarket' but showed RAVENOL-style codes.
  UNIQUE(product_id, make, model, source)
);
CREATE INDEX IF NOT EXISTS idx_fitment_suggestions_status ON fitment_suggestions(status, confidence);

-- Raw OEM-approval text scraped directly from a product's own manufacturer website (product spec
-- page), keyed to our own product row. Most oil products aren't RAVENOL and RAVENOL's own site
-- only tells us "which car needs which code" (ravenol_fitment_raw), not what codes a given
-- non-RAVENOL product itself carries — the 1C-imported title/description frequently omits this,
-- so match_ravenol_fitment.mjs has nothing to extract codes from for those. This table fills that
-- gap per-product; match_ravenol_fitment.mjs reads approvals_text alongside title/description when
-- building its own list of extractable codes.
CREATE TABLE IF NOT EXISTS product_manufacturer_specs (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  source_url TEXT NOT NULL,
  approvals_text TEXT NOT NULL,
  scraped_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Accumulating cache of every VIN this site has ever decoded via an external source (NHTSA/
-- vin-01.ru) — checked before re-hitting either, so repeat lookups of the same VIN (a returning
-- customer, or the same car looked up from /vin-search and later from the garage wizard) are
-- instant and free. Not populated from vin_lookup_1c hits (those are already stored there) or
-- from wmiFallback (a local table lookup already, caching it saves nothing).
-- Canonical reference of every OEM approval code we've ever recognized in a product's text (VW
-- 507.00, MB-Approval 229.51, BMW Longlife-04, ...) — so "VW 50700"/"VW 507 00"/"VW-507.00" all
-- resolve to the same row instead of being treated as different codes. `id` is the normalized key
-- (scripts/lib/oilSpecs.mjs's normalizeCode()); `makes` is which catalog makes this code's family
-- is native evidence for (see that file's OEM_FAMILIES comment for why the scoping matters).
CREATE TABLE IF NOT EXISTS oem_approval_codes (
  id TEXT PRIMARY KEY,
  canonical_label TEXT NOT NULL,
  family TEXT NOT NULL,
  makes JSONB NOT NULL DEFAULT '[]',
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Normalized oil specs, parsed once from each product's own 1C title+description (kept verbatim
-- in specifications_raw as the audit source of truth) via scripts/normalize_oil_specs.mjs —
-- deliberately not deleted/replaced, only re-parsed, so this can be spot-checked against the raw
-- text at any time. Deliberately does NOT reference a make/vehicle — an oil doesn't know what car
-- it's in; that link lives in product_fitment/fitment_suggestions, built FROM these columns.
CREATE TABLE IF NOT EXISTS product_oil_specs (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  sae TEXT,
  acea JSONB NOT NULL DEFAULT '[]',
  api JSONB NOT NULL DEFAULT '[]',
  ilsac JSONB NOT NULL DEFAULT '[]',
  jaso JSONB NOT NULL DEFAULT '[]',
  dexos JSONB NOT NULL DEFAULT '[]',
  oem_approvals JSONB NOT NULL DEFAULT '[]',
  specifications_raw TEXT NOT NULL,
  parsed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS vin_decode_cache (
  vin TEXT PRIMARY KEY,
  make TEXT NOT NULL,
  model TEXT,
  year INTEGER,
  engine TEXT,
  transmission TEXT,
  transmission_speeds INTEGER,
  body_type TEXT,
  trim TEXT,
  doors INTEGER,
  drive_type TEXT,
  plant TEXT,
  body_code TEXT,
  engine_options JSONB,
  source TEXT NOT NULL,
  decoded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Added for the RAVENOL VIN-decoder fallback (server/src/ravenolVinDecoder.js) — its result
-- includes a real vehicle photo (not just a generic marque logo), worth persisting so a repeat
-- lookup of the same VIN gets the photo back from cache too, not just the text fields.
ALTER TABLE vin_decode_cache ADD COLUMN IF NOT EXISTS photo TEXT;

-- Which review tier a confirmed fitment link came from — 'certain' (matched on an OEM-specific
-- approval code, or a human directly added it via /admin/fitment) vs 'questionable' (only a
-- generic ACEA/API class match, no OEM code). Was tracked on fitment_suggestions before approval
-- but dropped on the floor once a row landed in product_fitment — the oil-kit picker
-- (server/src/oilKit.js) needs it to keep certain and questionable strictly separate at serve
-- time, never blended into one ranked list. Existing rows (all from before this column existed)
-- default to 'certain': they were either RAVENOL OEM-code matches from the only pipeline that
-- wrote to this table so far, or manual admin entries — both are already human-trustworthy.
ALTER TABLE product_fitment ADD COLUMN IF NOT EXISTS confidence TEXT NOT NULL DEFAULT 'certain';

-- Real per-warehouse stock from 1C's own AccumulationRegister_ТоварыНаСкладах (Balance) and
-- AccumulationRegister_ТоварыВРезервеНаСкладах (Balance) — see scripts/import_1c_odata.mjs.
-- `warehouse_key`/`warehouse_name` are verbatim 1C Склад_Key/Description, never invented: 1C's own
-- warehouse catalog has ~670 entries (many are delivery vehicles, supplier float, back-office
-- rooms — not customer-facing locations), so this table intentionally holds the full real picture
-- rather than pre-filtering it away; server/src/warehouses.js's CUSTOMER_WAREHOUSES then picks out
-- which of these real rows correspond to an actual walk-in shop for the customer-facing API.
-- `stock` here is already reserve-adjusted (balance minus reserved, floored at 0) — never raw
-- balance — since a reserved unit isn't actually available to sell again.
CREATE TABLE IF NOT EXISTS product_stock_by_warehouse (
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  warehouse_key TEXT NOT NULL,
  warehouse_name TEXT NOT NULL,
  reserved NUMERIC NOT NULL DEFAULT 0,
  stock NUMERIC NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (product_id, warehouse_key)
);
CREATE INDEX IF NOT EXISTS idx_product_stock_by_warehouse_product ON product_stock_by_warehouse(product_id);

-- One row per import_1c_odata.mjs run (cron every 15 min, or a manual trigger from
-- /admin/settings) — read by the admin panel's "1С" status block. `trigger` distinguishes an
-- automatic run from an admin-initiated one. A `status='running'` row with no `finished_at` for
-- longer than the script's own timeout means the process died without updating its own row
-- (crash/OOM/kill) rather than a stuck import — surfaced as such in the admin UI.
CREATE TABLE IF NOT EXISTS onec_sync_log (
  id TEXT PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'running',
  trigger TEXT NOT NULL DEFAULT 'cron',
  products_processed INTEGER,
  prices_updated INTEGER,
  stock_updated INTEGER,
  errors_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT
);
CREATE INDEX IF NOT EXISTS idx_onec_sync_log_started ON onec_sync_log(started_at DESC);

-- ---------- Manager (parts-selection) cabinet — server/src/manager.js ----------
-- New role, same admin_users/admin_sessions auth already used by /admin and sto. — a manager logs
-- in at /manager/login exactly like any other staff role, no parallel auth system. Widened the
-- existing CHECK rather than a separate table: role gating for the manager cabinet's own routes
-- happens in manager.js (requireRole('admin','manager')), same pattern as every other role.
ALTER TABLE admin_users DROP CONSTRAINT IF EXISTS admin_users_role_check;
ALTER TABLE admin_users ADD CONSTRAINT admin_users_role_check CHECK (role IN ('admin', 'call_center', 'sto_admin', 'master', 'manager'));

-- The 1С/manager split (see manager.js's own comment on this): everything 1С owns — price,
-- stock, sku, title, brand, category — stays on `products`, untouched by this table and never
-- overwritten by import_1c_odata.mjs, which only ever writes to `products`/`categories`. A
-- manager's PATCH (manager.js) only ever writes here, never to `products` — so re-running the 1С
-- sync (every 15 min) can never clobber a manager's edits, and a manager's edits can never
-- corrupt the price/stock 1С believes is current.
CREATE TABLE IF NOT EXISTS product_manual_data (
  product_id TEXT PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  description TEXT,
  manufacturer TEXT,
  country TEXT,
  -- [{ "param": "Высота", "value": "120 мм" }, ...] — order is array order, no separate table
  -- needed for a manager-reorderable list this small.
  characteristics JSONB NOT NULL DEFAULT '[]',
  -- Real manufacturer part numbers ("03L115562") — a completely different concept from
  -- oem_approval_codes (oil certification codes like "BMW LL-04"); do not conflate the two.
  manual_oem JSONB NOT NULL DEFAULT '[]',
  manual_analog_ids JSONB NOT NULL DEFAULT '[]',
  manager_note TEXT,
  updated_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS product_images (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  original_name TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  uploaded_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_product_images_product ON product_images(product_id, sort_order);

-- Append-only audit trail for manager edits (description/characteristics/OEM/analogs/photos/
-- compatibility) — never updated or deleted by application code, only inserted.
CREATE TABLE IF NOT EXISTS product_change_log (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  field TEXT,
  old_value TEXT,
  new_value TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_product_change_log_product ON product_change_log(product_id, created_at DESC);

-- ---- sto. /testnewdesign: per-branch services + multi-branch masters (2026-09-23) ----
-- Service catalog metadata: category for grouping, is_active = offered at all (hidden everywhere
-- when false), online_booking = shown in the customer booking wizard (staff can still book it).
ALTER TABLE service_types ADD COLUMN IF NOT EXISTS category TEXT;
ALTER TABLE service_types ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE service_types ADD COLUMN IF NOT EXISTS online_booking BOOLEAN NOT NULL DEFAULT true;

-- Per-branch offering of a service. Same convention as master_services: a service with NO rows
-- here is offered in every branch at its base duration/price. Once any row exists, only branches
-- with a row where is_active = true offer it; NULL duration/price fall back to service_types.
CREATE TABLE IF NOT EXISTS shop_services (
  service_id TEXT NOT NULL REFERENCES service_types(id) ON DELETE CASCADE,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  duration_minutes INTEGER,
  price_from INTEGER,
  is_active BOOLEAN NOT NULL DEFAULT true,
  PRIMARY KEY (service_id, shop_id)
);

-- Extra branches a master also works in, on top of admin_users.shop_id (their home branch, which
-- still decides which sto_admin manages them). Schedules stay per master, not per branch.
CREATE TABLE IF NOT EXISTS master_shops (
  master_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  shop_id TEXT NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  PRIMARY KEY (master_id, shop_id)
);

-- Effective duration/price/availability of every service in every branch — the one place the
-- fallback rules above live, joined by availability, the admin bookings list and the catalog.
CREATE OR REPLACE VIEW service_shop_effective AS
SELECT s.id AS service_id,
       sh.id AS shop_id,
       COALESCE(ss.duration_minutes, s.duration_minutes) AS duration_minutes,
       COALESCE(ss.price_from, s.price_from) AS price_from,
       s.is_active AND (
         CASE WHEN EXISTS (SELECT 1 FROM shop_services x WHERE x.service_id = s.id)
              THEN COALESCE(ss.is_active, false) ELSE true END
       ) AS offered,
       s.online_booking
FROM service_types s
CROSS JOIN shops sh
LEFT JOIN shop_services ss ON ss.service_id = s.id AND ss.shop_id = sh.id;

-- Which branch a shift is worked in (2026-09-23, sto. /testnewdesign schedule). A master still has
-- at most one shift per day (uq_master_schedules_*), but a multi-branch master (master_shops) can
-- work Mon at one branch and Tue at another. NULL = the master's home branch (admin_users.shop_id).
ALTER TABLE master_schedules ADD COLUMN IF NOT EXISTS shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL;

-- ---- sto. /testnewdesign v3 (2026-09-23): branch booking settings + admin audit log ----
-- Whether customers can book this branch online at all, and how many days ahead they may book.
ALTER TABLE shops ADD COLUMN IF NOT EXISTS online_booking_enabled BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE shops ADD COLUMN IF NOT EXISTS booking_horizon_days INTEGER NOT NULL DEFAULT 7;

-- Who changed what in the admin workspace (services, branch settings, master profile/links).
-- Booking changes keep going to booking_events and schedule changes to schedule_history; the
-- «История» screen merges all three.
CREATE TABLE IF NOT EXISTS admin_audit (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL,
  actor_name TEXT,
  shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL,
  entity TEXT NOT NULL,
  entity_id TEXT,
  message TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit(created_at DESC);
ALTER TABLE booking_events ADD COLUMN IF NOT EXISTS actor_id TEXT REFERENCES admin_users(id) ON DELETE SET NULL;

-- ---- Users vs masters (2026-09-23, sto. /testnewdesign «Пользователи») ----
-- admin_users holds two kinds of people: system USERS (admin/sto_admin/call_center/manager — log in,
-- invited by e-mail, set their own password) and MASTERS (role 'master' — staff records, never log in).
-- is_active: user = not blocked (can log in); master = shown in calendars/schedule/online booking.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
-- The owner («Главный администратор»); other role='admin' users are «Руководитель» and can't
-- invite or manage admins.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS is_owner BOOLEAN NOT NULL DEFAULT false;
-- When the user first set their own password (NULL = invited, not yet accepted).
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS activated_at TIMESTAMPTZ;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS invited_by TEXT REFERENCES admin_users(id) ON DELETE SET NULL;

-- ---- Permissions, invite revocation, login history, master terminal sessions (2026-09-23) ----
-- Per-user adjustments on top of the role's default permissions (server/src/permissions.js):
-- {"grant": ["finance.view"], "revoke": ["services.edit"]}.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS permissions_override JSONB NOT NULL DEFAULT '{}'::jsonb;
-- An invitation withdrawn by an admin — the link is dead and the row stays for history.
ALTER TABLE admin_users ADD COLUMN IF NOT EXISTS invite_revoked_at TIMESTAMPTZ;

-- Every successful sign-in (password or invite/reset link) with where it came from.
CREATE TABLE IF NOT EXISTS admin_logins (
  id TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  method TEXT NOT NULL,
  ip TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_logins_admin ON admin_logins(admin_id, created_at DESC);

-- «Режим мастера»: a short-lived, master-scoped token issued inside a branch admin's session.
-- The /api/admin/terminal/* endpoints only ever return that master's own bookings. Sliding
-- 5-minute expiry; ended_at set on «Сменить мастера» / «Завершить режим мастера».
CREATE TABLE IF NOT EXISTS terminal_sessions (
  token_hash TEXT PRIMARY KEY,
  admin_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  master_id TEXT NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
  shop_id TEXT REFERENCES shops(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  ended_at TIMESTAMPTZ
);
