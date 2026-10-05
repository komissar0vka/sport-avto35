import { http, ApiError } from './client'
import type { Product, Article, Offer } from '../types'

export type AdminProduct = Product & { source: string }

export type AdminRole = 'admin' | 'call_center' | 'sto_admin' | 'master' | 'manager'

export interface AdminInfo {
  id: string
  username: string
  fullName?: string
  role: AdminRole
  shopId?: string
  // role 'admin' + isOwner = «Главный администратор»; role 'admin' otherwise = «Руководитель».
  isOwner?: boolean
  // SUPER_ADMIN | MANAGER | STO_ADMIN | CALL_CENTER | MANAGER_SELECTION (server/src/permissions.js)
  logicalRole?: string
  permissions?: string[]
}

export async function login(username: string, password: string): Promise<AdminInfo> {
  const data = await http<{ admin: AdminInfo }>('/api/admin/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })
  return data.admin
}

export async function getMe(): Promise<AdminInfo | null> {
  try {
    const data = await http<{ admin: AdminInfo }>('/api/admin/me')
    return data.admin
  } catch {
    return null
  }
}

export async function logout(): Promise<void> {
  await http('/api/admin/logout', { method: 'POST' })
}

export async function updateMe(patch: { fullName?: string; currentPassword?: string; newPassword?: string }): Promise<AdminInfo> {
  const data = await http<{ admin: AdminInfo }>('/api/admin/me', { method: 'PATCH', body: JSON.stringify(patch) })
  return data.admin
}

// ---- invite links (public — no session yet) ----

export async function getInvite(token: string): Promise<{ username: string; fullName?: string }> {
  return http(`/api/admin/invite/${encodeURIComponent(token)}`)
}

export async function acceptInvite(token: string, password: string): Promise<void> {
  await http(`/api/admin/invite/${encodeURIComponent(token)}/accept`, { method: 'POST', body: JSON.stringify({ password }) })
}

export interface AdminProductListResult {
  items: AdminProduct[]
  total: number
  page: number
  pageSize: number
}

export async function getProducts(query: string, page = 1): Promise<AdminProductListResult> {
  const search = new URLSearchParams({ page: String(page) })
  if (query) search.set('q', query)
  return http(`/api/admin/products?${search.toString()}`)
}

export async function createProduct(input: Partial<Product>): Promise<Product> {
  return http('/api/admin/products', { method: 'POST', body: JSON.stringify(input) })
}

export async function updateProduct(id: string, patch: Partial<Product>): Promise<Product> {
  return http(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export async function deleteProduct(id: string): Promise<void> {
  await http(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function getCategories(): Promise<{ id: string; slug: string; title: string }[]> {
  return http('/api/admin/categories')
}

// ---- product-vehicle fitment (manual marking — no cross-reference database exists for this
// catalog, see server/src/schema.sql) ----

export interface FitmentEntry {
  id: string
  make: string
  model?: string
}

export interface FitmentProduct {
  id: string
  title: string
  sku: string
  brand: string
  fitment: FitmentEntry[]
}

export interface FitmentListResult {
  items: FitmentProduct[]
  total: number
  page: number
  pageSize: number
}

export async function getFitmentList(query: string, page = 1, onlyUnmarked = false): Promise<FitmentListResult> {
  const search = new URLSearchParams({ page: String(page) })
  if (query) search.set('q', query)
  if (onlyUnmarked) search.set('onlyUnmarked', '1')
  return http(`/api/admin/fitment?${search.toString()}`)
}

export async function addFitment(productId: string, make: string, model?: string): Promise<FitmentEntry> {
  return http('/api/admin/fitment', { method: 'POST', body: JSON.stringify({ productId, make, model }) })
}

export async function deleteFitment(id: string): Promise<void> {
  await http(`/api/admin/fitment/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// Product-owned characteristics only — display/filter, never compared against a "required" value
// (see FitmentReviewPage.tsx's header note on why: no authoritative per-engine requirement source
// exists, and a shadow-mode test of comparing against RAVENOL's sample produced ~31% false
// "mismatches" on real already-approved fitment).
export interface OilSpecs {
  sae?: string
  acea: string[]
  api: string[]
  ilsac: string[]
  jaso: string[]
  dexos: string[]
}

export interface FitmentSuggestion {
  id: string
  make: string
  model?: string
  matchedCodes: string[]
  // Full picture behind matchedCodes (which is only the intersection): everything the oil itself
  // carries, and everything RAVENOL associates with this make (native-family codes only) — lets a
  // reviewer see e.g. "the car's real requirement set is X/Y/Z, we only matched X".
  oilApprovals: string[]
  vehicleApprovals: string[]
  confidence: 'certain' | 'questionable'
  // Which scraped catalog this suggestion came from — ravenol's matchedCodes are always real OEM
  // approval codes (VW 502.00, MB-Approval 229.5...), maslomarket's are either a real per-engine
  // OEM code (rare, ~1% of rows) or an ACEA class + SAE grade pair (the common case) — shown so a
  // reviewer isn't misled into reading e.g. ["A3","B4","5W-40"] as if it were an OEM code.
  source: 'ravenol' | 'maslomarket'
  product: { id: string; title: string; sku: string; brand: string }
  specs: OilSpecs
}

export interface FitmentSuggestionsResult {
  items: FitmentSuggestion[]
  total: number
  page: number
  pageSize: number
  counts: { certain: number; questionable: number }
}

export async function getFitmentSuggestions(confidence: 'certain' | 'questionable' | null, page = 1): Promise<FitmentSuggestionsResult> {
  const search = new URLSearchParams({ page: String(page) })
  if (confidence) search.set('confidence', confidence)
  return http(`/api/admin/fitment-suggestions?${search.toString()}`)
}

export async function approveFitmentSuggestion(id: string): Promise<void> {
  await http(`/api/admin/fitment-suggestions/${encodeURIComponent(id)}/approve`, { method: 'POST' })
}

export async function rejectFitmentSuggestion(id: string): Promise<void> {
  await http(`/api/admin/fitment-suggestions/${encodeURIComponent(id)}/reject`, { method: 'POST' })
}

// ---- articles ----

export async function getArticles(): Promise<Article[]> {
  return http('/api/admin/articles')
}

export async function createArticle(input: Partial<Article>): Promise<Article> {
  return http('/api/admin/articles', { method: 'POST', body: JSON.stringify(input) })
}

export async function updateArticle(id: string, patch: Partial<Article>): Promise<Article> {
  return http(`/api/admin/articles/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export async function deleteArticle(id: string): Promise<void> {
  await http(`/api/admin/articles/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ---- offers ----

export async function getOffers(): Promise<Offer[]> {
  return http('/api/admin/offers')
}

export async function createOffer(input: Partial<Offer>): Promise<Offer> {
  return http('/api/admin/offers', { method: 'POST', body: JSON.stringify(input) })
}

export async function updateOffer(id: string, patch: Partial<Offer>): Promise<Offer> {
  return http(`/api/admin/offers/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export async function deleteOffer(id: string): Promise<void> {
  await http(`/api/admin/offers/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export interface AdminOrder {
  id: string
  number: string
  date: string
  status: string
  total: number
  deliveryMethod: string
  address?: string
  paymentStatus: string
  userEmail: string
  userName: string | null
}

export async function getOrders(): Promise<AdminOrder[]> {
  return http('/api/admin/orders')
}

export interface AdminOrderItem {
  id: number
  productId?: string
  title: string
  sku?: string
  image?: string
  quantity: number
  price: number
}

export interface AdminOrderDetail extends AdminOrder {
  shopName?: string
  shopAddress?: string
  bonusesUsed: number
  promoCode?: string
  userPhone?: string
  items: AdminOrderItem[]
}

export async function getOrder(id: string): Promise<AdminOrderDetail> {
  return http(`/api/admin/orders/${encodeURIComponent(id)}`)
}

export async function updateOrderStatus(id: string, status: string): Promise<void> {
  await http(`/api/admin/orders/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) })
}

export type BookingStatus = 'pending' | 'confirmed' | 'arrived' | 'in_progress' | 'no_show' | 'completed' | 'cancelled'

export interface AdminBooking {
  id: string
  date: string
  time: string
  status: BookingStatus
  contactName: string
  contactPhone: string
  comment?: string
  userId: string
  userEmail: string
  serviceId?: string
  serviceTitle?: string
  serviceDurationMinutes?: number
  servicePriceFrom?: number
  shopId?: string
  shopName?: string
  masterId?: string
  masterName?: string
  vehicle?: {
    id: string
    make?: string
    model?: string
    year?: number
    plate?: string
    vin?: string
    mileage?: number
    engine?: string
    transmission?: string
  }
  hasUnreadMessage: boolean
  unreadCount: number
  createdAt: string
}

export interface ClientStats {
  totalVisits: number
  noShows: number
  lastVisitDate?: string
  bonusBalance: number
}

export async function getClientStats(userId: string): Promise<ClientStats> {
  return http(`/api/admin/clients/${encodeURIComponent(userId)}/stats`)
}

export interface BookingsFilter {
  date?: string
  from?: string
  to?: string
  shopId?: string
}

export async function getBookings(filter: BookingsFilter = {}): Promise<AdminBooking[]> {
  const search = new URLSearchParams()
  if (filter.date) search.set('date', filter.date)
  if (filter.from) search.set('from', filter.from)
  if (filter.to) search.set('to', filter.to)
  if (filter.shopId) search.set('shopId', filter.shopId)
  const qs = search.toString()
  return http(`/api/admin/bookings${qs ? `?${qs}` : ''}`)
}

export interface CreateAdminBookingInput {
  shopId: string
  serviceId: string
  date: string
  time: string
  contactName: string
  contactPhone: string
  masterId?: string
  comment?: string
}

export async function createBooking(input: CreateAdminBookingInput): Promise<AdminBooking> {
  return http('/api/admin/bookings', { method: 'POST', body: JSON.stringify(input) })
}

export async function updateBooking(
  id: string,
  patch: {
    status?: BookingStatus
    masterId?: string | null
    date?: string
    time?: string
    durationMinutes?: number
    comment?: string
  },
): Promise<void> {
  await http(`/api/admin/bookings/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export async function deleteBooking(id: string): Promise<void> {
  await http(`/api/admin/bookings/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export interface BookingVehiclePatch {
  make?: string
  model?: string
  year?: number
  plate?: string
  vin?: string
  mileage?: number
  engine?: string
  transmission?: string
}

export async function updateBookingVehicle(
  bookingId: string,
  patch: BookingVehiclePatch,
): Promise<{ vehicle: AdminBooking['vehicle'] }> {
  return http(`/api/admin/bookings/${encodeURIComponent(bookingId)}/vehicle`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

export interface ClientVisit {
  id: string
  date: string
  time: string
  status: BookingStatus
  serviceTitle?: string
  servicePriceFrom?: number
  shopName?: string
  masterName?: string
}

export async function getClientHistory(userId: string): Promise<ClientVisit[]> {
  const res = await http<{ visits: ClientVisit[] }>(`/api/admin/clients/${encodeURIComponent(userId)}/history`)
  return res.visits
}

export interface BookingNote {
  id: string
  body: string
  createdAt: string
  authorName?: string
}

export async function getBookingNotes(bookingId: string): Promise<BookingNote[]> {
  return http(`/api/admin/bookings/${encodeURIComponent(bookingId)}/notes`)
}

export interface BookingMessage {
  kind: 'message'
  id: string
  senderType: 'customer' | 'staff'
  body: string
  createdAt: string
  authorName?: string
  attachmentUrl?: string
  attachmentType?: 'image' | 'video' | 'file'
  attachmentName?: string
}

export interface BookingEvent {
  kind: 'event'
  id: string
  type: string
  body: string
  createdAt: string
  authorName?: string
}

export type BookingTimelineItem = BookingMessage | BookingEvent

export async function getBookingMessages(bookingId: string): Promise<BookingTimelineItem[]> {
  return http(`/api/admin/bookings/${encodeURIComponent(bookingId)}/messages`)
}

export interface ChatAttachment {
  url: string
  type: 'image' | 'video' | 'file'
  name: string
}

export async function uploadBookingChatFile(bookingId: string, file: File): Promise<ChatAttachment> {
  const form = new FormData()
  form.append('file', file)
  return http(`/api/admin/bookings/${encodeURIComponent(bookingId)}/upload`, { method: 'POST', body: form })
}

export async function sendBookingMessage(bookingId: string, body: string, attachment?: ChatAttachment): Promise<BookingMessage> {
  return http(`/api/admin/bookings/${encodeURIComponent(bookingId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      body,
      attachmentUrl: attachment?.url,
      attachmentType: attachment?.type,
      attachmentName: attachment?.name,
    }),
  })
}

export async function addBookingNote(bookingId: string, body: string): Promise<BookingNote> {
  return http(`/api/admin/bookings/${encodeURIComponent(bookingId)}/notes`, {
    method: 'POST',
    body: JSON.stringify({ body }),
  })
}

// ---- employees ----

export interface Employee {
  id: string
  username: string
  fullName?: string
  email?: string
  phone?: string
  role: AdminRole
  position?: string
  normHoursMonth: number
  shopId?: string
  shopName?: string
  // Every branch the master works in: home shop first, then extra ones (master_shops).
  shopIds: string[]
  displayOrder: number
  onlineBookingEnabled: boolean
  servicesCount?: number
  hasPendingInvite: boolean
  // Master: shown in calendars / online booking. User: may log in (false = blocked).
  isActive: boolean
  isOwner?: boolean
  createdAt: string
}

export async function getEmployees(): Promise<Employee[]> {
  return http('/api/admin/employees')
}

export async function createEmployee(input: {
  // Omitted for role: 'master' — masters have no panel login, the server generates an unusable
  // placeholder for the (still NOT NULL) username/password columns.
  username?: string
  password?: string
  fullName?: string
  email?: string
  position?: string
  role: AdminRole
  shopId?: string
  phone?: string
  onlineBookingEnabled?: boolean
  isActive?: boolean
}): Promise<Employee> {
  return http('/api/admin/employees', { method: 'POST', body: JSON.stringify(input) })
}

export async function updateEmployee(
  id: string,
  patch: {
    fullName?: string
    email?: string
    phone?: string
    position?: string
    normHoursMonth?: number
    role?: AdminRole
    shopId?: string | null
    password?: string
    onlineBookingEnabled?: boolean
    isActive?: boolean
  },
): Promise<Employee> {
  return http(`/api/admin/employees/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

export async function deleteEmployee(id: string): Promise<void> {
  await http(`/api/admin/employees/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function reorderEmployees(ids: string[]): Promise<void> {
  await http('/api/admin/employees/reorder', { method: 'PATCH', body: JSON.stringify({ ids }) })
}

export async function inviteEmployee(id: string): Promise<void> {
  await http(`/api/admin/employees/${encodeURIComponent(id)}/invite`, { method: 'POST' })
}

export async function setEmployeeShops(id: string, shopIds: string[]): Promise<Employee> {
  return http(`/api/admin/employees/${encodeURIComponent(id)}/shops`, { method: 'PUT', body: JSON.stringify({ shopIds }) })
}

export async function getMasterServices(id: string): Promise<string[]> {
  const data = await http<{ serviceIds: string[] }>(`/api/admin/employees/${encodeURIComponent(id)}/services`)
  return data.serviceIds
}

export async function setMasterServices(id: string, serviceIds: string[]): Promise<string[]> {
  const data = await http<{ serviceIds: string[] }>(`/api/admin/employees/${encodeURIComponent(id)}/services`, {
    method: 'PUT',
    body: JSON.stringify({ serviceIds }),
  })
  return data.serviceIds
}

// ---- master schedules ----

export type ShiftType = 'work' | 'remote' | 'day_off' | 'vacation' | 'sick' | 'business_trip' | 'training' | 'absence'
export type ScheduleStatus = 'draft' | 'published'

export const SHIFT_TYPE_LABELS: Record<ShiftType, string> = {
  work: 'Рабочая смена',
  remote: 'Удалённая работа',
  day_off: 'Выходной',
  vacation: 'Отпуск',
  sick: 'Больничный',
  business_trip: 'Командировка',
  training: 'Обучение',
  absence: 'Отсутствие',
}

// A handful of clearly distinct, accessible colors — never the only signal (paired with the
// label/icon in the UI), per the redesign brief's "не 20 разных цветов" guidance.
export const SHIFT_TYPE_COLORS: Record<ShiftType, { bg: string; text: string; dot: string }> = {
  work: { bg: 'bg-success/15', text: 'text-success', dot: 'bg-success' },
  remote: { bg: 'bg-sky-100', text: 'text-sky-700', dot: 'bg-sky-500' },
  day_off: { bg: 'bg-graphite-100', text: 'text-graphite-500', dot: 'bg-graphite-400' },
  vacation: { bg: 'bg-blue-100', text: 'text-blue-700', dot: 'bg-blue-500' },
  sick: { bg: 'bg-orange-100', text: 'text-orange-700', dot: 'bg-orange-500' },
  business_trip: { bg: 'bg-purple-100', text: 'text-purple-700', dot: 'bg-purple-500' },
  training: { bg: 'bg-violet-100', text: 'text-violet-700', dot: 'bg-violet-500' },
  absence: { bg: 'bg-danger/15', text: 'text-danger', dot: 'bg-danger' },
}

export interface ScheduleRule {
  id: string
  masterId: string
  weekday?: number
  date?: string
  startTime?: string
  endTime?: string
  isDayOff: boolean
  shiftType: ShiftType
  breakMinutes: number
  comment?: string
  status: ScheduleStatus
  updatedAt?: string
  warning?: string
  // Branch the shift is worked in; undefined = the master's home branch.
  shopId?: string
}

export async function getSchedule(masterId: string): Promise<ScheduleRule[]> {
  return http(`/api/admin/schedules/${encodeURIComponent(masterId)}`)
}

// One round trip for every visible master's rows over a date range, instead of one call per
// master — what the overview grid uses instead of getSchedule() in a loop.
export async function getScheduleRange(masterIds: string[], from: string, to: string): Promise<Record<string, ScheduleRule[]>> {
  if (masterIds.length === 0) return {}
  const search = new URLSearchParams({ masterIds: masterIds.join(','), from, to })
  return http(`/api/admin/schedules/range?${search.toString()}`)
}

export async function setWeeklySchedule(
  masterId: string,
  days: { weekday: number; startTime?: string; endTime?: string; isDayOff?: boolean; breakMinutes?: number; shopId?: string }[],
): Promise<ScheduleRule[]> {
  return http(`/api/admin/schedules/${encodeURIComponent(masterId)}/weekly`, {
    method: 'PUT',
    body: JSON.stringify({ days }),
  })
}

export interface ScheduleConflict {
  id: string
  time: string
  contactName?: string
}

export class ScheduleConflictError extends Error {
  conflicts: ScheduleConflict[]
  constructor(conflicts: ScheduleConflict[]) {
    super('conflict')
    this.conflicts = conflicts
  }
}

function rethrowConflict(err: unknown): never {
  if (err instanceof ApiError && err.status === 409) {
    const conflicts = (err.body as { conflicts?: ScheduleConflict[] })?.conflicts ?? []
    throw new ScheduleConflictError(conflicts)
  }
  throw err
}

export interface SetShiftInput {
  date: string
  isDayOff?: boolean
  shiftType?: ShiftType
  startTime?: string
  endTime?: string
  breakMinutes?: number
  comment?: string
  status?: ScheduleStatus
  force?: boolean
  shopId?: string
}

// Throws ScheduleConflictError when the shift would strand existing customer bookings —
// resubmit with force:true after the admin confirms.
export async function setScheduleOverride(masterId: string, input: SetShiftInput): Promise<ScheduleRule> {
  try {
    return await http(`/api/admin/schedules/${encodeURIComponent(masterId)}/overrides`, {
      method: 'POST',
      body: JSON.stringify(input),
    })
  } catch (err) {
    rethrowConflict(err)
  }
}

export async function deleteScheduleOverride(masterId: string, date: string): Promise<void> {
  await http(`/api/admin/schedules/${encodeURIComponent(masterId)}/overrides/${encodeURIComponent(date)}`, {
    method: 'DELETE',
  })
}

export async function moveShift(masterId: string, fromDate: string, toDate: string, force = false): Promise<void> {
  try {
    await http(`/api/admin/schedules/${encodeURIComponent(masterId)}/move`, {
      method: 'POST',
      body: JSON.stringify({ fromDate, toDate, force }),
    })
  } catch (err) {
    rethrowConflict(err)
  }
}

export async function copyShift(masterId: string, fromDate: string, toDates: string[]): Promise<void> {
  await http(`/api/admin/schedules/${encodeURIComponent(masterId)}/copy`, {
    method: 'POST',
    body: JSON.stringify({ fromDate, toDates }),
  })
}

export async function notifyShift(masterId: string, date: string): Promise<{ sent: number }> {
  return http(`/api/admin/schedules/${encodeURIComponent(masterId)}/notify`, { method: 'POST', body: JSON.stringify({ date }) })
}

export interface BulkAssignInput {
  masterIds: string[]
  dates: string[]
  isDayOff?: boolean
  shiftType?: ShiftType
  startTime?: string
  endTime?: string
  breakMinutes?: number
  comment?: string
  status?: ScheduleStatus
  shopId?: string
}

export async function bulkAssignShifts(input: BulkAssignInput): Promise<{ count: number }> {
  return http('/api/admin/schedules/bulk-assign', { method: 'POST', body: JSON.stringify(input) })
}

export async function bulkDeleteShifts(masterIds: string[], dates: string[]): Promise<{ count: number }> {
  return http('/api/admin/schedules/bulk-delete', { method: 'POST', body: JSON.stringify({ masterIds, dates }) })
}

export async function publishSchedule(masterIds: string[], from: string, to: string): Promise<{ count: number }> {
  return http('/api/admin/schedules/publish', { method: 'POST', body: JSON.stringify({ masterIds, from, to }) })
}

export interface ScheduleHistoryEntry {
  id: string
  masterId: string
  date?: string
  action: string
  before?: unknown
  after?: unknown
  actorName?: string
  createdAt: string
}

export async function getScheduleHistory(masterId: string, from?: string, to?: string): Promise<ScheduleHistoryEntry[]> {
  const search = new URLSearchParams()
  if (from) search.set('from', from)
  if (to) search.set('to', to)
  const qs = search.toString()
  return http(`/api/admin/schedules/${encodeURIComponent(masterId)}/history${qs ? `?${qs}` : ''}`)
}

export interface ScheduleTemplate {
  id: string
  name: string
  shopId?: string
  workDays: number
  offDays: number
  startTime: string
  endTime: string
  breakMinutes: number
}

export async function getScheduleTemplates(shopId?: string): Promise<ScheduleTemplate[]> {
  const qs = shopId ? `?shopId=${encodeURIComponent(shopId)}` : ''
  return http(`/api/admin/schedules/templates${qs}`)
}

export async function createScheduleTemplate(input: Omit<ScheduleTemplate, 'id'>): Promise<ScheduleTemplate> {
  return http('/api/admin/schedules/templates', { method: 'POST', body: JSON.stringify(input) })
}

export async function deleteScheduleTemplate(id: string): Promise<void> {
  await http(`/api/admin/schedules/templates/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export interface ScheduleHoliday {
  id: string
  date: string
  name: string
  shopId?: string
}

export async function getScheduleHolidays(shopId?: string): Promise<ScheduleHoliday[]> {
  const qs = shopId ? `?shopId=${encodeURIComponent(shopId)}` : ''
  return http(`/api/admin/schedules/holidays${qs}`)
}

export async function createScheduleHoliday(input: { date: string; name: string; shopId?: string }): Promise<void> {
  await http('/api/admin/schedules/holidays', { method: 'POST', body: JSON.stringify(input) })
}

export async function deleteScheduleHoliday(id: string): Promise<void> {
  await http(`/api/admin/schedules/holidays/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export interface DayOffRequest {
  id: string
  masterId: string
  date: string
  reason?: string
  status: 'pending' | 'approved' | 'rejected'
  createdAt: string
}

export async function getDayOffRequests(): Promise<DayOffRequest[]> {
  return http('/api/admin/schedules/day-off-requests')
}

export async function createDayOffRequest(date: string, reason?: string): Promise<void> {
  await http('/api/admin/schedules/day-off-requests', { method: 'POST', body: JSON.stringify({ date, reason }) })
}

export async function resolveDayOffRequest(id: string, status: 'approved' | 'rejected'): Promise<void> {
  await http(`/api/admin/schedules/day-off-requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ status }) })
}

export interface SwapRequest {
  id: string
  fromMasterId: string
  toMasterId: string
  date: string
  status: 'pending' | 'accepted' | 'declined' | 'approved' | 'rejected'
  createdAt: string
}

export async function getSwapRequests(): Promise<SwapRequest[]> {
  return http('/api/admin/schedules/swap-requests')
}

export async function createSwapRequest(toMasterId: string, date: string): Promise<void> {
  await http('/api/admin/schedules/swap-requests', { method: 'POST', body: JSON.stringify({ toMasterId, date }) })
}

export async function resolveSwapRequest(id: string, action: 'accept' | 'decline' | 'approve' | 'reject'): Promise<void> {
  await http(`/api/admin/schedules/swap-requests/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ action }) })
}

// ---- site settings ----

export interface AdminSiteSettings {
  companyName: string
  phone: string
  email?: string
  vkUrl?: string
  telegramUrl?: string
  whatsappUrl?: string
  maxUrl?: string
  notifyOrderEmail: boolean
  notifyBookingEmail: boolean
  yookassaEnabled: boolean
  yookassaShopId?: string
  yookassaSecretConfigured: boolean
  scheduleDefaultStart: string
  scheduleDefaultEnd: string
  scheduleMinRestHours: number
  scheduleWorkDays: number[]
}

export interface AdminSiteSettingsPatch extends Partial<Omit<AdminSiteSettings, 'yookassaSecretConfigured'>> {
  yookassaSecretKey?: string
}

export async function getSiteSettings(): Promise<AdminSiteSettings> {
  return http('/api/admin/settings')
}

export async function updateSiteSettings(patch: AdminSiteSettingsPatch): Promise<AdminSiteSettings> {
  return http('/api/admin/settings', { method: 'PATCH', body: JSON.stringify(patch) })
}

// ---- shop settings ----

export interface AdminShop {
  id: string
  name: string
  type: string
  address?: string
  city?: string
  phone?: string
  hours?: string
  openTime: string
  closeTime: string
  slotStepMinutes: number
  onlineBookingEnabled: boolean
  bookingHorizonDays: number
}

export async function getShops(): Promise<AdminShop[]> {
  return http('/api/admin/shops')
}

export async function updateShop(
  id: string,
  patch: {
    name?: string
    address?: string
    city?: string
    phone?: string
    hours?: string
    openTime?: string
    closeTime?: string
    slotStepMinutes?: number
    onlineBookingEnabled?: boolean
    bookingHorizonDays?: number
  },
): Promise<AdminShop> {
  return http(`/api/admin/shops/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) })
}

// ---- image upload ----

export async function uploadImage(file: File): Promise<string> {
  const formData = new FormData()
  formData.append('image', file)
  const res = await fetch('/api/admin/upload-image', { method: 'POST', credentials: 'include', body: formData })
  if (!res.ok) throw new Error('upload_failed')
  const data = await res.json()
  return data.url
}

// ---- push campaigns ----

export type PushAudience = 'all' | 'has_card' | 'consented'

export interface PushCampaign {
  id: string
  title: string
  body: string
  imageUrl?: string
  clickUrl?: string
  audience: PushAudience
  scheduleType: 'now' | 'weekly'
  weekday?: number
  weekdayLabel?: string
  sendTime?: string
  active: boolean
  lastSentAt?: string
  lastSentCount?: number
  createdAt: string
}

export interface PushSubscriberCounts {
  all: number
  hasCard: number
  consented: number
}

export async function getPushSubscriberCounts(): Promise<PushSubscriberCounts> {
  return http('/api/admin/push/subscriber-counts')
}

export async function getPushCampaigns(): Promise<PushCampaign[]> {
  return http('/api/admin/push/campaigns')
}

export async function createPushCampaign(input: {
  title: string
  body: string
  imageUrl?: string
  clickUrl?: string
  audience: PushAudience
  scheduleType: 'now' | 'weekly'
  weekday?: number
  sendTime?: string
}): Promise<PushCampaign> {
  return http('/api/admin/push/campaigns', { method: 'POST', body: JSON.stringify(input) })
}

export async function setPushCampaignActive(id: string, active: boolean): Promise<PushCampaign> {
  return http(`/api/admin/push/campaigns/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify({ active }) })
}

export async function deletePushCampaign(id: string): Promise<void> {
  await http(`/api/admin/push/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ---- 1С sync status / warehouses ----

export interface OnecSyncRun {
  startedAt: string
  finishedAt: string | null
  status: 'running' | 'success' | 'error'
  trigger: 'cron' | 'manual'
  productsProcessed: number | null
  pricesUpdated: number | null
  stockUpdated: number | null
  errorsCount: number
  errorMessage: string | null
}

export async function getOnecSyncStatus(): Promise<{ lastRun: OnecSyncRun | null }> {
  return http('/api/admin/onec-sync/status')
}

export async function runOnecSync(): Promise<{ started: boolean }> {
  return http('/api/admin/onec-sync/run', { method: 'POST' })
}

export interface AdminWarehouse {
  warehouseKey: string
  warehouseName: string
  productCount: number
  totalStock: number
  updatedAt: string
  isCustomerFacing: boolean
}

export async function getWarehouses(): Promise<AdminWarehouse[]> {
  return http('/api/admin/warehouses')
}
