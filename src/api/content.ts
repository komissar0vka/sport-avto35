import { http } from './client'
import type { Article, Offer } from '../types'

export async function getArticles(): Promise<Article[]> {
  return http('/api/articles')
}

export async function getArticle(slug: string): Promise<Article> {
  return http(`/api/articles/${encodeURIComponent(slug)}`)
}

export async function getOffers(): Promise<Offer[]> {
  return http('/api/offers')
}
