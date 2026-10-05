import { http } from './client'
import type { BookingStatus } from './admin'

// Client for server/src/stoDesk.js — the sto. /testnewdesign workspace's services, branches,
// client base and chat inbox.

export interface DeskServiceShop {
  shopId: string
  offered: boolean
  // Branch-specific overrides; undefined = uses the service's base value.
  durationMinutes?: number
  priceFrom?: number
  effectiveDurationMinutes: number
  effectivePriceFrom: number
  // Masters bookable for this service in this branch (works there + does this service).
  masters: { id: string; fullName: string; onlineBookingEnabled: boolean }[]
}

export interface DeskService {
  id: string
  slug: string
  title: string
  category?: string
  shortDescription?: string
  durationMinutes: number
  priceFrom: number
  isActive: boolean
  onlineBooking: boolean
  mastersCount: number
  shops: DeskServiceShop[]
}

export interface DeskServiceInput {
  title?: string
  category?: string
  shortDescription?: string
  durationMinutes?: number
  priceFrom?: number
  isActive?: boolean
  onlineBooking?: boolean
  shops?: { shopId: string; offered: boolean; durationMinutes?: number | null; priceFrom?: number | null }[]
}

export async function getServices(): Promise<DeskService[]> {
  return http('/api/admin/sto/services')
}
export async function createService(input: DeskServiceInput): Promise<DeskService> {
  return http('/api/admin/sto/services', { method: 'POST', body: JSON.stringify(input) })
}
export async function updateService(id: string, input: DeskServiceInput): Promise<DeskService> {
  return http(`/api/admin/sto/services/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) })
}
export async function deleteService(id: string): Promise<void> {
  await http(`/api/admin/sto/services/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export interface DeskBranch {
  id: string
  name: string
  address?: string
  phone?: string
  openTime: string
  closeTime: string
  admins: { id: string; fullName: string; position?: string }[]
  masters: { id: string; fullName: string; position?: string; onlineBookingEnabled: boolean; homeShop: boolean }[]
  todayBookings: number
  servicesOffered: number
  mastersToday: number
  problemsToday: { pending: number; noMaster: number; late: number }
  slotStepMinutes: number
  onlineBookingEnabled: boolean
  bookingHorizonDays: number
}

export async function getBranches(): Promise<DeskBranch[]> {
  return http('/api/admin/sto/branches')
}

export interface DeskClient {
  id: string
  name?: string
  phone?: string
  email?: string
  bonusBalance: number
  bookingsTotal: number
  visits: number
  noShows: number
  lastVisit?: string
  nextVisit?: string
  vehicles: string[]
}

export async function getClients(q: string, shopId?: string | null): Promise<DeskClient[]> {
  const search = new URLSearchParams({ q })
  if (shopId) search.set('shopId', shopId)
  return http(`/api/admin/sto/clients?${search}`)
}

export interface DeskChat {
  bookingId: string
  date: string
  time: string
  status: BookingStatus
  contactName?: string
  contactPhone?: string
  serviceTitle?: string
  shopName?: string
  lastBody: string
  lastSender: 'customer' | 'staff'
  lastAt: string
  lastAttachment?: string
  unread: number
}

export async function getChats(shopId?: string | null): Promise<DeskChat[]> {
  return http(`/api/admin/sto/chats${shopId ? `?shopId=${encodeURIComponent(shopId)}` : ''}`)
}

export interface MasterSummary {
  last30: { total: number; completed: number; noShow: number; cancelled: number }
  futureBookings: number
  firstFutureDate?: string
}

export async function getMasterSummary(masterId: string): Promise<MasterSummary> {
  return http(`/api/admin/sto/masters/${encodeURIComponent(masterId)}/summary`)
}

export interface HistoryEntry {
  at: string
  actor?: string
  kind: string // booking | schedule | service | employee | shop
  message: string
  subject?: string
  refId?: string
  before?: unknown
  after?: unknown
}

export async function getHistory(shopId?: string | null, limit = 200, entityId?: string): Promise<HistoryEntry[]> {
  const search = new URLSearchParams({ limit: String(limit) })
  if (shopId) search.set('shopId', shopId)
  if (entityId) search.set('entityId', entityId)
  return http(`/api/admin/sto/history?${search}`)
}
