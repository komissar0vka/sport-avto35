import { one } from './db.js'

export async function getSiteSettings() {
  return one('SELECT * FROM site_settings WHERE id = 1')
}
