import { describe, it, expect } from 'vitest'
import { findOilKit, planOilKit, parseVolumeLiters, familyKey } from './oilKit.js'

const SHOPS = [
  { shopId: 'sh1', name: 'Ильюшина' },
  { shopId: 'sh2', name: 'Можайского' },
  { shopId: 'sh3', name: 'Гончарная' },
]

describe('parseVolumeLiters / familyKey', () => {
  it('reads the can volume out of a real 1C-style title', () => {
    expect(parseVolumeLiters('ADDINOL GIGA LIGHT MV LL 5W-30 (синт) C3, А3/B4 1л масло моторное (12)')).toBe(1)
    expect(parseVolumeLiters('ADDINOL GIGA LIGHT MV LL 5W-30 (синт) C3, А3/B4 5л масло моторное (3)')).toBe(5)
    expect(parseVolumeLiters('CASTROL EDGE 5W-30 LL (синт) С3 60л масло моторное')).toBe(60)
  })

  it('groups different can sizes of the same line under one key, keeps different lines apart', () => {
    const k1 = familyKey('ADDINOL', 'ADDINOL GIGA LIGHT MV LL 5W-30 (синт) C3, А3/B4 1л масло моторное (12)')
    const k5 = familyKey('ADDINOL', 'ADDINOL GIGA LIGHT MV LL 5W-30 (синт) C3, А3/B4 5л масло моторное (3)')
    const other = familyKey('Castrol', 'CASTROL EDGE 5W-30 LL (синт) С3 4л масло моторное (4)')
    expect(k1).toBe(k5)
    expect(k1).not.toBe(other)
  })
})

describe('findOilKit — case 1: 5.2 L = 4 + 2', () => {
  it('picks 4L+2L over 4L+1L+1L (fewer cans wins) and over 2L+2L+1L (insufficient volume)', () => {
    const skus = [
      { productId: 'p4', unitVolumeL: 4, price: 4200, stock: 3 },
      { productId: 'p2', unitVolumeL: 2, price: 2200, stock: 3 },
      { productId: 'p1a', unitVolumeL: 1, price: 1200, stock: 1 },
      { productId: 'p1b', unitVolumeL: 1, price: 1300, stock: 1 },
    ]
    const kit = findOilKit(5.2, skus)
    expect(kit.canCount).toBe(2)
    expect(kit.totalVolumeL).toBe(6)
    expect(kit.totalPrice).toBe(6400)
    expect(kit.lines.map((l) => l.productId).sort()).toEqual(['p2', 'p4'])
  })
})

describe('findOilKit — case 2: 5.2 L = 5 + 1 (cheaper 2-can combo wins over 4+2)', () => {
  it('prefers 5L+1L=5700₽ over the also-2-can 4L+2L=6400₽', () => {
    const skus = [
      { productId: 'p4', unitVolumeL: 4, price: 4200, stock: 3 },
      { productId: 'p2', unitVolumeL: 2, price: 2200, stock: 3 },
      { productId: 'p5', unitVolumeL: 5, price: 4500, stock: 3 },
      { productId: 'p1', unitVolumeL: 1, price: 1200, stock: 3 },
    ]
    const kit = findOilKit(5.2, skus)
    expect(kit.canCount).toBe(2)
    expect(kit.totalPrice).toBe(5700)
    expect(kit.lines.map((l) => l.productId).sort()).toEqual(['p1', 'p5'])
  })
})

describe('findOilKit — case 3 / 7: insufficient stock or insufficient total volume', () => {
  it('returns null when nothing at all is in stock', () => {
    const skus = [{ productId: 'p4', unitVolumeL: 4, price: 4200, stock: 0 }]
    expect(findOilKit(5.2, skus)).toBeNull()
  })

  it('returns null when even buying every available can falls short of the requirement', () => {
    const skus = [{ productId: 'p1', unitVolumeL: 1, price: 1200, stock: 2 }] // max 2L available, need 5.2L
    expect(findOilKit(5.2, skus)).toBeNull()
  })
})

describe('findOilKit — case 6: a kit can require several different SKUs', () => {
  it('combines two different can sizes when no single size is enough alone', () => {
    const skus = [
      { productId: 'p4', unitVolumeL: 4, price: 4000, stock: 1 },
      { productId: 'p1', unitVolumeL: 1, price: 1000, stock: 3 },
    ]
    // 4L alone = 4L (short of 5L required) -> must add a 1L can
    const kit = findOilKit(5, skus)
    expect(kit.lines.length).toBe(2)
    expect(kit.totalVolumeL).toBe(5)
    expect(kit.totalPrice).toBe(5000)
  })
})

describe('findOilKit — case 8: same total volume, cheaper option wins', () => {
  it('picks the cheaper of two same-size, same-count options', () => {
    const skus = [
      { productId: 'cheap', unitVolumeL: 3, price: 900, stock: 2 },
      { productId: 'pricey', unitVolumeL: 3, price: 1000, stock: 2 },
    ]
    const kit = findOilKit(6, skus)
    expect(kit.totalPrice).toBe(1800)
    expect(kit.lines).toEqual([{ productId: 'cheap', unitVolumeL: 3, quantity: 2, unitPrice: 900 }])
  })
})

describe('planOilKit — case 4: out of stock at one shop, available at another', () => {
  it('reports canFulfill correctly per shop', () => {
    const skusWithWarehouses = [
      {
        productId: 'p4',
        unitVolumeL: 4,
        price: 4000,
        warehouseStocks: [
          { warehouseKey: 'w1', warehouseName: 'Ильюшина АВТОМАРКЕТ', shopId: 'sh1', stock: 0 },
          { warehouseKey: 'w2', warehouseName: 'Розница Гончарная', shopId: 'sh3', stock: 5 },
        ],
      },
      {
        productId: 'p1',
        unitVolumeL: 1,
        price: 1000,
        warehouseStocks: [
          { warehouseKey: 'w1', warehouseName: 'Ильюшина АВТОМАРКЕТ', shopId: 'sh1', stock: 0 },
          { warehouseKey: 'w2', warehouseName: 'Розница Гончарная', shopId: 'sh3', stock: 5 },
        ],
      },
    ]
    const plan = planOilKit(5, skusWithWarehouses, SHOPS)
    const byShop = Object.fromEntries(plan.perShopFeasibility.map((s) => [s.shopId, s.canFulfill]))
    expect(byShop.sh1).toBe(false) // Ильюшина has none of either can
    expect(byShop.sh3).toBe(true) // Гончарная has both
    expect(byShop.sh2).toBe(false) // Можайского not in this fixture at all
  })
})

describe('planOilKit — case 5: fully collectible at one shop is preferred and flagged', () => {
  it('marks the kit as single-shop-sourceable with the right pickup shop', () => {
    const skusWithWarehouses = [
      {
        productId: 'p5',
        unitVolumeL: 5,
        price: 4500,
        warehouseStocks: [{ warehouseKey: 'w1', warehouseName: 'Ильюшина АВТОМАРКЕТ', shopId: 'sh1', stock: 3 }],
      },
    ]
    const plan = planOilKit(4, skusWithWarehouses, SHOPS)
    expect(plan.kit.singleShopSourceable).toBe(true)
    expect(plan.kit.pickupShopId).toBe('sh1')
  })

  it('falls back to a cross-shop combo, clearly marked as not single-shop, when no shop alone has enough', () => {
    const skusWithWarehouses = [
      {
        productId: 'p4',
        unitVolumeL: 4,
        price: 4000,
        warehouseStocks: [
          { warehouseKey: 'w1', warehouseName: 'Ильюшина АВТОМАРКЕТ', shopId: 'sh1', stock: 1 },
          { warehouseKey: 'w3', warehouseName: 'Можайского', shopId: 'sh2', stock: 0 },
        ],
      },
      {
        productId: 'p1',
        unitVolumeL: 1,
        price: 1000,
        warehouseStocks: [
          { warehouseKey: 'w1', warehouseName: 'Ильюшина АВТОМАРКЕТ', shopId: 'sh1', stock: 0 },
          { warehouseKey: 'w3', warehouseName: 'Можайского', shopId: 'sh2', stock: 2 },
        ],
      },
    ]
    // Neither shop alone has both p4 and p1 — only the combined stock across both does.
    const plan = planOilKit(5, skusWithWarehouses, SHOPS)
    expect(plan.kit).not.toBeNull()
    expect(plan.kit.singleShopSourceable).toBe(false)
    expect(plan.kit.pickupShopId).toBeNull()
  })
})
