import type {
  Category,
  Product,
  Vehicle,
  ServiceType,
  Shop,
  ServiceHistoryEntry,
  BonusTransaction,
  Order,
} from '../types'

export const CATEGORIES: Category[] = [
  { id: 'c1', slug: 'parts', title: 'Запчасти', image: '/img/cat-parts.jpg', productCount: 4820 },
  { id: 'c2', slug: 'to-parts', title: 'Запчасти для ТО', image: '/img/cat-to.jpg', productCount: 1240 },
  { id: 'c3', slug: 'oils', title: 'Масла и жидкости', image: '/img/cat-oils.jpg', productCount: 860 },
  { id: 'c4', slug: 'chemistry', title: 'Автохимия', image: '/img/cat-chem.jpg', productCount: 640 },
  { id: 'c5', slug: 'accessories', title: 'Аксессуары', image: '/img/cat-acc.jpg', productCount: 980 },
  { id: 'c6', slug: 'tires', title: 'Шины', image: '/img/cat-tires.jpg', productCount: 520 },
  { id: 'c7', slug: 'batteries', title: 'Аккумуляторы', image: '/img/cat-battery.jpg', productCount: 180 },
  { id: 'c8', slug: 'electric', title: 'Автоэлектрика', image: '/img/cat-electric.jpg', productCount: 760 },
  { id: 'c9', slug: 'tools', title: 'Инструмент', image: '/img/cat-tools.jpg', productCount: 410 },
  { id: 'c10', slug: 'equipment', title: 'Оборудование', image: '/img/cat-equip.jpg', productCount: 130 },
  { id: 'c11', slug: 'sto', title: 'Товары для СТО', image: '/img/cat-sto.jpg', productCount: 220 },
]

export const VEHICLES: Vehicle[] = [
  {
    id: 'v1', make: 'KIA', model: 'Rio', generation: 'IV', year: 2018, engine: '1.6 MPI',
    transmission: 'AT', vin: 'XWEPB812BJ0012345', plate: 'А123ВС35', mileage: 78400,
    image: '/img/car-rio.jpg', nextServiceKm: 2300, nextServiceDate: '2026-09-20',
  },
  {
    id: 'v2', make: 'Toyota', model: 'Camry', generation: 'XV70', year: 2021, engine: '2.5',
    transmission: 'AT', vin: 'JTNB11HK9M3123456', plate: 'В456ОР35', mileage: 34200,
    image: '/img/car-camry.jpg', nextServiceKm: 5800, nextServiceDate: '2026-11-02',
  },
]

export const PRODUCTS: Product[] = [
  {
    id: 'p1', sku: '0986AF0123', title: 'Колодки тормозные передние', brand: 'Bosch',
    categorySlug: 'parts', images: ['/img/prod-brake-pads.jpg'], price: 3490, oldPrice: 3990,
    currency: 'RUB', stock: 'in_stock', deliveryDays: 0, rating: 4.7, reviewsCount: 128,
    isOriginal: false, compatibleVehicleIds: ['v1'],
    description: 'Комплект передних тормозных колодок повышенного ресурса с индикатором износа.',
    specs: { 'Материал': 'Керамика', 'Вес комплекта': '2.1 кг', 'Гарантия': '2 года' },
    analogSkus: ['GDB1330'], originalSku: '58101-H8A00',
  },
  {
    id: 'p2', sku: 'W712/75', title: 'Фильтр масляный', brand: 'MANN-FILTER',
    categorySlug: 'to-parts', images: ['/img/prod-oil-filter.jpg'], price: 590,
    currency: 'RUB', stock: 'in_stock', deliveryDays: 0, rating: 4.9, reviewsCount: 342,
    isOriginal: false, compatibleVehicleIds: ['v1', 'v2'],
    description: 'Оригинальный масляный фильтр для бензиновых двигателей.',
    specs: { 'Тип': 'Полнопоточный', 'Резьба': '3/4-16 UNF' },
  },
  {
    id: 'p3', sku: '5W30-C3-4L', title: 'Моторное масло 5W-30 C3', brand: 'Castrol',
    categorySlug: 'oils', images: ['/img/prod-oil.jpg'], price: 4290,
    currency: 'RUB', stock: 'in_stock', deliveryDays: 0, rating: 4.8, reviewsCount: 512,
    isOriginal: false, compatibleVehicleIds: ['v1', 'v2'],
    description: 'Синтетическое моторное масло, канистра 4 л. Соответствует допуску ACEA C3.',
    specs: { 'Вязкость': '5W-30', 'Объём': '4 л', 'Тип': 'Синтетика' },
  },
  {
    id: 'p4', sku: 'AGM-60', title: 'Аккумулятор AGM 60Ah', brand: 'Varta',
    categorySlug: 'batteries', images: ['/img/prod-battery.jpg'], price: 12990,
    currency: 'RUB', stock: 'low_stock', deliveryDays: 1, rating: 4.6, reviewsCount: 74,
    isOriginal: false, compatibleVehicleIds: ['v2'],
    description: 'Аккумуляторная батарея AGM для автомобилей с системой старт-стоп.',
    specs: { 'Ёмкость': '60 Ah', 'Пусковой ток': '680 A', 'Полярность': 'Прямая' },
  },
  {
    id: 'p5', sku: '225/45R17', title: 'Шина летняя 225/45 R17', brand: 'Michelin',
    categorySlug: 'tires', images: ['/img/prod-tire.jpg'], price: 8990,
    currency: 'RUB', stock: 'in_stock', deliveryDays: 2, rating: 4.9, reviewsCount: 210,
    isOriginal: false, compatibleVehicleIds: ['v2'],
    description: 'Летняя шина премиум-класса с отличным сцеплением на мокрой дороге.',
    specs: { 'Индекс скорости': 'W', 'Индекс нагрузки': '91', 'Сезон': 'Лето' },
  },
  {
    id: 'p6', sku: 'WB-500', title: 'Щётки стеклоочистителя, комплект', brand: 'Bosch',
    categorySlug: 'accessories', images: ['/img/prod-wipers.jpg'], price: 1690,
    currency: 'RUB', stock: 'in_stock', deliveryDays: 0, rating: 4.5, reviewsCount: 96,
    isOriginal: false, compatibleVehicleIds: ['v1'],
    description: 'Бескаркасные щётки стеклоочистителя, комплект 2 шт.',
    specs: { 'Длина': '600/475 мм', 'Тип крепления': 'Универсальный' },
  },
  {
    id: 'p7', sku: 'GDB1330', title: 'Колодки тормозные задние', brand: 'TRW',
    categorySlug: 'parts', images: ['/img/prod-brake-pads-2.jpg'], price: 2790,
    currency: 'RUB', stock: 'order', deliveryDays: 3, rating: 4.4, reviewsCount: 58,
    isOriginal: false, compatibleVehicleIds: ['v2'],
    description: 'Задние тормозные колодки, стандартный ресурс.',
    specs: { 'Материал': 'Полуметаллика' },
  },
  {
    id: 'p8', sku: 'K2-CHEM-01', title: 'Очиститель кузова', brand: 'Koch Chemie',
    categorySlug: 'chemistry', images: ['/img/prod-chem.jpg'], price: 990,
    currency: 'RUB', stock: 'in_stock', deliveryDays: 0, rating: 4.7, reviewsCount: 44,
    isOriginal: false, compatibleVehicleIds: [],
    description: 'Профессиональный очиститель кузова от битумных пятен и насекомых.',
    specs: { 'Объём': '500 мл' },
  },
]

export const SERVICES: ServiceType[] = [
  {
    id: 's1', slug: 'to', title: 'Техническое обслуживание', shortDescription: 'Плановое ТО по регламенту',
    description: 'Полное техническое обслуживание автомобиля согласно регламенту производителя: замена масла, фильтров, диагностика систем.',
    priceFrom: 3900, durationMinutes: 90,
    includes: ['Замена масла и фильтра', 'Проверка тормозной системы', 'Диагностика подвески', 'Компьютерная диагностика'],
    benefits: ['Оригинальные запчасти', 'Гарантия на работы 12 мес', 'Отчёт с фото'],
    image: '/img/service-to.jpg',
  },
  {
    id: 's2', slug: 'diagnostics', title: 'Диагностика', shortDescription: 'Компьютерная и ходовая диагностика',
    description: 'Комплексная диагностика двигателя, подвески и электроники с использованием дилерского оборудования.',
    priceFrom: 1500, durationMinutes: 45,
    includes: ['Считывание ошибок ЭБУ', 'Проверка датчиков', 'Диагностика ходовой части'],
    benefits: ['Дилерское оборудование', 'Заключение в письменном виде'],
    image: '/img/service-diag.jpg',
  },
  {
    id: 's3', slug: 'repair', title: 'Ремонт', shortDescription: 'Любая сложность ремонта',
    description: 'Ремонт двигателя, трансмиссии, ходовой части любой сложности.',
    priceFrom: 2500, durationMinutes: 120,
    includes: ['Дефектовка', 'Ремонт узлов', 'Тест-драйв после ремонта'],
    benefits: ['Гарантия на работы и запчасти', 'Только сертифицированные мастера'],
    image: '/img/service-repair.jpg',
  },
  {
    id: 's4', slug: 'tires', title: 'Шиномонтаж', shortDescription: 'Сезонная замена и балансировка',
    description: 'Шиномонтаж и балансировка колёс на современном стенде без риска повреждения дисков.',
    priceFrom: 2000, durationMinutes: 40,
    includes: ['Демонтаж/монтаж шин', 'Балансировка', 'Проверка давления'],
    benefits: ['Безопасно для литых дисков', 'Хранение шин'],
    image: '/img/service-tires.jpg',
  },
  {
    id: 's5', slug: 'alignment', title: 'Сход-развал', shortDescription: '3D стенд регулировки углов',
    description: 'Регулировка углов установки колёс на 3D-стенде экспертного класса.',
    priceFrom: 2200, durationMinutes: 60,
    includes: ['Диагностика углов', 'Регулировка', 'Протокол до/после'],
    benefits: ['3D-стенд', 'Точность до 0.01°'],
    image: '/img/service-align.jpg',
  },
  {
    id: 's6', slug: 'oil-change', title: 'Замена масла', shortDescription: 'Быстрая замена без записи',
    description: 'Экспресс-замена моторного масла и фильтра.',
    priceFrom: 900, durationMinutes: 30,
    includes: ['Слив старого масла', 'Замена фильтра', 'Заправка новым маслом'],
    benefits: ['Без предварительной записи', 'От 30 минут'],
    image: '/img/service-oil.jpg',
  },
  {
    id: 's7', slug: 'ac', title: 'Кондиционеры', shortDescription: 'Заправка и ремонт климатических систем',
    description: 'Диагностика, заправка и ремонт систем кондиционирования.',
    priceFrom: 1800, durationMinutes: 50,
    includes: ['Диагностика утечек', 'Заправка фреоном', 'Дезинфекция системы'],
    benefits: ['Фреон всех типов', 'Гарантия герметичности'],
    image: '/img/service-ac.jpg',
  },
  {
    id: 's8', slug: 'brakes', title: 'Тормозная система', shortDescription: 'Колодки, диски, суппорта',
    description: 'Обслуживание и ремонт тормозной системы: колодки, диски, суппорта, трубки.',
    priceFrom: 1500, durationMinutes: 60,
    includes: ['Замена колодок', 'Замена дисков', 'Прокачка тормозов'],
    benefits: ['Проверка на стенде', 'Гарантия 12 мес'],
    image: '/img/service-brakes.jpg',
  },
  {
    id: 's9', slug: 'suspension', title: 'Подвеска', shortDescription: 'Амортизаторы, рычаги, сайлентблоки',
    description: 'Ремонт и замена элементов подвески.',
    priceFrom: 2000, durationMinutes: 90,
    includes: ['Диагностика подвески', 'Замена элементов', 'Проверка после ремонта'],
    benefits: ['Проверка на стенде', 'Гарантия на работы'],
    image: '/img/service-suspension.jpg',
  },
  {
    id: 's10', slug: 'electric', title: 'Электрика', shortDescription: 'Диагностика и ремонт электрооборудования',
    description: 'Диагностика и ремонт электрических цепей, генератора, стартера.',
    priceFrom: 1500, durationMinutes: 60,
    includes: ['Диагностика цепей', 'Ремонт генератора/стартера', 'Проверка АКБ'],
    benefits: ['Осциллограф', 'Опытные автоэлектрики'],
    image: '/img/service-electric.jpg',
  },
  {
    id: 's11', slug: 'other', title: 'Другие работы', shortDescription: 'Любые нестандартные работы',
    description: 'Прочие работы по индивидуальному запросу.',
    priceFrom: 1000, durationMinutes: 30,
    includes: ['Консультация мастера', 'Оценка стоимости'],
    benefits: ['Индивидуальный подход'],
    image: '/img/service-other.jpg',
  },
]

export const SHOPS: Shop[] = [
  {
    id: 'sh1', name: 'Спорт-авто на Ленина', type: 'both', address: 'ул. Ленина, 45', city: 'Вологда',
    phone: '+7 (8172) 00-00-01', hours: 'Пн-Вс 8:00-21:00',
    services: ['ТО', 'Диагностика', 'Шиномонтаж', 'Магазин запчастей'],
    lat: 59.2181, lng: 39.8886, image: '/img/shop-1.jpg',
  },
  {
    id: 'sh2', name: 'Спорт-авто Северный', type: 'service', address: 'Northern highway, 12', city: 'Вологда',
    phone: '+7 (8172) 00-00-02', hours: 'Пн-Сб 8:00-20:00',
    services: ['Ремонт', 'Сход-развал', 'Кондиционеры'],
    lat: 59.2503, lng: 39.8763, image: '/img/shop-2.jpg',
  },
  {
    id: 'sh3', name: 'Спорт-авто Магазин Центр', type: 'store', address: 'пр. Победы, 3', city: 'Вологда',
    phone: '+7 (8172) 00-00-03', hours: 'Пн-Вс 9:00-20:00',
    services: ['Магазин запчастей', 'Автохимия', 'Аксессуары'],
    lat: 59.2298, lng: 39.9012, image: '/img/shop-3.jpg',
  },
]

export const SERVICE_HISTORY: ServiceHistoryEntry[] = [
  {
    id: 'h1', vehicleId: 'v1', date: '2026-03-14', shopName: 'Спорт-авто на Ленина',
    works: ['Замена масла', 'Замена фильтра'],
    parts: [{ title: 'Моторное масло 5W-30 C3', sku: '5W30-C3-4L', price: 4290 }, { title: 'Фильтр масляный', sku: 'W712/75', price: 590 }],
    total: 6380, documentUrl: '#',
  },
  {
    id: 'h2', vehicleId: 'v1', date: '2025-11-02', shopName: 'Спорт-авто Северный',
    works: ['Замена тормозных колодок'],
    parts: [{ title: 'Колодки тормозные передние', sku: '0986AF0123', price: 3490 }],
    total: 5490, documentUrl: '#',
  },
]

export const BONUS_HISTORY: BonusTransaction[] = [
  { id: 'b1', date: '2026-07-20', type: 'earn', amount: 340, description: 'Начисление за заказ №10234' },
  { id: 'b2', date: '2026-06-01', type: 'spend', amount: -500, description: 'Списание при записи на ТО' },
  { id: 'b3', date: '2026-03-14', type: 'earn', amount: 638, description: 'Начисление за услугу «Замена масла»' },
]

export const ORDERS: Order[] = [
  {
    id: 'ord1', number: '10234', date: '2026-07-20', status: 'completed',
    items: [{ product: PRODUCTS[1], quantity: 2, price: 590 }, { product: PRODUCTS[2], quantity: 1, price: 4290 }],
    total: 5470, deliveryMethod: 'pickup', shopId: 'sh1',
  },
  {
    id: 'ord2', number: '10298', date: '2026-08-05', status: 'shipped',
    items: [{ product: PRODUCTS[0], quantity: 1, price: 3490 }],
    total: 3490, deliveryMethod: 'courier', address: 'ул. Мира, 10, кв. 4',
  },
]
