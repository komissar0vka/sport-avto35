// AI assistant orchestration layer.
// The assistant only understands intent and formats explanations — all facts
// (price, stock, slots, order status) come from the real api/* modules so the
// UI never has to trust anything the model "makes up".

import { getProducts, searchAll } from './products'
import { getOrderStatus } from './orders'
import { getServices, getAvailableSlots } from './service'
import { getMyVehicles } from './vehicles'
import type { AiMessage, Product, ServiceType } from '../types'

export interface AiReply {
  text: string
  attachments?: AiMessage['attachments']
}

const PART_KEYWORDS = ['колодк', 'фильтр', 'масло', 'аккумулятор', 'шин', 'щетк', 'запчаст']
const DIAGNOSTIC_KEYWORDS = ['вибри', 'стучит', 'скрип', 'греется', 'не заводится', 'горит лампа', 'течёт', 'течет']
const OIL_KEYWORDS = ['масло', 'какое масло', 'залить']
const SERVICE_KEYWORDS = ['запис', 'сервис', 'то ', 'диагностик', 'шиномонтаж']
const ORDER_KEYWORDS = ['заказ', 'где мой заказ', 'статус заказа']

function includesAny(text: string, keywords: string[]) {
  const t = text.toLowerCase()
  return keywords.some((k) => t.includes(k))
}

function extractOrderNumber(text: string): string | null {
  const match = text.match(/\d{4,6}/)
  return match ? match[0] : null
}

export async function askAssistant(userText: string): Promise<AiReply> {
  const text = userText.trim()

  if (includesAny(text, ORDER_KEYWORDS)) {
    const number = extractOrderNumber(text)
    if (!number) {
      return { text: 'Назовите номер заказа — например «где заказ 10234?» — и я проверю статус по системе.' }
    }
    const order = await getOrderStatus(number)
    if (!order) {
      return { text: `Не нашёл заказ №${number}. Проверьте номер в личном кабинете → «Мои заказы».` }
    }
    const statusMap: Record<string, string> = {
      new: 'оформлен и ожидает обработки',
      processing: 'собирается на складе',
      ready: 'готов к выдаче',
      shipped: 'передан в доставку',
      completed: 'выполнен',
      cancelled: 'отменён',
    }
    return {
      text: `Заказ №${order.number} от ${order.date}: ${statusMap[order.status] ?? order.status}. Сумма: ${order.total.toLocaleString('ru-RU')} ₽.`,
      attachments: [{ kind: 'order-status', payload: order }],
    }
  }

  if (includesAny(text, DIAGNOSTIC_KEYWORDS)) {
    return {
      text:
        'Похоже на неисправность, которую точно определит только диагностика — не хочу гадать и называть точную причину вслепую. ' +
        'Уточните: вибрация/шум усиливается на скорости или только при торможении? ' +
        'Вероятные причины такого симптома обычно связаны с тормозными дисками, ступичным подшипником или балансировкой колёс. ' +
        'Рекомендую записаться на диагностику ходовой части — так мастер точно найдёт причину.',
    }
  }

  if (includesAny(text, OIL_KEYWORDS)) {
    const { items } = await getProducts({ categorySlug: 'oils', sort: 'popular', pageSize: 3 })
    return {
      text: `Для вашего автомобиля обычно подходит синтетика 5W-30. Вот подходящие варианты из наличия — точную вязкость лучше сверить по сервисной книжке:`,
      attachments: [{ kind: 'products', payload: items }],
    }
  }

  if (includesAny(text, SERVICE_KEYWORDS)) {
    const services = await getServices()
    return {
      text: 'Вот доступные виды услуг. Скажите, какая нужна — подберу сервис и свободное время.',
      attachments: [{ kind: 'services', payload: services.slice(0, 4) as ServiceType[] }],
    }
  }

  if (includesAny(text, PART_KEYWORDS)) {
    const vehicles = await getMyVehicles()
    const vehicleId = vehicles[0]?.id
    const { items } = await getProducts({ query: text, vehicleId, pageSize: 5 })
    if (!items.length) {
      const fallback = await searchAll(text)
      if (fallback.products.length) {
        return {
          text: 'Нашёл похожие варианты по запросу:',
          attachments: [{ kind: 'products', payload: fallback.products.slice(0, 5) as Product[] }],
        }
      }
      return { text: 'Не нашёл точного совпадения в каталоге. Попробуйте уточнить артикул или название детали.' }
    }
    return {
      text: vehicleId
        ? `Нашёл варианты для вашего автомобиля. Показываю наличие и цену из системы:`
        : `Нашёл варианты по запросу. Выберите свой автомобиль в разделе «Мой автомобиль», чтобы я проверил совместимость точнее:`,
      attachments: [{ kind: 'products', payload: items }],
    }
  }

  return {
    text:
      'Я могу подобрать запчасти под ваш автомобиль, помочь выбрать масло, записать на сервис или проверить статус заказа. ' +
      'Опишите, что нужно — например «нужны тормозные колодки на Kia Rio 2018» или «где мой заказ 10234».',
  }
}

export async function getSlotSuggestions(shopId: string, serviceId: string, date: string) {
  return getAvailableSlots(shopId, serviceId, date)
}
