import { http } from './client'
import type { Order, CartItem, DeliveryMethod } from '../types'

export async function getOrders(): Promise<Order[]> {
  return http('/api/account/orders')
}

export async function getOrder(id: string): Promise<Order> {
  return http(`/api/account/orders/${encodeURIComponent(id)}`)
}

export async function getOrderStatus(numberOrId: string): Promise<Order | null> {
  try {
    return await http(`/api/account/orders/${encodeURIComponent(numberOrId)}`)
  } catch {
    return null
  }
}

export interface CreateOrderInput {
  items: CartItem[]
  deliveryMethod: DeliveryMethod
  shopId?: string
  address?: string
  bonusesUsed?: number
  promoCode?: string
  paymentMethod?: 'card' | 'cash'
}

export async function createOrder(input: CreateOrderInput): Promise<Order> {
  return http('/api/account/orders', { method: 'POST', body: JSON.stringify(input) })
}

export async function payOrder(orderId: string, returnUrl: string): Promise<{ confirmationUrl?: string }> {
  return http(`/api/account/orders/${encodeURIComponent(orderId)}/pay`, {
    method: 'POST',
    body: JSON.stringify({ returnUrl }),
  })
}

export async function validatePromoCode(code: string): Promise<{ valid: boolean; discountPercent: number }> {
  const known: Record<string, number> = { SPORT10: 10, AVTO5: 5 }
  const percent = known[code.toUpperCase()]
  return Promise.resolve({ valid: !!percent, discountPercent: percent ?? 0 })
}
