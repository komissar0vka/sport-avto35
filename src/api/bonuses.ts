import { http } from './client'
import type { BonusTransaction } from '../types'

export async function getBonusBalance(): Promise<number> {
  const { balance } = await http<{ balance: number }>('/api/account/bonuses/balance')
  return balance
}

export async function getBonusHistory(): Promise<BonusTransaction[]> {
  return http('/api/account/bonuses/history')
}

export interface LoyaltyBonusBatch {
  accruedAt: string | null
  expiresAt: string | null
  amount: number
}

export type LoyaltyCard =
  | { linked: false }
  | { linked: true; cardNumber: string; balance: number; batches?: LoyaltyBonusBatch[]; updatedAt: string }

export async function getLoyaltyCard(): Promise<LoyaltyCard> {
  return http('/api/account/loyalty-card')
}
