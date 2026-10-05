// Core domain types shared across the SPORT-AVTO platform

export type ID = string

export interface Money {
  amount: number
  currency: 'RUB'
}

// ---------- Vehicles ----------

export interface Vehicle {
  id: ID
  make: string
  model: string
  generation?: string
  year: number
  engine: string
  transmission: 'MT' | 'AT' | 'CVT' | 'DCT'
  vin?: string
  plate?: string
  mileage: number
  image: string
  nextServiceKm?: number
  nextServiceDate?: string
}

// ---------- Catalog / Products ----------

export interface Category {
  id: ID
  slug: string
  title: string
  description?: string
  image: string
  icon?: string
  productCount: number
}

export type StockStatus = 'in_stock' | 'low_stock' | 'order' | 'out_of_stock'
export type Compatibility = 'compatible' | 'unknown' | 'incompatible'

export interface Product {
  id: ID
  sku: string
  title: string
  brand: string
  categorySlug: string
  images: string[]
  price: number
  oldPrice?: number
  currency: 'RUB'
  stock: StockStatus
  deliveryDays: number
  rating: number
  reviewsCount: number
  isOriginal: boolean
  compatibleVehicleIds: ID[]
  description: string
  specs: Record<string, string>
  analogSkus?: string[]
  originalSku?: string
  fitment?: { make: string; model?: string }[]
}

export interface Review {
  id: ID
  productId: ID
  author: string
  rating: number
  date: string
  text: string
}

// ---------- Cart / Orders ----------

export interface CartItem {
  productId: ID
  quantity: number
}

export type DeliveryMethod = 'pickup' | 'courier'

export interface Order {
  id: ID
  number: string
  date: string
  status: 'new' | 'processing' | 'ready' | 'shipped' | 'completed' | 'cancelled'
  items: { product: Product; quantity: number; price: number }[]
  total: number
  deliveryMethod: DeliveryMethod
  shopId?: ID
  address?: string
  paymentMethod?: 'card' | 'cash'
  paymentStatus?: 'unpaid' | 'pending' | 'paid' | 'failed'
}

// ---------- Service ----------

export interface ServiceType {
  id: ID
  slug: string
  title: string
  shortDescription: string
  description: string
  priceFrom: number
  durationMinutes: number
  includes: string[]
  benefits: string[]
  image: string
}

export interface Booking {
  id: ID
  vehicleId: ID
  serviceId: ID
  shopId: ID
  date: string
  time: string
  status: 'pending' | 'confirmed' | 'arrived' | 'in_progress' | 'no_show' | 'completed' | 'cancelled'
  contactName: string
  contactPhone: string
  comment?: string
  hasUnreadMessage?: boolean
  unreadCount?: number
}

export interface ServiceHistoryEntry {
  id: ID
  vehicleId: ID
  date: string
  shopName: string
  works: string[]
  parts: { title: string; sku: string; price: number }[]
  total: number
  documentUrl?: string
}

// ---------- Shops ----------

export interface Shop {
  id: ID
  name: string
  type: 'store' | 'service' | 'both'
  address: string
  city: string
  phone: string
  hours: string
  services: string[]
  lat: number
  lng: number
  image: string
  openTime?: string
  closeTime?: string
  // Branch-level online booking switch and how many days ahead customers may book.
  onlineBookingEnabled?: boolean
  bookingHorizonDays?: number
}

// ---------- Account / Bonuses ----------

export interface BonusTransaction {
  id: ID
  date: string
  type: 'earn' | 'spend'
  amount: number
  description: string
}

export interface User {
  id: ID
  name: string
  phone: string
  email: string
  bonusBalance: number
}

// ---------- Blog ----------

export interface Article {
  id: ID
  slug: string
  title: string
  excerpt: string
  category: string
  image: string
  date: string
  content: string
  relatedProductSkus?: string[]
  relatedServiceSlug?: string
}

// ---------- Offers ----------

export interface Offer {
  id: ID
  title: string
  description: string
  type: 'product' | 'service' | 'seasonal' | 'personal'
  discount: string
  image: string
  validUntil: string
}

// ---------- AI Assistant ----------

export interface AiMessage {
  id: ID
  role: 'user' | 'assistant'
  text: string
  timestamp: number
  attachments?: {
    kind: 'products' | 'services' | 'booking-slots' | 'order-status'
    payload: unknown
  }[]
}

// ---------- B2B ----------

export interface FleetVehicle extends Vehicle {
  companyId: ID
  totalExpenses: number
}
