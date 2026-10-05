import { http } from './client'
import type { ServiceType, Booking, ServiceHistoryEntry } from '../types'

// shopId narrows the list to what that branch offers online, with its own price/duration;
// all = include services hidden from online booking (for labelling past bookings).
export async function getServices(opts: { shopId?: string; all?: boolean } = {}): Promise<ServiceType[]> {
  const search = new URLSearchParams()
  if (opts.shopId) search.set('shopId', opts.shopId)
  if (opts.all) search.set('all', '1')
  const qs = search.toString()
  return http(`/api/services${qs ? `?${qs}` : ''}`)
}

export async function getService(slug: string): Promise<ServiceType> {
  return http(`/api/services/${encodeURIComponent(slug)}`)
}

export interface TimeSlot {
  date: string
  time: string
  available: boolean
  masterIds: string[]
}

export interface SlotsResult {
  slots: TimeSlot[]
  masters: { id: string; fullName?: string }[]
}

export async function getAvailableSlots(
  shopId: string,
  serviceId: string,
  date: string,
  masterId?: string,
): Promise<SlotsResult> {
  const search = new URLSearchParams({ shopId, date })
  if (masterId) search.set('masterId', masterId)
  return http(`/api/services/${encodeURIComponent(serviceId)}/slots?${search.toString()}`)
}

export interface CreateBookingInput {
  vehicleId: string
  serviceId: string
  shopId: string
  date: string
  time: string
  contactName: string
  contactPhone: string
  comment?: string
  masterId?: string
}

export async function createBooking(input: CreateBookingInput): Promise<Booking> {
  return http('/api/account/bookings', { method: 'POST', body: JSON.stringify(input) })
}

export async function getMyBookings(): Promise<Booking[]> {
  return http('/api/account/bookings')
}

export async function getBooking(id: string): Promise<Booking> {
  return http(`/api/account/bookings/${encodeURIComponent(id)}`)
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
  return http(`/api/account/bookings/${encodeURIComponent(bookingId)}/messages`)
}

export interface ChatAttachment {
  url: string
  type: 'image' | 'video' | 'file'
  name: string
}

export async function uploadBookingChatFile(bookingId: string, file: File): Promise<ChatAttachment> {
  const form = new FormData()
  form.append('file', file)
  return http(`/api/account/bookings/${encodeURIComponent(bookingId)}/upload`, { method: 'POST', body: form })
}

export async function sendBookingMessage(bookingId: string, body: string, attachment?: ChatAttachment): Promise<BookingMessage> {
  return http(`/api/account/bookings/${encodeURIComponent(bookingId)}/messages`, {
    method: 'POST',
    body: JSON.stringify({
      body,
      attachmentUrl: attachment?.url,
      attachmentType: attachment?.type,
      attachmentName: attachment?.name,
    }),
  })
}

export async function getServiceHistory(vehicleId?: string): Promise<ServiceHistoryEntry[]> {
  const qs = vehicleId ? `?vehicleId=${encodeURIComponent(vehicleId)}` : ''
  return http(`/api/account/service-history${qs}`)
}
