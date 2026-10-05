import { http } from './client'

export interface SiteSettings {
  companyName: string
  phone: string
  email?: string
  vkUrl?: string
  telegramUrl?: string
  whatsappUrl?: string
  maxUrl?: string
  yookassaEnabled?: boolean
}

export async function getSettings(): Promise<SiteSettings> {
  return http('/api/settings')
}
