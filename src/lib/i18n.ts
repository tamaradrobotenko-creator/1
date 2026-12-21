import {
  AppLanguage,
  CarrierType,
  CatalogProduct,
  ContactMessenger,
  GemstoneType,
  MetalType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  PickupLocation,
  ProductCategory,
  StorefrontGroup,
} from '../types/jewelry';

export function formatUah(amount: number): string {
  const rounded = Math.round(Number(amount) || 0);
  const formatted = rounded
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0');
  return `${formatted} грн.`;
}

export const METAL_SHORT_NAMES: Record<AppLanguage, Record<MetalType, string>> = {
  RU: {
    YELLOW_GOLD_585: 'Позолота 18K',
    ROSE_GOLD_585: 'Позолота РО',
    WHITE_GOLD_750: 'Родий',
    SILVER_925: 'Серебро 925',
    PLATINUM_950: 'Платина',
  },
  UA: {
    YELLOW_GOLD_585: 'Позолота 18K',
    ROSE_GOLD_585: 'Позолота РО',
    WHITE_GOLD_750: 'Родій',
    SILVER_925: 'Срібло 925',
    PLATINUM_950: 'Платина',
  },
  EN: {
    YELLOW_GOLD_585: '18K Gold',
    ROSE_GOLD_585: 'Rose Gold',
    WHITE_GOLD_750: 'Rhodium',
    SILVER_925: 'Silver 925',
    PLATINUM_950: 'Platinum',
  },
};

export const CATEGORY_NAMES: Record<
  AppLanguage,
  Record<ProductCategory | 'ALL', string>
> = {
  RU: {
    ALL: 'Все',
    EARRINGS: 'Серьги',
    RINGS: 'Кольца',
    BRACELETS: 'Браслеты',
    CHAINS: 'Цепочки',
    PENDANTS: 'Кулоны',
  },
  UA: {
    ALL: 'Усі',
    EARRINGS: 'Сережки',
    RINGS: 'Каблучки',
    BRACELETS: 'Браслети',
    CHAINS: 'Ланцюжки',
    PENDANTS: 'Кулони',
  },
  EN: {
    ALL: 'All',
    EARRINGS: 'Earrings',
    RINGS: 'Rings',
    BRACELETS: 'Bracelets',
    CHAINS: 'Chains',
    PENDANTS: 'Pendants',
  },
};

export const METAL_NAMES: Record<AppLanguage, Record<MetalType, string>> = {
  RU: {
    YELLOW_GOLD_585: 'Позолота 18K',
    ROSE_GOLD_585: 'Розовая позолота 585',
    WHITE_GOLD_750: 'Родий (белое золото)',
    SILVER_925: 'Серебро 925',
    PLATINUM_950: 'Платина 950',
  },
  UA: {
    YELLOW_GOLD_585: 'Позолота 18K',
    ROSE_GOLD_585: 'Рожева позолота 585',
    WHITE_GOLD_750: 'Родій (біле золото)',
    SILVER_925: 'Срібло 925',
    PLATINUM_950: 'Платина 950',
  },
  EN: {
    YELLOW_GOLD_585: '18K Gold Plated',
    ROSE_GOLD_585: 'Rose Gold 585',
    WHITE_GOLD_750: 'Rhodium White Gold',
    SILVER_925: 'Silver 925',
    PLATINUM_950: 'Platinum 950',
  },
};

export const GEMSTONE_NAMES: Record<
  AppLanguage,
  Record<GemstoneType, string>
> = {
  RU: {
    DIAMOND: 'Белый фианит',
    EMERALD: 'Изумруд',
    SAPPHIRE: 'Сапфир',
    RUBY: 'Рубин',
    PEARL: 'Жемчуг',
    CITRINE: 'Цитрин',
    NONE: 'Без вставки',
  },
  UA: {
    DIAMOND: 'Білий фіаніт',
    EMERALD: 'Смарагд',
    SAPPHIRE: 'Сапфір',
    RUBY: 'Рубін',
    PEARL: 'Перлина',
    CITRINE: 'Цитрин',
    NONE: 'Без вставки',
  },
  EN: {
    DIAMOND: 'White CZ',
    EMERALD: 'Emerald',
    SAPPHIRE: 'Sapphire',
    RUBY: 'Ruby',
    PEARL: 'Pearl',
    CITRINE: 'Citrine',
    NONE: 'No stone',
  },
};

export const CARRIER_NAMES: Record<AppLanguage, Record<CarrierType, string>> = {
  RU: {
    NOVA_POSHTA: 'Новая Почта',
    UKRPOSHTA: 'Укрпочта',
    MEEST: 'Meest',
  },
  UA: {
    NOVA_POSHTA: 'Нова Пошта',
    UKRPOSHTA: 'Укрпошта',
    MEEST: 'Meest',
  },
  EN: {
    NOVA_POSHTA: 'Nova Poshta',
    UKRPOSHTA: 'Ukrposhta',
    MEEST: 'Meest',
  },
};

export const PICKUP_NAMES: Record<
  AppLanguage,
  Record<PickupLocation, string>
> = {
  RU: {
    KYIV_CENTER: 'Киев — Центральный бутик',
    ODESA_CENTER: 'Одесса — Центральный бутик',
    LVIV_CENTER: 'Львов — Центральный бутик',
  },
  UA: {
    KYIV_CENTER: 'Київ — Центральний бутік',
    ODESA_CENTER: 'Одеса — Центральний бутік',
    LVIV_CENTER: 'Львів — Центральний бутік',
  },
  EN: {
    KYIV_CENTER: 'Kyiv — Central Boutique',
    ODESA_CENTER: 'Odesa — Central Boutique',
    LVIV_CENTER: 'Lviv — Central Boutique',
  },
};

export const ORDER_STATUS_NAMES: Record<
  AppLanguage,
  Record<OrderStatus, string>
> = {
  RU: {
    NEW: 'Новый',
    CONFIRMED: 'Подтверждён',
    SHIPPED: 'Отправлен',
    DELIVERED: 'Доставлен',
    CANCELLED: 'Отменён',
  },
  UA: {
    NEW: 'Новий',
    CONFIRMED: 'Підтверджено',
    SHIPPED: 'Відправлено',
    DELIVERED: 'Доставлено',
    CANCELLED: 'Скасовано',
  },
  EN: {
    NEW: 'New',
    CONFIRMED: 'Confirmed',
    SHIPPED: 'Shipped',
    DELIVERED: 'Delivered',
    CANCELLED: 'Cancelled',
  },
};

export const PAYMENT_METHOD_NAMES: Record<
  AppLanguage,
  Record<PaymentMethod, string>
> = {
  RU: {
    FULL_PREPAY: 'Полная оплата (карта / IBAN)',
    COD_PREPAY: 'Наложенный платёж (аванс 150 грн)',
    PICKUP_PAY: 'Оплата при получении в бутике',
  },
  UA: {
    FULL_PREPAY: 'Повна оплата (картка / IBAN)',
    COD_PREPAY: 'Накладений платіж (аванс 150 грн)',
    PICKUP_PAY: 'Оплата при отриманні в бутіку',
  },
  EN: {
    FULL_PREPAY: 'Full prepayment (card / IBAN)',
    COD_PREPAY: 'Cash on delivery (150 UAH deposit)',
    PICKUP_PAY: 'Pay at boutique pickup',
  },
};

export const PAYMENT_STATUS_NAMES: Record<
  AppLanguage,
  Record<PaymentStatus, string>
> = {
  RU: {
    UNPAID: 'Не оплачен',
    PREPAID_PARTIAL: 'Аванс 150 грн',
    PAID: 'Оплачен',
  },
  UA: {
    UNPAID: 'Не оплачено',
    PREPAID_PARTIAL: 'Аванс 150 грн',
    PAID: 'Оплачено',
  },
  EN: {
    UNPAID: 'Unpaid',
    PREPAID_PARTIAL: '150 UAH deposit',
    PAID: 'Paid',
  },
};

export const MESSENGER_NAMES: Record<
  AppLanguage,
  Record<ContactMessenger, string>
> = {
  RU: {
    TELEGRAM: 'Telegram',
    VIBER: 'Viber',
  },
  UA: {
    TELEGRAM: 'Telegram',
    VIBER: 'Viber',
  },
  EN: {
    TELEGRAM: 'Telegram',
    VIBER: 'Viber',
  },
};

const DICTIONARY = {
  RU: {
    navAr: 'AR',
    navCatalog: 'Каталог',
    navFavorites: 'Избранное',
    navBag: 'Корзина',
    navOrders: 'Заказы',
    heroBadge: 'JEWELRY • 18K & RHODIUM',
    heroTitle: 'LoveLook',
    heroSubtitle: 'Бижутерия • AR-примерка в реальном времени',
    openArStudio: 'Открыть AR-студию',
    searchPlaceholder: 'Поиск по названию или артикулу (CW-93649-45, 93649...)',
    filterByParams: 'Поиск по параметрам',
    resetFilters: 'Сбросить',
    sortDefault: 'Популярные',
    sortNew: 'Новинки',
    sortPriceAsc: 'Сначала дешевле',
    sortPriceDesc: 'Сначала дороже',
    sortRating: 'По рейтингу',
    catalogTitle: 'Каталог',
    pricesInUah: 'Цены в гривне (грн.)',
    stockPrefix: 'Остаток:',
    pcsUnit: 'шт.',
    newArrival: 'NEW',
    bestseller: 'HIT',
    outOfStock: 'Нет в наличии',
    inStock: 'В наличии',
    tryInAr: 'Примерить в AR',
    arUnavailable: 'AR-слой недоступен',
    addToBag: 'В корзину',
    details: 'Детали',
    buy: 'Купить',
    back: 'Назад',
    selectSize: 'Размер',
    metal: 'Металл',
    gemstone: 'Вставка',
    weight: 'Вес',
    dimensions: 'Габариты',
    length: 'Длина',
    stockCount: 'Остаток',
    signInTitle: 'Вход в ювелирный бутик LoveLook',
    signInSubtitle:
      'Авторизуйтесь через Google для доступа к общему каталогу JewelryAR, избранному, корзине и истории заказов.',
    signInGoogle: 'Войти через Google',
    signOut: 'Выйти',
    adminPanel: 'Админ-панель',
    myOrders: 'Мои заказы',
    allOrders: 'Все заказы',
    cancelOrder: 'Отменить заказ',
    bagEmpty: 'Корзина пуста',
    bagEmptyHint: 'Добавьте понравившиеся украшения из каталога или AR-студии.',
    favoritesEmpty: 'В избранном пока пусто',
    favoritesEmptyHint: 'Нажимайте на сердце, чтобы сохранить украшения для сравнения.',
    catalogEmpty: 'По выбранным параметрам ничего не найдено',
    total: 'Итого',
    delivery: 'Доставка',
    carrierDelivery: 'Перевозчик',
    selfPickup: 'Самовывоз',
    fullName: 'ФИО получателя',
    phone: 'Телефон',
    city: 'Город',
    branchOrAddress: 'Отделение или адрес',
    comment: 'Комментарий к заказу',
    placeOrder: 'Оформить заказ',
    orderPlaced: 'Заказ оформлен',
    arCamera: 'Камера AR',
    arStudioModel: 'Модель',
    arUserPhoto: 'Фото',
    arOffline: 'Оффлайн',
    arAi: 'AI',
    arFit: 'Посадка',
    arSnapshot: 'Снимок',
    arCleanView: 'Чистый вид',
    arTestPack: 'Тест-пак',
    hideBottomTray: 'Скрыть панель',
    showBottomTray: 'Изделия',
    broochCategory: 'Броши',
    wearOnModel: 'На модель',
    removeFromModel: 'Снять',
    onModelLabel: 'На модели',
    modelPortrait: 'Портрет',
    modelDecollete: 'Шея и уши',
    modelHand: 'Кисть и запястье',
    lookLabel: 'Образ',
    installPwa: 'PWA',
    installIos: 'iOS',
    noFiltersForGroup: 'Для выбранной группы дополнительные фильтры не заданы.',
    selectCategoryForFilters:
      'Выберите категорию выше (Кольца, Серьги, Кулоны, Цепочки или Броши), чтобы открыть точные фильтры по параметрам.',
    recentlyTriedTitle: 'Недавно примеряли',
    clearAction: 'Очистить',
    clearSearch: 'Очистить поиск',
    sizesShortUnit: 'разм.',
    gramUnit: 'г',
    cmUnit: 'см',
    mmUnit: 'мм',
    toggleFavorite: 'В избранное',
    removeFavorite: 'Удалить из избранного',
    closeAction: 'Закрыть',
    addToBagError: 'Не удалось добавить в корзину',
    outOfStockCheckoutError: 'Товар закончился во время оформления',
    offlineCacheNotice: 'Офлайн · локальный кеш',
    pwaIosStep1Prefix: 'Нажмите',
    pwaIosShareLabel: 'Поделиться',
    pwaIosStep1Suffix: 'в панели Safari.',
    pwaIosStep2Prefix: 'Выберите',
    pwaIosHomeLabel: 'На экран «Домой»',
    pwaIosStep2Suffix: 'и подтвердите установку.',
    pwaAndroidGuidePrefix: 'Откройте меню браузера и выберите',
    pwaAndroidInstallLabel: '«Установить приложение»',
    pwaAndroidOrLabel: 'или',
    pwaAndroidAddHomeLabel: '«Добавить на главный экран»',
    pwaBannerBadge: 'Приложение',
    pwaBannerSubtitle: 'Установите на главный экран для быстрой AR-примерки',
    pwaBannerInstallCta: 'Установить',
    pwaIconPreviewHint: 'Так ярлык будет выглядеть на экране телефона',
    checkoutSignInHint:
      'Для оформления заказа войдите через Google — ваша корзина и данные доставки сохранятся автоматически.',
    signInAndOrder: 'Войти через Google для заказа',
    ordersSignInTitle: 'Мои заказы и кабинет',
    ordersSignInSubtitle:
      'Войдите через Google, чтобы сохранять историю покупок, синхронизировать корзину и пользоваться накопительной скидкой.',
    catalogPublicRuleNotice:
      'Сейчас база Firestore закрыта от гостей. Войдите через Google или разрешите чтение catalog (allow read: if true) в правилах Firebase.',
    photoGuideToggle: 'Как сфотографироваться',
    photoGuideTitle: 'Советы для точной примерки',
    photoGuideNeckTab: 'Шея и уши',
    photoGuideHandTab: 'Кисть и запястье',
    photoGuideNeckShort: 'Шея / Уши',
    photoGuideHandShort: 'Кисть',
    photoGuideNeckTip1: 'Открытая шея и ключицы — без высокого ворота и шарфа',
    photoGuideNeckTip2: 'Уберите волосы за ухо, чтобы была чётко видна мочка',
    photoGuideNeckTip3: 'Слегка поверните голову в три четверти, взгляд прямо в камеру',
    photoGuideNeckTip4: 'Хорошее ровное освещение спереди без резких теней',
    photoGuideHandTip1: 'Раскрытая расслабленная кисть, пальцы не перекрещены',
    photoGuideHandTip2: 'Запястье полностью видно в кадре (без длинных манжет)',
    photoGuideHandTip3: 'Снимайте ровно, параллельно кисти — без искажения перспективы',
    photoGuideUploadCta: 'Выбрать или снять фото',
    photoGuideRetakeCta: 'Загрузить другое фото',
    photoGuideAdjustCta: 'Подправить',
    photoGuideFooterNote:
      'Посадку можно уточнить через «Подправить», а результат сохранить снимком.',
    photoGuideExampleBtn: 'Пример',
    photoGuideExampleTitle: 'Пример удачного кадра',
    photoGuideNeckPoseCaption:
      'Слегка поверните голову, чтобы было хорошо видно ухо и шею (как на примере модели)',
    photoGuideHandPoseCaption:
      'Раскрытая кисть прямо, пальцы раздельно, видно запястье',
    photoGuideOutlineShow: 'Показать контур',
    photoGuideOutlineHide: 'Скрыть контур',
    photoGuideOutlineShowAria: 'Показать контур позы',
    photoGuideOutlineHideAria: 'Скрыть контур позы',
    photoCaptureTakeCta: 'Сделать фото',
    photoCaptureGalleryCta: 'Загрузить из галереи',
    photoCaptureGalleryShort: 'Из галереи',
    photoCaptureFlipCamera: 'Переключить камеру',
    photoCaptureShutterAria: 'Сделать снимок',
    photoCaptureTitle: 'Съёмка фото для примерки',
    photoCaptureLoading: 'Подключение камеры…',
    photoCaptureDeniedError:
      'Нет доступа к камере. Разрешите камеру в браузере или загрузите фото из галереи.',
    photoCaptureRetryCamera: 'Включить камеру',
    photoCaptureNativeCamera: 'Открыть камеру телефона',
    paymentMethodTitle: 'Способ оплаты',
    paymentFullPrepayTitle: 'Полная оплата на карту / IBAN',
    paymentFullPrepayBadge: 'Без комиссии на почте',
    paymentFullPrepayDesc:
      'Вы не переплачиваете комиссию перевозчика за перевод денег. Отправка в приоритете — реквизиты пришлём сразу после подтверждения наличия.',
    paymentCodPrepayTitle: 'Наложенный платёж (предоплата 150 грн)',
    paymentCodPrepayBadge: 'Для новых клиентов',
    paymentCodPrepayDesc:
      'Отправка наложенным платежом осуществляется после минимальной предоплаты 150 грн (страховка доставки в обе стороны при отказе). Остаток оплачивается при осмотре на почте + комиссия перевозчика.',
    paymentPickupPayTitle: 'Оплата при получении в бутике',
    paymentPickupPayBadge: 'После примерки',
    paymentPickupPayDesc:
      'Осмотрите украшение, проверьте размер и оплатите на месте картой или наличными.',
    checkoutSummaryTitle: 'Проверьте состав и размеры перед отправкой',
    checkoutSizeLabel: 'Размер / длина',
    checkoutTermsLabel:
      'Подтверждаю выбранные размеры и соглашаюсь с условиями доставки, предоплаты и обмена/возврата',
    checkoutTermsShow: 'Условия доставки и возврата',
    checkoutTermsHide: 'Скрыть условия',
    checkoutTermsRule1:
      'Отправка 1–2 рабочих дня. Для наложенного платежа новым клиентам требуется предоплата 150 грн — она вычитается из суммы заказа, а при невыкупе покрывает доставку.',
    checkoutTermsRule2:
      'Обязательно осмотрите украшение и проверьте размер при получении в отделении почты.',
    checkoutTermsRule3:
      'Обмен и возврат возможны в течение 14 дней при сохранении бирки, упаковки и отсутствии следов носки.',
    checkoutTermsError:
      'Отметьте согласие с условиями доставки и возврата, чтобы оформить заказ.',
    orderConfirmPaymentLabel: 'Способ оплаты',
    orderConfirmNextStepFull:
      'Менеджер подтвердит наличие и отправит реквизиты для полной оплаты.',
    orderConfirmNextStepCod:
      'Менеджер подтвердит наличие и отправит реквизиты на предоплату 150 грн для отправки наложенным платежом.',
    orderConfirmNextStepPickup:
      'Заказ будет ожидать вас в выбранном бутике. Оплата на месте после осмотра.',
    fitTipWarningBadge: 'Важно перед заказом',
    fitTipTitleRing: 'Как точно подобрать размер кольца',
    fitTipRingBody:
      'Измеряйте палец вечером при комнатной температуре — на холоде пальцы уже. Широкие кольца сидят плотнее: если сомневаетесь между размерами, берите на 0,5 больше.',
    fitTipRingCta: 'Таблица размеров',
    fitTipTitleChain: 'Подсказка по длине и посадке цепочки',
    fitTipChainBody:
      '35–40 см — чокер у основания шеи · 42–45 см — на уровне ключиц · 50–55 см — верх/середина груди · 60+ см — ниже декольте. Учитывайте обхват шеи и вырез одежды.',
    fitTipChainSelectedPrefix: 'Выбранная длина',
    fitTipChainZoneChoker: 'сидит плотно у основания шеи (чокер)',
    fitTipChainZoneCollar: 'ложится классически на уровне ключиц',
    fitTipChainZoneChest: 'спускается в зону верхнего/среднего декольте',
    fitTipChainZoneLong: 'удлинённая посадка ниже линии груди',
    fitTipTitleBracelet: 'Подсказка по длине браслета',
    fitTipBraceletBody:
      'Измерьте обхват запястья вплотную и прибавьте +1,5–2 см, чтобы застёжка не давила и браслет свободно двигался.',
    fitTipTitleEarring: 'Обратите внимание на размер и посадку',
    fitTipEarringBody:
      'Сверьте габариты в миллиметрах и примерьте украшение в AR — так вы заранее увидите реальный масштаб на мочке уха.',
    fitTipArCta: 'Проверить посадку в AR',
    ordersEmpty: 'Заказов пока нет',
    orderCommentPrefix: 'Комментарий:',
    orderPaymentStatusLabel: 'Оплата:',
    orderDeliveryLabel: 'Доставка:',
    orderRepeatCustomerBadge: 'Повторный клиент',
    orderFirstTimeCustomerBadge: 'Новый клиент',
    orderNonPickupBadge: 'Невыкуп на почте',
    orderNonPickupWarning:
      'В истории был невыкуп — отправляйте только по полной предоплате',
    orderMarkNonPickup: 'Отметить невыкуп',
    orderUnmarkNonPickup: 'Снять невыкуп',
    orderStatusUpdated: 'Статус заказа обновлён',
    orderPaymentUpdated: 'Статус оплаты обновлён',
    orderNonPickupUpdated: 'Отметка невыкупа обновлена',
    orderCancelledNotice: 'Заказ отменён',
    ordersCountShort: 'зак.',
    ordersFilterAll: 'Все',
    ordersFilterUnpaid: 'Не оплачены',
    ordersFilterNonPickup: 'Невыкупы',
    ordersFilterRepeat: 'Повторные',
    ordersSearchPlaceholder: 'Поиск по номеру, ФИО или телефону...',
    orderDateLocale: 'ru-RU',
    guestCheckoutBadge: 'Без регистрации и пароля',
    guestCheckoutNote:
      'Просто укажите контакты и доставку — статус заказа можно отслеживать по телефону или ссылке.',
    messengerSectionTitle: 'Мессенджер для связи и уведомлений',
    messengerSectionHint:
      'Пришлём подтверждение наличия, реквизиты и номер ТТН доставки в выбранный мессенджер.',
    messengerTelegramSubtitle: 'Бот статуса и ТТН',
    messengerViberSubtitle: 'Чат с менеджером',
    messengerTelegramHandlePlaceholder:
      '@username в Telegram (необязательно, можно по номеру выше)',
    messengerViberHandlePlaceholder:
      'Номер в Viber (если отличается от указанного выше)',
    orderConfirmMessengerLabel: 'Мессенджер связи',
    orderConfirmAccessCodeLabel: 'Код отслеживания',
    orderConfirmAccessCodeHint:
      'Сохраните код или ссылку — с их помощью можно в любой момент проверить статус заказа без входа.',
    openTelegramBotCta: 'Открыть Telegram-бот по заказу',
    openViberChatCta: 'Открыть чат в Viber',
    copyOrderLinkCta: 'Скопировать ссылку заказа',
    orderLinkCopied: 'Ссылка заказа скопирована',
    copyOrderMessageCta: 'Скопировать текст для чата',
    orderMessageCopied: 'Текст скопирован',
    guestOrdersTitle: 'Мои заказы и статус доставки',
    guestOrdersSubtitle:
      'Отслеживайте заказы без регистрации — по телефону и номеру/коду или по прямой ссылке.',
    guestOrdersDeviceTitle: 'Ваши заказы на этом устройстве',
    guestOrdersSyncBtn: 'Обновить статусы',
    guestOrdersLookupTitle: 'Найти заказы с другого устройства',
    guestOrdersLookupTabPhone: 'По телефону и коду',
    guestOrdersLookupTabLink: 'По номеру / ссылке',
    guestOrdersPhonePlaceholder: 'Телефон (+380 67 123 45 67)',
    guestOrdersProofPlaceholder: 'Номер заказа или 6-значный код (напр. K7M4XP)',
    guestOrdersLinkInputPlaceholder:
      'Вставьте ссылку заказа или введите номер заказа',
    guestOrdersCodeOnlyPlaceholder: 'Код отслеживания (напр. K7M4XP)',
    guestOrdersFindBtn: 'Показать заказы',
    guestOrdersSearching: 'Ищем заказы…',
    guestOrdersPhoneHint:
      'Введите номер телефона и любой ваш номер заказа (или код отслеживания), чтобы открыть всю историю покупок.',
    guestOrdersLinkHint:
      'Вставьте прямую ссылку заказа или укажите номер заказа и код отслеживания с экрана подтверждения.',
    guestOrdersNotFound:
      'Заказы не найдены. Проверьте телефон, номер заказа и код отслеживания.',
    guestOrdersUnlockedBanner:
      'История покупок найдена по проверенному номеру телефона.',
    guestOrdersLinkBanner: 'Заказ открыт по прямой ссылке.',
    guestOrdersClearLookup: 'Скрыть результат поиска',
    guestOrdersGoogleToggle: 'Вход через Google',
    guestOrdersGoogleToggleSubtitle:
      'Для сохранения истории покупок и накопительной скидки',
    orderMessengerLabel: 'Связь:',
    orderTrackingCodeShort: 'Код:',
    orderStepNew: 'Принят',
    orderStepConfirmed: 'Подтверждён',
    orderStepShipped: 'Отправлен',
    orderStepDelivered: 'Доставлен',
    manageStoreStudio: 'Управление магазином',
    manageProductsStudio: 'Управление товарами',
    roleAdminBadge: 'Администратор',
    roleManagerBadge: 'Контент-менеджер',
    staffRolesTab: 'Роли и доступ',
    studioAccessRestrictedTitle: 'Доступ ограничен',
    studioAccessRestrictedHint:
      'У этого аккаунта нет прав на управление каталогом. Вернитесь в магазин или войдите под рабочим аккаунтом.',
    studioBackToShop: 'В LoveLook',
    panelPasswordTitle: 'Подтверждение входа',
    panelPasswordSubtitle:
      'Введите пароль панели управления для продолжения работы в текущей сессии.',
    panelPasswordPlaceholder: 'Пароль или PIN-код',
    panelPasswordSubmit: 'Войти',
    panelPasswordChecking: 'Проверка…',
    panelPasswordCancel: 'Отмена',
    panelPasswordShowAria: 'Показать пароль',
    panelPasswordHideAria: 'Скрыть пароль',
    panelPasswordInvalid: 'Неверный пароль. Проверьте ввод и попробуйте снова.',
    panelPasswordRateLimited:
      'Слишком много неверных попыток. Подождите немного и попробуйте снова.',
    panelPasswordNotConfigured:
      'Вход по паролю пока не настроен. Обратитесь к владельцу магазина.',
    panelPasswordNetworkError:
      'Не удалось проверить пароль. Проверьте подключение и повторите попытку.',
  },
  UA: {
    navAr: 'AR',
    navCatalog: 'Каталог',
    navFavorites: 'Обране',
    navBag: 'Кошик',
    navOrders: 'Замовлення',
    heroBadge: 'JEWELRY • 18K & RHODIUM',
    heroTitle: 'LoveLook',
    heroSubtitle: 'Біжутерія • AR-примірка в реальному часі',
    openArStudio: 'Відкрити AR-студію',
    searchPlaceholder: 'Пошук за назвою або артикулом (CW-93649-45, 93649...)',
    filterByParams: 'Пошук за параметрами',
    resetFilters: 'Скинути',
    sortDefault: 'Популярні',
    sortNew: 'Новинки',
    sortPriceAsc: 'Спочатку дешевші',
    sortPriceDesc: 'Спочатку дорожчі',
    sortRating: 'За рейтингом',
    catalogTitle: 'Каталог',
    pricesInUah: 'Ціни у гривні (грн.)',
    stockPrefix: 'Залишок:',
    pcsUnit: 'шт.',
    newArrival: 'NEW',
    bestseller: 'HIT',
    outOfStock: 'Немає в наявності',
    inStock: 'В наявності',
    tryInAr: 'Приміряти в AR',
    arUnavailable: 'AR-шар недоступний',
    addToBag: 'У кошик',
    details: 'Деталі',
    buy: 'Купити',
    back: 'Назад',
    selectSize: 'Розмір',
    metal: 'Метал',
    gemstone: 'Вставка',
    weight: 'Вага',
    dimensions: 'Габарити',
    length: 'Довжина',
    stockCount: 'Залишок',
    signInTitle: 'Вхід до ювелірного бутіку LoveLook',
    signInSubtitle:
      'Увійдіть через Google для доступу до спільного каталогу JewelryAR, обраного, кошика та історії замовлень.',
    signInGoogle: 'Увійти через Google',
    signOut: 'Вийти',
    adminPanel: 'Адмін-панель',
    myOrders: 'Мої замовлення',
    allOrders: 'Усі замовлення',
    cancelOrder: 'Скасувати замовлення',
    bagEmpty: 'Кошик порожній',
    bagEmptyHint: 'Додайте прикраси з каталогу або AR-студії.',
    favoritesEmpty: 'В обраному поки порожньо',
    favoritesEmptyHint: 'Натискайте на серце, щоб зберегти прикраси.',
    catalogEmpty: 'За обраними параметрами нічого не знайдено',
    total: 'Разом',
    delivery: 'Доставка',
    carrierDelivery: 'Перевізник',
    selfPickup: 'Самовивіз',
    fullName: 'ПІБ отримувача',
    phone: 'Телефон',
    city: 'Місто',
    branchOrAddress: 'Відділення або адреса',
    comment: 'Коментар до замовлення',
    placeOrder: 'Оформити замовлення',
    orderPlaced: 'Замовлення оформлено',
    arCamera: 'Камера AR',
    arStudioModel: 'Модель',
    arUserPhoto: 'Фото',
    arOffline: 'Офлайн',
    arAi: 'AI',
    arFit: 'Посадка',
    arSnapshot: 'Знімок',
    arCleanView: 'Чистий вигляд',
    arTestPack: 'Тест-пак',
    hideBottomTray: 'Сховати панель',
    showBottomTray: 'Вироби',
    broochCategory: 'Брошки',
    wearOnModel: 'На модель',
    removeFromModel: 'Зняти',
    onModelLabel: 'На моделі',
    modelPortrait: 'Портрет',
    modelDecollete: 'Шия та вуха',
    modelHand: 'Кисть і зап’ястя',
    lookLabel: 'Образ',
    installPwa: 'PWA',
    installIos: 'iOS',
    noFiltersForGroup: 'Для обраної групи додаткові фільтри не налаштовані.',
    selectCategoryForFilters:
      'Оберіть категорію вище (Каблучки, Сережки, Кулони, Ланцюжки або Брошки), щоб відкрити точні фільтри за параметрами.',
    recentlyTriedTitle: 'Нещодавно приміряли',
    clearAction: 'Очистити',
    clearSearch: 'Очистити пошук',
    sizesShortUnit: 'розм.',
    gramUnit: 'г',
    cmUnit: 'см',
    mmUnit: 'мм',
    toggleFavorite: 'В обране',
    removeFavorite: 'Видалити з обраного',
    closeAction: 'Закрити',
    addToBagError: 'Не вдалося додати до кошика',
    outOfStockCheckoutError: 'Товар закінчився під час оформлення',
    offlineCacheNotice: 'Офлайн · локальний кеш',
    pwaIosStep1Prefix: 'Натисніть',
    pwaIosShareLabel: 'Поділитися',
    pwaIosStep1Suffix: 'у панелі Safari.',
    pwaIosStep2Prefix: 'Оберіть',
    pwaIosHomeLabel: 'На початковий екран',
    pwaIosStep2Suffix: 'та підтвердьте встановлення.',
    pwaAndroidGuidePrefix: 'Відкрийте меню браузера та оберіть',
    pwaAndroidInstallLabel: '«Встановити застосунок»',
    pwaAndroidOrLabel: 'або',
    pwaAndroidAddHomeLabel: '«Додати на головний екран»',
    pwaBannerBadge: 'Додаток',
    pwaBannerSubtitle: 'Встановіть на головний екран для швидкої AR-примірки',
    pwaBannerInstallCta: 'Встановити',
    pwaIconPreviewHint: 'Так ярлик виглядатиме на екрані телефона',
    checkoutSignInHint:
      'Для оформлення замовлення увійдіть через Google — ваш кошик і дані доставки збережуться автоматично.',
    signInAndOrder: 'Увійти через Google для замовлення',
    ordersSignInTitle: 'Мої замовлення та кабінет',
    ordersSignInSubtitle:
      'Увійдіть через Google, щоб зберігати історію покупок, синхронізувати кошик і користуватися накопичувальною знижкою.',
    catalogPublicRuleNotice:
      'Зараз база Firestore закрита для гостей. Увійдіть через Google або дозвольте читання catalog (allow read: if true) у правилах Firebase.',
    photoGuideToggle: 'Як сфотографуватися',
    photoGuideTitle: 'Поради для точної примірки',
    photoGuideNeckTab: 'Шия та вуха',
    photoGuideHandTab: 'Кисть і зап’ястя',
    photoGuideNeckShort: 'Шия / Вуха',
    photoGuideHandShort: 'Кисть',
    photoGuideNeckTip1: 'Відкрита шия та ключиці — без високого коміра й шарфа',
    photoGuideNeckTip2: 'Приберіть волосся за вухо, щоб було чітко видно мочку',
    photoGuideNeckTip3: 'Злегка поверніть голову в три чверті, погляд прямо в камеру',
    photoGuideNeckTip4: 'Гарне рівне освітлення спереду без різких тіней',
    photoGuideHandTip1: 'Розкрита розслаблена кисть, пальці не перехрещені',
    photoGuideHandTip2: 'Зап’ястя повністю видно в кадрі (без довгих манжетів)',
    photoGuideHandTip3: 'Знімайте рівно, паралельно кисті — без спотворення перспективи',
    photoGuideUploadCta: 'Обрати або зняти фото',
    photoGuideRetakeCta: 'Завантажити інше фото',
    photoGuideAdjustCta: 'Підправити',
    photoGuideFooterNote:
      'Посадку можна уточнити через «Підправити», а результат зберегти знімком.',
    photoGuideExampleBtn: 'Приклад',
    photoGuideExampleTitle: 'Приклад вдалого кадру',
    photoGuideNeckPoseCaption:
      'Злегка поверніть голову, щоб було добре видно вухо та шию (як на прикладі моделі)',
    photoGuideHandPoseCaption:
      'Розкрита кисть прямо, пальці окремо, видно зап’ястя',
    photoGuideOutlineShow: 'Показати контур',
    photoGuideOutlineHide: 'Сховати контур',
    photoGuideOutlineShowAria: 'Показати контур пози',
    photoGuideOutlineHideAria: 'Сховати контур пози',
    photoCaptureTakeCta: 'Зробити фото',
    photoCaptureGalleryCta: 'Завантажити з галереї',
    photoCaptureGalleryShort: 'З галереї',
    photoCaptureFlipCamera: 'Перемкнути камеру',
    photoCaptureShutterAria: 'Зробити знімок',
    photoCaptureTitle: 'Зйомка фото для примірки',
    photoCaptureLoading: 'Підключення камери…',
    photoCaptureDeniedError:
      'Немає доступу до камери. Дозвольте камеру в браузері або завантажте фото з галереї.',
    photoCaptureRetryCamera: 'Увімкнути камеру',
    photoCaptureNativeCamera: 'Відкрити камеру телефону',
    paymentMethodTitle: 'Спосіб оплати',
    paymentFullPrepayTitle: 'Повна оплата на картку / IBAN',
    paymentFullPrepayBadge: 'Без комісії на пошті',
    paymentFullPrepayDesc:
      'Ви не переплачуєте комісію перевізника за переказ коштів. Відправлення у пріоритеті — реквізити надішлемо одразу після підтвердження наявності.',
    paymentCodPrepayTitle: 'Накладений платіж (передоплата 150 грн)',
    paymentCodPrepayBadge: 'Для нових клієнтів',
    paymentCodPrepayDesc:
      'Відправка накладеним платежем здійснюється після мінімальної передоплати 150 грн (страховка доставки в обидва боки у разі відмови). Залишок сплачується після огляду на пошті + комісія перевізника.',
    paymentPickupPayTitle: 'Оплата при отриманні в бутіку',
    paymentPickupPayBadge: 'Після примірки',
    paymentPickupPayDesc:
      'Огляньте прикрасу, перевірте розмір і сплатіть на місці карткою або готівкою.',
    checkoutSummaryTitle: 'Перевірте склад і розміри перед відправкою',
    checkoutSizeLabel: 'Розмір / довжина',
    checkoutTermsLabel:
      'Підтверджую обрані розміри та погоджуюсь з умовами доставки, передоплати й обміну/повернення',
    checkoutTermsShow: 'Умови доставки та повернення',
    checkoutTermsHide: 'Сховати умови',
    checkoutTermsRule1:
      'Відправка 1–2 робочі дні. Для накладеного платежу новим клієнтам потрібна передоплата 150 грн — вона віднімається від суми замовлення, а при невикупі покриває доставку.',
    checkoutTermsRule2:
      'Обов’язково огляньте прикрасу та перевірте розмір під час отримання у відділенні пошти.',
    checkoutTermsRule3:
      'Обмін і повернення можливі протягом 14 днів за збереження бирки, пакування та відсутності слідів носіння.',
    checkoutTermsError:
      'Позначте згоду з умовами доставки та повернення, щоб оформити замовлення.',
    orderConfirmPaymentLabel: 'Спосіб оплати',
    orderConfirmNextStepFull:
      'Менеджер підтвердить наявність і надішле реквізити для повної оплати.',
    orderConfirmNextStepCod:
      'Менеджер підтвердить наявність і надішле реквізити на передоплату 150 грн для відправки накладеним платежем.',
    orderConfirmNextStepPickup:
      'Замовлення чекатиме на вас в обраному бутіку. Оплата на місці після огляду.',
    fitTipWarningBadge: 'Важливо перед замовленням',
    fitTipTitleRing: 'Як точно підібрати розмір каблучки',
    fitTipRingBody:
      'Вимірюйте палець увечері за кімнатної температури — на холоді пальці вужчі. Широкі каблучки сідають щільніше: якщо вагаєтесь між розмірами, обирайте на 0,5 більше.',
    fitTipRingCta: 'Таблиця розмірів',
    fitTipTitleChain: 'Підказка щодо довжини та посадки ланцюжка',
    fitTipChainBody:
      '35–40 см — чокер біля основи шиї · 42–45 см — на рівні ключиць · 50–55 см — верх/середина грудей · 60+ см — нижче декольте. Враховуйте обхват шиї та виріз одягу.',
    fitTipChainSelectedPrefix: 'Обрана довжина',
    fitTipChainZoneChoker: 'сідає щільно біля основи шиї (чокер)',
    fitTipChainZoneCollar: 'лягає класично на рівні ключиць',
    fitTipChainZoneChest: 'спускається в зону верхнього/середнього декольте',
    fitTipChainZoneLong: 'подовжена посадка нижче лінії грудей',
    fitTipTitleBracelet: 'Підказка щодо довжини браслета',
    fitTipBraceletBody:
      'Виміряйте обхват зап’ястя впритул і додайте +1,5–2 см, щоб застібка не тиснула й браслет вільно рухався.',
    fitTipTitleEarring: 'Зверніть увагу на розмір і посадку',
    fitTipEarringBody:
      'Звірте габарити в міліметрах і приміряйте прикрасу в AR — так ви заздалегідь побачите реальний масштаб на мочці вуха.',
    fitTipArCta: 'Перевірити посадку в AR',
    ordersEmpty: 'Замовлень поки немає',
    orderCommentPrefix: 'Коментар:',
    orderPaymentStatusLabel: 'Оплата:',
    orderDeliveryLabel: 'Доставка:',
    orderRepeatCustomerBadge: 'Повторний клієнт',
    orderFirstTimeCustomerBadge: 'Новий клієнт',
    orderNonPickupBadge: 'Невикуп на пошті',
    orderNonPickupWarning:
      'В історії був невикуп — відправляйте лише за повною передоплатою',
    orderMarkNonPickup: 'Позначити невикуп',
    orderUnmarkNonPickup: 'Зняти невикуп',
    orderStatusUpdated: 'Статус замовлення оновлено',
    orderPaymentUpdated: 'Статус оплати оновлено',
    orderNonPickupUpdated: 'Позначку невикупу оновлено',
    orderCancelledNotice: 'Замовлення скасовано',
    ordersCountShort: 'зам.',
    ordersFilterAll: 'Усі',
    ordersFilterUnpaid: 'Не оплачені',
    ordersFilterNonPickup: 'Невикупи',
    ordersFilterRepeat: 'Повторні',
    ordersSearchPlaceholder: 'Пошук за номером, ПІБ або телефоном...',
    orderDateLocale: 'uk-UA',
    guestCheckoutBadge: 'Без реєстрації та пароля',
    guestCheckoutNote:
      'Просто вкажіть контакти й доставку — статус замовлення можна відстежувати за телефоном або посиланням.',
    messengerSectionTitle: 'Месенджер для зв’язку та сповіщень',
    messengerSectionHint:
      'Надішлемо підтвердження наявності, реквізити та номер ТТН доставки в обраний месенджер.',
    messengerTelegramSubtitle: 'Бот статусу та ТТН',
    messengerViberSubtitle: 'Чат із менеджером',
    messengerTelegramHandlePlaceholder:
      '@username у Telegram (необов’язково, можна за номером вище)',
    messengerViberHandlePlaceholder:
      'Номер у Viber (якщо відрізняється від вказаного вище)',
    orderConfirmMessengerLabel: 'Месенджер зв’язку',
    orderConfirmAccessCodeLabel: 'Код відстеження',
    orderConfirmAccessCodeHint:
      'Збережіть код або посилання — з ними можна будь-коли перевірити статус замовлення без входу.',
    openTelegramBotCta: 'Відкрити Telegram-бот по замовленню',
    openViberChatCta: 'Відкрити чат у Viber',
    copyOrderLinkCta: 'Скопіювати посилання замовлення',
    orderLinkCopied: 'Посилання замовлення скопійовано',
    copyOrderMessageCta: 'Скопіювати текст для чату',
    orderMessageCopied: 'Текст скопійовано',
    guestOrdersTitle: 'Мої замовлення та статус доставки',
    guestOrdersSubtitle:
      'Відстежуйте замовлення без реєстрації — за телефоном і номером/кодом або за прямим посиланням.',
    guestOrdersDeviceTitle: 'Ваші замовлення на цьому пристрої',
    guestOrdersSyncBtn: 'Оновити статуси',
    guestOrdersLookupTitle: 'Знайти замовлення з іншого пристрою',
    guestOrdersLookupTabPhone: 'За телефоном і кодом',
    guestOrdersLookupTabLink: 'За номером / посиланням',
    guestOrdersPhonePlaceholder: 'Телефон (+380 67 123 45 67)',
    guestOrdersProofPlaceholder: 'Номер замовлення або 6-значний код (напр. K7M4XP)',
    guestOrdersLinkInputPlaceholder:
      'Вставте посилання замовлення або введіть номер замовлення',
    guestOrdersCodeOnlyPlaceholder: 'Код відстеження (напр. K7M4XP)',
    guestOrdersFindBtn: 'Показати замовлення',
    guestOrdersSearching: 'Шукаємо замовлення…',
    guestOrdersPhoneHint:
      'Введіть номер телефону та будь-який ваш номер замовлення (або код відстеження), щоб відкрити всю історію покупок.',
    guestOrdersLinkHint:
      'Вставте пряме посилання замовлення або вкажіть номер замовлення та код відстеження з екрана підтвердження.',
    guestOrdersNotFound:
      'Замовлення не знайдено. Перевірте телефон, номер замовлення та код відстеження.',
    guestOrdersUnlockedBanner:
      'Історію покупок знайдено за підтвердженим номером телефону.',
    guestOrdersLinkBanner: 'Замовлення відкрито за прямим посиланням.',
    guestOrdersClearLookup: 'Сховати результат пошуку',
    guestOrdersGoogleToggle: 'Вхід через Google',
    guestOrdersGoogleToggleSubtitle:
      'Для збереження історії покупок та накопичувальної знижки',
    orderMessengerLabel: 'Зв’язок:',
    orderTrackingCodeShort: 'Код:',
    orderStepNew: 'Прийнято',
    orderStepConfirmed: 'Підтверджено',
    orderStepShipped: 'Відправлено',
    orderStepDelivered: 'Доставлено',
    manageStoreStudio: 'Управління магазином',
    manageProductsStudio: 'Управління товарами',
    roleAdminBadge: 'Адміністратор',
    roleManagerBadge: 'Контент-менеджер',
    staffRolesTab: 'Ролі та доступ',
    studioAccessRestrictedTitle: 'Доступ обмежено',
    studioAccessRestrictedHint:
      'У цього акаунта немає прав на управління каталогом. Поверніться до магазину або увійдіть під робочим акаунтом.',
    studioBackToShop: 'До LoveLook',
    panelPasswordTitle: 'Підтвердження входу',
    panelPasswordSubtitle:
      'Введіть пароль панелі керування для продовження роботи в поточній сесії.',
    panelPasswordPlaceholder: 'Пароль або PIN-код',
    panelPasswordSubmit: 'Увійти',
    panelPasswordChecking: 'Перевірка…',
    panelPasswordCancel: 'Скасувати',
    panelPasswordShowAria: 'Показати пароль',
    panelPasswordHideAria: 'Сховати пароль',
    panelPasswordInvalid: 'Невірний пароль. Перевірте введення та спробуйте ще раз.',
    panelPasswordRateLimited:
      'Забагато невірних спроб. Зачекайте трохи та спробуйте ще раз.',
    panelPasswordNotConfigured:
      'Вхід за паролем ще не налаштовано. Зверніться до власника магазину.',
    panelPasswordNetworkError:
      'Не вдалося перевірити пароль. Перевірте з’єднання та спробуйте ще раз.',
  },
  EN: {
    navAr: 'AR',
    navCatalog: 'Catalog',
    navFavorites: 'Favorites',
    navBag: 'Bag',
    navOrders: 'Orders',
    heroBadge: 'JEWELRY • 18K & RHODIUM',
    heroTitle: 'LoveLook',
    heroSubtitle: 'Jewelry • Real-time AR Try-On',
    openArStudio: 'Open AR Studio',
    searchPlaceholder: 'Search by name or SKU (CW-93649-45, 93649...)',
    filterByParams: 'Filter by parameters',
    resetFilters: 'Reset',
    sortDefault: 'Popular',
    sortNew: 'New',
    sortPriceAsc: 'Price: Low',
    sortPriceDesc: 'Price: High',
    sortRating: 'Top Rated',
    catalogTitle: 'Catalog',
    pricesInUah: 'Prices in UAH (грн.)',
    stockPrefix: 'In stock:',
    pcsUnit: 'pcs.',
    newArrival: 'NEW',
    bestseller: 'HIT',
    outOfStock: 'Out of stock',
    inStock: 'In stock',
    tryInAr: 'Try in AR',
    arUnavailable: 'AR layer unavailable',
    addToBag: 'Add to Bag',
    details: 'Details',
    buy: 'Buy',
    back: 'Back',
    selectSize: 'Size',
    metal: 'Metal',
    gemstone: 'Stone',
    weight: 'Weight',
    dimensions: 'Dimensions',
    length: 'Length',
    stockCount: 'In stock',
    signInTitle: 'Sign in to LoveLook Boutique',
    signInSubtitle:
      'Sign in with Google to access the shared JewelryAR catalog, favorites, shopping bag, and orders.',
    signInGoogle: 'Sign in with Google',
    signOut: 'Sign out',
    adminPanel: 'Admin Panel',
    myOrders: 'My Orders',
    allOrders: 'All Orders',
    cancelOrder: 'Cancel order',
    bagEmpty: 'Your bag is empty',
    bagEmptyHint: 'Add jewelry from the catalog or AR Studio to place an order.',
    favoritesEmpty: 'No favorites yet',
    favoritesEmptyHint: 'Tap the heart on any piece to save it here.',
    catalogEmpty: 'No pieces match the selected filters',
    total: 'Total',
    delivery: 'Delivery',
    carrierDelivery: 'Carrier',
    selfPickup: 'Self-pickup',
    fullName: 'Full name',
    phone: 'Phone',
    city: 'City',
    branchOrAddress: 'Branch or address',
    comment: 'Order comment',
    placeOrder: 'Place Order',
    orderPlaced: 'Order placed',
    arCamera: 'AR Camera',
    arStudioModel: 'Model',
    arUserPhoto: 'Photo',
    arOffline: 'Offline',
    arAi: 'AI',
    arFit: 'Fit',
    arSnapshot: 'Snapshot',
    arCleanView: 'Clean View',
    arTestPack: 'Test Pack',
    hideBottomTray: 'Hide panel',
    showBottomTray: 'Jewelry',
    broochCategory: 'Brooches',
    wearOnModel: 'Wear',
    removeFromModel: 'Remove',
    onModelLabel: 'On model',
    modelPortrait: 'Portrait',
    modelDecollete: 'Neck & Ears',
    modelHand: 'Hand & Wrist',
    lookLabel: 'Look',
    installPwa: 'PWA',
    installIos: 'iOS',
    noFiltersForGroup: 'No parameter filters configured for this group.',
    selectCategoryForFilters:
      'Select a category above (Rings, Earrings, Pendants, Chains, or Brooches) to open exact parameter filters.',
    recentlyTriedTitle: 'Recently tried',
    clearAction: 'Clear',
    clearSearch: 'Clear search',
    sizesShortUnit: 'sizes',
    gramUnit: 'g',
    cmUnit: 'cm',
    mmUnit: 'mm',
    toggleFavorite: 'Favorite',
    removeFavorite: 'Remove favorite',
    closeAction: 'Close',
    addToBagError: 'Failed to add to bag',
    outOfStockCheckoutError: 'Item went out of stock during checkout',
    offlineCacheNotice: 'Offline · local cache',
    pwaIosStep1Prefix: 'Tap',
    pwaIosShareLabel: 'Share',
    pwaIosStep1Suffix: 'in the Safari toolbar.',
    pwaIosStep2Prefix: 'Select',
    pwaIosHomeLabel: 'Add to Home Screen',
    pwaIosStep2Suffix: 'and confirm installation.',
    pwaAndroidGuidePrefix: 'Open your browser menu and select',
    pwaAndroidInstallLabel: '"Install app"',
    pwaAndroidOrLabel: 'or',
    pwaAndroidAddHomeLabel: '"Add to Home screen"',
    pwaBannerBadge: 'App',
    pwaBannerSubtitle: 'Add to your home screen for instant AR try-on',
    pwaBannerInstallCta: 'Install',
    pwaIconPreviewHint: 'How the app icon appears on your home screen',
    checkoutSignInHint:
      'Sign in with Google to place your order — your bag and delivery details will be preserved.',
    signInAndOrder: 'Sign in with Google to Order',
    ordersSignInTitle: 'My Orders & Account',
    ordersSignInSubtitle:
      'Sign in with Google to save your purchase history, sync your bag, and unlock your loyalty discount.',
    catalogPublicRuleNotice:
      'Firestore rules currently restrict guest reads on catalog. Sign in with Google or set allow read: if true on catalog in Firebase Rules.',
    photoGuideToggle: 'Photo tips',
    photoGuideTitle: 'Tips for accurate try-on',
    photoGuideNeckTab: 'Neck & Ears',
    photoGuideHandTab: 'Hand & Wrist',
    photoGuideNeckShort: 'Neck / Ears',
    photoGuideHandShort: 'Hand',
    photoGuideNeckTip1: 'Keep neck and collarbones open without high collars or scarves',
    photoGuideNeckTip2: 'Tuck hair behind your ear so the earlobe stays clearly visible',
    photoGuideNeckTip3: 'Turn your head slightly in three-quarter view while looking at the camera',
    photoGuideNeckTip4: 'Good even front lighting without harsh shadows',
    photoGuideHandTip1: 'Relaxed open hand with fingers separated and uncrossed',
    photoGuideHandTip2: 'Keep your wrist fully visible in the frame without long cuffs',
    photoGuideHandTip3: 'Hold camera parallel to your hand to avoid perspective distortion',
    photoGuideUploadCta: 'Choose or take photo',
    photoGuideRetakeCta: 'Upload another photo',
    photoGuideAdjustCta: 'Adjust',
    photoGuideFooterNote:
      'Fine-tune placement via Adjust anytime and save your look with Snapshot.',
    photoGuideExampleBtn: 'Example',
    photoGuideExampleTitle: 'Ideal pose example',
    photoGuideNeckPoseCaption:
      'Turn your head slightly so your ear and neck are clearly visible (just like the model example)',
    photoGuideHandPoseCaption:
      'Open hand straight up, separated fingers & visible wrist',
    photoGuideOutlineShow: 'Show outline',
    photoGuideOutlineHide: 'Hide outline',
    photoGuideOutlineShowAria: 'Show pose outline',
    photoGuideOutlineHideAria: 'Hide pose outline',
    photoCaptureTakeCta: 'Take photo',
    photoCaptureGalleryCta: 'Upload from gallery',
    photoCaptureGalleryShort: 'Gallery',
    photoCaptureFlipCamera: 'Switch camera',
    photoCaptureShutterAria: 'Capture photo',
    photoCaptureTitle: 'Take try-on photo',
    photoCaptureLoading: 'Starting camera…',
    photoCaptureDeniedError:
      'Camera access unavailable. Allow camera permission or upload a photo from gallery.',
    photoCaptureRetryCamera: 'Enable camera',
    photoCaptureNativeCamera: 'Open device camera',
    paymentMethodTitle: 'Payment method',
    paymentFullPrepayTitle: 'Full payment (card / IBAN)',
    paymentFullPrepayBadge: 'Zero COD fee',
    paymentFullPrepayDesc:
      'No carrier cash-on-delivery fee and priority dispatch. Payment details will be sent once stock is confirmed.',
    paymentCodPrepayTitle: 'Cash on delivery (150 UAH deposit)',
    paymentCodPrepayBadge: 'For new customers',
    paymentCodPrepayDesc:
      'COD shipping requires a 150 UAH refundable deposit (covers two-way delivery if uncollected). Pay the balance upon inspection at the branch plus carrier COD fee.',
    paymentPickupPayTitle: 'Pay at boutique pickup',
    paymentPickupPayBadge: 'After inspection',
    paymentPickupPayDesc:
      'Inspect your jewelry, confirm the fit, and pay on site by card or cash.',
    checkoutSummaryTitle: 'Verify items & selected sizes',
    checkoutSizeLabel: 'Size / length',
    checkoutTermsLabel:
      'I confirm the selected sizes and agree to the delivery, prepayment, and exchange/return terms',
    checkoutTermsShow: 'Delivery & return terms',
    checkoutTermsHide: 'Hide terms',
    checkoutTermsRule1:
      'Dispatch in 1–2 business days. New COD orders require a 150 UAH deposit deducted from the order total (covers shipping if uncollected).',
    checkoutTermsRule2:
      'Please inspect the item and check sizing upon pickup at the post office.',
    checkoutTermsRule3:
      'Exchanges and returns are accepted within 14 days with intact tags, packaging, and no signs of wear.',
    checkoutTermsError:
      'Please accept the delivery and return terms before placing your order.',
    orderConfirmPaymentLabel: 'Payment method',
    orderConfirmNextStepFull:
      'Our manager will confirm stock and send full payment details.',
    orderConfirmNextStepCod:
      'Our manager will confirm stock and send details for the 150 UAH COD deposit.',
    orderConfirmNextStepPickup:
      'Your order will be reserved at the selected boutique. Pay upon pickup.',
    fitTipWarningBadge: 'Check before ordering',
    fitTipTitleRing: 'Ring size & fit tip',
    fitTipRingBody:
      'Measure your finger in the evening at room temperature (fingers shrink in the cold). Wide bands fit snugger — if between sizes, choose +0.5 larger.',
    fitTipRingCta: 'Size guide',
    fitTipTitleChain: 'Chain length & drape tip',
    fitTipChainBody:
      '35–40 cm — choker at base of neck · 42–45 cm — collarbone · 50–55 cm — upper/mid chest · 60+ cm — below neckline. Account for neck circumference and neckline.',
    fitTipChainSelectedPrefix: 'Selected length',
    fitTipChainZoneChoker: 'sits snugly at base of neck (choker)',
    fitTipChainZoneCollar: 'rests classically at the collarbones',
    fitTipChainZoneChest: 'drapes over upper/mid chest',
    fitTipChainZoneLong: 'long drape below the chest line',
    fitTipTitleBracelet: 'Bracelet length tip',
    fitTipBraceletBody:
      'Measure your wrist snugly and add +1.5–2 cm for a comfortable fit.',
    fitTipTitleEarring: 'Check scale & fit',
    fitTipEarringBody:
      'Review millimeter dimensions and try in AR to see real scale on the earlobe before ordering.',
    fitTipArCta: 'Check fit in AR',
    ordersEmpty: 'No orders yet',
    orderCommentPrefix: 'Comment:',
    orderPaymentStatusLabel: 'Payment:',
    orderDeliveryLabel: 'Delivery:',
    orderRepeatCustomerBadge: 'Repeat customer',
    orderFirstTimeCustomerBadge: 'New customer',
    orderNonPickupBadge: 'Uncollected parcel',
    orderNonPickupWarning:
      'Prior uncollected parcel — ship with full prepayment only',
    orderMarkNonPickup: 'Mark uncollected',
    orderUnmarkNonPickup: 'Clear uncollected',
    orderStatusUpdated: 'Order status updated',
    orderPaymentUpdated: 'Payment status updated',
    orderNonPickupUpdated: 'Uncollected flag updated',
    orderCancelledNotice: 'Order cancelled',
    ordersCountShort: 'ord.',
    ordersFilterAll: 'All',
    ordersFilterUnpaid: 'Unpaid',
    ordersFilterNonPickup: 'Uncollected',
    ordersFilterRepeat: 'Repeat',
    ordersSearchPlaceholder: 'Search by order #, name or phone...',
    orderDateLocale: 'en-US',
    guestCheckoutBadge: 'Guest checkout · no password',
    guestCheckoutNote:
      'Just enter your contact and delivery details — track your order anytime by phone or link.',
    messengerSectionTitle: 'Preferred messenger for updates',
    messengerSectionHint:
      'We will send stock confirmation, payment details, and tracking updates to your chosen messenger.',
    messengerTelegramSubtitle: 'Order status & tracking bot',
    messengerViberSubtitle: 'Direct chat with manager',
    messengerTelegramHandlePlaceholder:
      'Telegram @username (optional, or we use the phone above)',
    messengerViberHandlePlaceholder:
      'Viber phone (if different from above)',
    orderConfirmMessengerLabel: 'Contact messenger',
    orderConfirmAccessCodeLabel: 'Tracking code',
    orderConfirmAccessCodeHint:
      'Save this code or link to check your order status anytime without signing in.',
    openTelegramBotCta: 'Open Telegram bot for this order',
    openViberChatCta: 'Open Viber chat',
    copyOrderLinkCta: 'Copy order link',
    orderLinkCopied: 'Order link copied',
    copyOrderMessageCta: 'Copy chat message',
    orderMessageCopied: 'Message copied',
    guestOrdersTitle: 'My Orders & Delivery Status',
    guestOrdersSubtitle:
      'Track your orders without signing in — using phone & code or your direct order link.',
    guestOrdersDeviceTitle: 'Your orders on this device',
    guestOrdersSyncBtn: 'Refresh status',
    guestOrdersLookupTitle: 'Find orders from another device',
    guestOrdersLookupTabPhone: 'Phone & code',
    guestOrdersLookupTabLink: 'Order # / link',
    guestOrdersPhonePlaceholder: 'Phone (+380 67 123 45 67)',
    guestOrdersProofPlaceholder: 'Order # or 6-char tracking code (e.g. K7M4XP)',
    guestOrdersLinkInputPlaceholder:
      'Paste order link or enter order number',
    guestOrdersCodeOnlyPlaceholder: 'Tracking code (e.g. K7M4XP)',
    guestOrdersFindBtn: 'Find orders',
    guestOrdersSearching: 'Searching orders…',
    guestOrdersPhoneHint:
      'Enter your phone and any order number or tracking code to unlock your full order history.',
    guestOrdersLinkHint:
      'Paste a direct order link or enter your order number and tracking code from checkout.',
    guestOrdersNotFound:
      'No matching orders found. Please check your phone, order number, and tracking code.',
    guestOrdersUnlockedBanner:
      'Order history unlocked for your verified phone number.',
    guestOrdersLinkBanner: 'Order opened via direct tracking link.',
    guestOrdersClearLookup: 'Clear search',
    guestOrdersGoogleToggle: 'Sign in with Google',
    guestOrdersGoogleToggleSubtitle:
      'To save your purchase history and loyalty discount',
    orderMessengerLabel: 'Messenger:',
    orderTrackingCodeShort: 'Code:',
    orderStepNew: 'Received',
    orderStepConfirmed: 'Confirmed',
    orderStepShipped: 'Shipped',
    orderStepDelivered: 'Delivered',
    manageStoreStudio: 'Store Studio',
    manageProductsStudio: 'Manage Products',
    roleAdminBadge: 'Administrator',
    roleManagerBadge: 'Content Manager',
    staffRolesTab: 'Roles & Access',
    studioAccessRestrictedTitle: 'Access Restricted',
    studioAccessRestrictedHint:
      'This account does not have catalog management permissions. Return to the store or sign in with a staff account.',
    studioBackToShop: 'Back to LoveLook',
    panelPasswordTitle: 'Confirm Access',
    panelPasswordSubtitle:
      'Enter the management panel password to continue for this session.',
    panelPasswordPlaceholder: 'Password or PIN',
    panelPasswordSubmit: 'Sign in',
    panelPasswordChecking: 'Verifying…',
    panelPasswordCancel: 'Cancel',
    panelPasswordShowAria: 'Show password',
    panelPasswordHideAria: 'Hide password',
    panelPasswordInvalid: 'Incorrect password. Please try again.',
    panelPasswordRateLimited:
      'Too many failed attempts. Please wait a moment and try again.',
    panelPasswordNotConfigured:
      'Panel password access is not configured yet. Please contact the store owner.',
    panelPasswordNetworkError:
      'Could not verify the password. Please check your connection and try again.',
  },
} as const;

export type TranslationKey = keyof typeof DICTIONARY.RU;

export function t(lang: AppLanguage, key: TranslationKey): string {
  return DICTIONARY[lang][key] ?? DICTIONARY.RU[key];
}

const NO_STONE_PATTERN = /^(без\s*(камн|встав)\S*|none|нет|немає|-|—)$/i;

// Ordered phrase-first RU -> UA jewelry dictionary (covers materials, coatings, stones, clasps, colors, sizes)
const JEWELRY_RU_TO_UA_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/цирконий\s*\(\s*фианит\s*\)/gi, 'цирконій (фіаніт)'],
  [/кубический\s+цирконий/gi, 'кубічний цирконій'],
  [/медицинский\s+сплав/gi, 'медичний сплав'],
  [/медицинское\s+золото/gi, 'медичне золото'],
  [/ювелирный\s+сплав/gi, 'ювелірний сплав'],
  [/гипоаллергенный\s+сплав/gi, 'гіпоалергенний сплав'],
  [/бижутерный\s+сплав/gi, 'біжутерний сплав'],
  [/ювелирная\s+сталь/gi, 'ювелірна сталь'],
  [/медицинская\s+сталь/gi, 'медична сталь'],
  [/нержавеющая\s+сталь/gi, 'нержавіюча сталь'],
  [/родиевое\s+покрытие/gi, 'родієве покриття'],
  [/покрытие\s+родий/gi, 'покриття родій'],
  [/белое\s+золото/gi, 'біле золото'],
  [/красное\s+золото/gi, 'червоне золото'],
  [/розовое\s+золото/gi, 'рожеве золото'],
  [/ж[её]лтое\s+золото/gi, 'жовте золото'],
  [/лимонное\s+золото/gi, 'лимонне золото'],
  [/искусственный\s+жемчуг/gi, 'штучні перли'],
  [/натуральный\s+жемчуг/gi, 'натуральні перли'],
  [/жемчуг\s+майорка/gi, 'перли Майорка'],
  [/без\s+камней/gi, 'без каменів'],
  [/без\s+вставок/gi, 'без вставок'],
  [/без\s+вставки/gi, 'без вставки'],
  [/английский\s+замок/gi, 'англійська застібка'],
  [/французский\s+замок/gi, 'французька застібка'],
  [/итальянский\s+замок/gi, 'італійська застібка'],
  [/замок[\s-]гвоздик/gi, 'застібка-гвоздик'],
  [/позолота\s+ро\s*585/gi, 'позолота РО 585'],
  [/позолота\s+18\s*[кk]/gi, 'позолота 18K'],
  [/посеребрение/gi, 'посріблення'],
  [/покрытие/gi, 'покриття'],
  [/родий/gi, 'родій'],
  [/серебро/gi, 'срібло'],
  [/комбинированное/gi, 'комбіноване'],
  [/комбинированный/gi, 'комбінований'],
  [/биколор/gi, 'біколор'],
  [/цирконий/gi, 'цирконій'],
  [/фианиты/gi, 'фіаніти'],
  [/фианит/gi, 'фіаніт'],
  [/кристаллы/gi, 'кристали'],
  [/кристалл/gi, 'кристал'],
  [/жемчужина/gi, 'перлина'],
  [/жемчуг/gi, 'перли'],
  [/изумруд/gi, 'смарагд'],
  [/рубин/gi, 'рубін'],
  [/сапфир/gi, 'сапфір'],
  [/оникс/gi, 'онікс'],
  [/бирюза/gi, 'бірюза'],
  [/янтарь/gi, 'бурштин'],
  [/эмаль/gi, 'емаль'],
  [/керамика/gi, 'кераміка'],
  [/стекло/gi, 'скло'],
  [/камни/gi, 'камені'],
  [/камень/gi, 'камінь'],
  [/универсальный/gi, 'універсальний'],
  [/регулируемый/gi, 'регульований'],
  [/с\s+фианитами/gi, 'з фіанітами'],
  [/с\s+фианитом/gi, 'з фіанітом'],
  [/с\s+жемчугом/gi, 'з перлами'],
  [/с\s+кристаллами/gi, 'з кристалами'],
  [/с\s+камнями/gi, 'з камінням'],
  [/с\s+цирконием/gi, 'з цирконієм'],
  [/из\s+медицинского\s+золота/gi, 'з медичного золота'],
  [/позолоченные/gi, 'позолочені'],
  [/позолоченный/gi, 'позолочений'],
  [/позолоченная/gi, 'позолочена'],
  [/позолоченное/gi, 'позолочене'],
  [/родированные/gi, 'родійовані'],
  [/родированный/gi, 'родійований'],
  [/родированная/gi, 'родійована'],
  [/родированное/gi, 'родійоване'],
  [/женские/gi, 'жіночі'],
  [/женское/gi, 'жіноче'],
  [/женский/gi, 'жіночий'],
  [/женская/gi, 'жіноча'],
  [/мужские/gi, 'чоловічі'],
  [/мужской/gi, 'чоловічий'],
  [/мужская/gi, 'чоловіча'],
  [/плетение/gi, 'плетіння'],
  [/якорное/gi, 'якірне'],
  [/панцирное/gi, 'панцирне'],
  [/браслеты/gi, 'браслети'],
  [/цепочки/gi, 'ланцюжки'],
  [/кулоны/gi, 'кулони'],
  [/подвески/gi, 'підвіски'],
  [/броши/gi, 'брошки'],
  [/колье/gi, 'кольє'],
  [/пусеты/gi, 'пусети'],
  [/серьги/gi, 'сережки'],
  [/кольцо/gi, 'каблучка'],
  [/кольца/gi, 'каблучки'],
  [/цепочка/gi, 'ланцюжок'],
  [/подвеска/gi, 'підвіска'],
  [/брошь/gi, 'брошка'],
  [/крестик/gi, 'хрестик'],
  [/набор/gi, 'набір'],
  [/украшение/gi, 'прикраса'],
  [/белые/gi, 'білі'],
  [/белая/gi, 'біла'],
  [/белый/gi, 'білий'],
  [/ч[её]рные/gi, 'чорні'],
  [/ч[её]рная/gi, 'чорна'],
  [/ч[её]рный/gi, 'чорний'],
  [/красные/gi, 'червоні'],
  [/красная/gi, 'червона'],
  [/красный/gi, 'червоний'],
  [/синие/gi, 'сині'],
  [/синяя/gi, 'синя'],
  [/синий/gi, 'синій'],
  [/зел[её]ные/gi, 'зелені'],
  [/зел[её]ная/gi, 'зелена'],
  [/зел[её]ный/gi, 'зелений'],
  [/розовые/gi, 'рожеві'],
  [/розовая/gi, 'рожева'],
  [/розовый/gi, 'рожевий'],
  [/ж[её]лтые/gi, 'жовті'],
  [/ж[её]лтая/gi, 'жовта'],
  [/ж[её]лтый/gi, 'жовтий'],
  [/голубой/gi, 'блакитний'],
  [/фиолетовый/gi, 'фіолетовий'],
  [/прозрачные/gi, 'прозорі'],
  [/прозрачный/gi, 'прозорий'],
  [/разноцветные/gi, 'різнокольорові'],
  [/разноцветный/gi, 'різнокольоровий'],
  [/золотистый/gi, 'золотистий'],
  [/серебристый/gi, 'сріблястий'],
  [/матовый/gi, 'матовий'],
  [/глянцевый/gi, 'глянцевий'],
  [/безразмерный/gi, 'безрозмірний'],
  [/стандартный/gi, 'стандартний'],
  [/(?<![А-Яа-яЁёІіЇїЄєҐґ])нет(?![А-Яа-яЁёІіЇїЄєҐґ])/gi, 'немає'],
];

const JEWELRY_UA_TO_RU_RULES: ReadonlyArray<readonly [RegExp, string]> = [
  [/цирконій\s*\(\s*фіаніт\s*\)/gi, 'цирконий (фианит)'],
  [/кубічний\s+цирконій/gi, 'кубический цирконий'],
  [/медичний\s+сплав/gi, 'медицинский сплав'],
  [/медичне\s+золото/gi, 'медицинское золото'],
  [/ювелірний\s+сплав/gi, 'ювелирный сплав'],
  [/гіпоалергенний\s+сплав/gi, 'гипоаллергенный сплав'],
  [/біжутерний\s+сплав/gi, 'бижутерный сплав'],
  [/ювелірна\s+сталь/gi, 'ювелирная сталь'],
  [/медична\s+сталь/gi, 'медицинская сталь'],
  [/нержавіюча\s+сталь/gi, 'нержавеющая сталь'],
  [/родієве\s+покриття/gi, 'родиевое покрытие'],
  [/біле\s+золото/gi, 'белое золото'],
  [/червоне\s+золото/gi, 'красное золото'],
  [/рожеве\s+золото/gi, 'розовое золото'],
  [/жовте\s+золото/gi, 'жёлтое золото'],
  [/лимонне\s+золото/gi, 'лимонное золото'],
  [/штучні\s+перли/gi, 'искусственный жемчуг'],
  [/натуральні\s+перли/gi, 'натуральный жемчуг'],
  [/без\s+каменів/gi, 'без камней'],
  [/з\s+фіанітами/gi, 'с фианитами'],
  [/з\s+фіанітом/gi, 'с фианитом'],
  [/з\s+перлами/gi, 'с жемчугом'],
  [/з\s+кристалами/gi, 'с кристаллами'],
  [/з\s+камінням/gi, 'с камнями'],
  [/з\s+цирконієм/gi, 'с цирконием'],
  [/англійська\s+застібка/gi, 'английский замок'],
  [/французька\s+застібка/gi, 'французский замок'],
  [/посріблення/gi, 'посеребрение'],
  [/покриття/gi, 'покрытие'],
  [/родій/gi, 'родий'],
  [/срібло/gi, 'серебро'],
  [/комбіноване/gi, 'комбинированное'],
  [/біколор/gi, 'биколор'],
  [/цирконій/gi, 'цирконий'],
  [/фіаніти/gi, 'фианиты'],
  [/фіаніт/gi, 'фианит'],
  [/кристали/gi, 'кристаллы'],
  [/кристал/gi, 'кристалл'],
  [/перлина/gi, 'жемчужина'],
  [/перли/gi, 'жемчуг'],
  [/смарагд/gi, 'изумруд'],
  [/рубін/gi, 'рубин'],
  [/сапфір/gi, 'сапфир'],
  [/онікс/gi, 'оникс'],
  [/бірюза/gi, 'бирюза'],
  [/бурштин/gi, 'янтарь'],
  [/емаль/gi, 'эмаль'],
  [/кераміка/gi, 'керамика'],
  [/скло/gi, 'стекло'],
  [/універсальний/gi, 'универсальный'],
  [/регульований/gi, 'регулируемый'],
  [/безрозмірний/gi, 'безразмерный'],
  [/стандартний/gi, 'стандартный'],
  [/позолочені/gi, 'позолоченные'],
  [/позолочений/gi, 'позолоченный'],
  [/позолочена/gi, 'позолоченная'],
  [/позолочене/gi, 'позолоченное'],
  [/родійовані/gi, 'родированные'],
  [/родійований/gi, 'родированный'],
  [/родійована/gi, 'родированная'],
  [/родійоване/gi, 'родированное'],
  [/жіночі/gi, 'женские'],
  [/жіноче/gi, 'женское'],
  [/жіночий/gi, 'женский'],
  [/жіноча/gi, 'женская'],
  [/чоловічі/gi, 'мужские'],
  [/чоловічий/gi, 'мужской'],
  [/чоловіча/gi, 'мужская'],
  [/плетіння/gi, 'плетение'],
  [/якірне/gi, 'якорное'],
  [/панцирне/gi, 'панцирное'],
  [/браслети/gi, 'браслеты'],
  [/ланцюжки/gi, 'цепочки'],
  [/кулони/gi, 'кулоны'],
  [/підвіски/gi, 'подвески'],
  [/брошки/gi, 'броши'],
  [/кольє/gi, 'колье'],
  [/пусети/gi, 'пусеты'],
  [/сережки/gi, 'серьги'],
  [/каблучка/gi, 'кольцо'],
  [/каблучки/gi, 'кольца'],
  [/ланцюжок/gi, 'цепочка'],
  [/підвіска/gi, 'подвеска'],
  [/брошка/gi, 'брошь'],
  [/хрестик/gi, 'крестик'],
  [/набір/gi, 'набор'],
  [/прикраса/gi, 'украшение'],
  [/(?<![А-Яа-яЁёІіЇїЄєҐґ])немає(?![А-Яа-яЁёІіЇїЄєҐґ])/gi, 'нет'],
];

// Immutable tokens that must NEVER be altered during RU <-> UA auto-translation:
// structured/legacy SKUs, prices with currency, and numeric dimensions/sizes
const IMMUTABLE_TRANSLATION_TOKENS =
  /\b[A-Za-z]{2,4}-[A-Za-z0-9]{2,6}(?:-[A-Za-z0-9._]{1,12}){1,3}\b|\d+(?:[.,]\d+)?\s*(?:грн\.?|uah|₴|\$|€)|\d+(?:[.,]\d+)?(?:\s*[-–—×xх]\s*\d+(?:[.,]\d+)?)?\s*(?:мм|см|г|mm|cm|g)(?![А-Яа-яЁёІіЇїЄєҐґA-Za-z])/gi;

function applyCaseAwareReplacement(match: string, replacement: string): string {
  if (!match || !replacement) return replacement;
  const first = match[0];
  if (first === first.toUpperCase() && first !== first.toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Надежный клиентский словарь-переводчик ювелирных терминов (RU <-> UA),
 * гарантирующий отсутствие русских слов в UA-режиме и полную сохранность
 * артикулов (SKU), размеров и цен.
 */
export function localizeJewelryText(
  raw: string | null | undefined,
  lang: AppLanguage
): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (lang === 'EN') return trimmed;

  // Mask SKUs, prices, and numeric dimensions so regex translation never distorts them
  const protectedTokens: string[] = [];
  let result = trimmed.replace(IMMUTABLE_TRANSLATION_TOKENS, (token) => {
    const idx = protectedTokens.push(token) - 1;
    return `\uE000${idx}\uE001`;
  });

  const rules = lang === 'UA' ? JEWELRY_RU_TO_UA_RULES : JEWELRY_UA_TO_RU_RULES;
  for (const [pattern, replacement] of rules) {
    result = result.replace(pattern, (match) =>
      applyCaseAwareReplacement(match, replacement)
    );
  }

  if (protectedTokens.length > 0) {
    result = result.replace(/\uE000(\d+)\uE001/g, (_m, idxStr) => {
      const idx = Number(idxStr);
      return protectedTokens[idx] ?? '';
    });
  }

  return result;
}

/**
 * Localizes ONLY textual size labels ("Универсальный" <-> "Універсальний", "Регулируемый" <-> "Регульований"),
 * leaving numeric sizes (e.g. "16.5", "17", "50 см", "450 мм") strictly untouched.
 */
export function localizeVariantSize(
  raw: string | null | undefined,
  lang: AppLanguage
): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  // Format adjustable lengths with extender (e.g. "45+5 см" -> "45 + 5 см")
  const adjMatch = trimmed.match(
    /^(\d+(?:[.,]\d+)?)\s*\+\s*(\d+(?:[.,]\d+)?)\s*(?:см|cm)?$/i
  );
  if (adjMatch) {
    const base = adjMatch[1].replace(',', '.');
    const ext = adjMatch[2].replace(',', '.');
    return lang === 'EN' ? `${base} + ${ext} cm` : `${base} + ${ext} см`;
  }
  // Never alter numeric sizes or numeric dimensions
  if (/^\d+(?:[.,]\d+)?(?:\s*[-–—]\s*\d+(?:[.,]\d+)?)?(?:\s*(?:см|мм|cm|mm))?$/i.test(trimmed)) {
    return trimmed;
  }
  if (lang === 'EN') {
    if (/универсал|універсал/i.test(trimmed)) return 'Universal';
    if (/регулир|регульов/i.test(trimmed)) return 'Adjustable';
    return trimmed;
  }
  return localizeJewelryText(trimmed, lang);
}

export function formatProductCoating(
  product: Pick<CatalogProduct, 'coating' | 'coatingRu' | 'coatingUa' | 'defaultMetal'>,
  lang: AppLanguage,
  short = true
): string {
  const preferred =
    lang === 'UA'
      ? product.coatingUa?.trim() || product.coating?.trim()
      : product.coatingRu?.trim() || product.coating?.trim();
  if (preferred) {
    return localizeJewelryText(preferred, lang);
  }
  return short
    ? METAL_SHORT_NAMES[lang][product.defaultMetal]
    : METAL_NAMES[lang][product.defaultMetal];
}

export function formatProductMaterial(
  product: Pick<CatalogProduct, 'material' | 'materialRu' | 'materialUa'>,
  lang: AppLanguage
): string {
  const preferred =
    lang === 'UA'
      ? product.materialUa?.trim() || product.material?.trim()
      : product.materialRu?.trim() || product.material?.trim();
  if (!preferred) return '';
  return localizeJewelryText(preferred, lang);
}

export function formatProductStone(
  product: Pick<CatalogProduct, 'insertStone' | 'insertStoneRu' | 'insertStoneUa' | 'gemstone'>,
  lang: AppLanguage,
  includeNone = false
): string {
  const preferred =
    lang === 'UA'
      ? product.insertStoneUa?.trim() || product.insertStone?.trim()
      : product.insertStoneRu?.trim() || product.insertStone?.trim();
  if (preferred) {
    if (!includeNone && NO_STONE_PATTERN.test(preferred)) {
      return '';
    }
    return localizeJewelryText(preferred, lang);
  }
  if (product.gemstone !== 'NONE') {
    return GEMSTONE_NAMES[lang][product.gemstone];
  }
  return includeNone ? GEMSTONE_NAMES[lang].NONE : '';
}

function formatMetricNumber(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function formatProductDimensions(
  product: Pick<CatalogProduct, 'widthMm' | 'heightMm'>,
  lang: AppLanguage,
  compact = false
): string {
  const unit = lang === 'EN' ? 'mm' : 'мм';
  const w = product.widthMm > 0 ? product.widthMm : 0;
  const h = product.heightMm > 0 ? product.heightMm : 0;

  if (w > 0 && h > 0) {
    return compact
      ? `${formatMetricNumber(w)}×${formatMetricNumber(h)} ${unit}`
      : `${formatMetricNumber(w)} × ${formatMetricNumber(h)} ${unit}`;
  }
  if (w > 0) {
    return `${formatMetricNumber(w)} ${unit}`;
  }
  if (h > 0) {
    return `${formatMetricNumber(h)} ${unit}`;
  }
  return '';
}

export function getProductDimensionsLabel(
  product: Pick<CatalogProduct, 'widthMm' | 'heightMm'>,
  lang: AppLanguage
): string {
  const hasW = product.widthMm > 0;
  const hasH = product.heightMm > 0;
  if (hasW && hasH) {
    return lang === 'UA'
      ? 'Розміри (Ш × В)'
      : lang === 'EN'
        ? 'Dimensions (W × H)'
        : 'Размеры (Ш × В)';
  }
  if (hasW) {
    return lang === 'EN' ? 'Width' : 'Ширина';
  }
  if (hasH) {
    return lang === 'UA' ? 'Висота' : lang === 'EN' ? 'Height' : 'Высота';
  }
  return t(lang, 'dimensions');
}

export const FILTER_GROUP_LABELS: Record<AppLanguage, Record<string, string>> = {
  RU: {
    brand: 'Производитель',
    stoneColor: 'Цвет вставки',
    ringSize: 'Размер кольца',
    platingColor: 'Цвет покрытия',
    subcategory: 'Категория',
    chainLength: 'Длина цепочки',
  },
  UA: {
    brand: 'Виробник',
    stoneColor: 'Колір вставки',
    ringSize: 'Розмір каблучки',
    platingColor: 'Колір покриття',
    subcategory: 'Категорія',
    chainLength: 'Довжина ланцюжка',
  },
  EN: {
    brand: 'Brand',
    stoneColor: 'Stone color',
    ringSize: 'Ring size',
    platingColor: 'Plating color',
    subcategory: 'Category',
    chainLength: 'Chain length',
  },
};

const FILTER_OPTION_LABELS: Record<AppLanguage, Record<string, string>> = {
  RU: {
    Китай: 'Китай',
    'Сережки-гвоздики': 'Серьги-гвоздики',
    'Сережки-кільця та конго': 'Серьги-кольца и конго',
    'Сережки з перлами': 'Серьги с жемчугом',
    'Сережки Xuping': 'Серьги Xuping',
    'Кулони знаки зодіаку': 'Кулоны знаки зодиака',
    'Хрестики та ладанки': 'Крестики и ладанки',
    'Каучукові шнурки, ланцюжки': 'Каучуковые шнурки, цепочки',
    білий: 'белый',
    чорний: 'чёрный',
    червоний: 'красный',
    жовтий: 'жёлтый',
    зелений: 'зелёный',
    'світло зелений': 'светло-зелёный',
    голубий: 'голубой',
    фіолетовий: 'фиолетовый',
    ліловий: 'лиловый',
    розовий: 'розовый',
    шампань: 'шампань',
    'мультіколор світлий': 'мультиколор светлый',
    мультиколір: 'мультиколор',
    синій: 'синий',
    коричневий: 'коричневый',
    бірюзовий: 'бирюзовый',
    перлина: 'жемчуг',
    Золотий: 'Золотой',
    Рожевий: 'Розовый',
    Жовтий: 'Жёлтый',
    Білий: 'Белый',
  },
  UA: {
    Китай: 'Китай',
    'Сережки-гвоздики': 'Сережки-гвоздики',
    'Сережки-кільця та конго': 'Сережки-кільця та конго',
    'Сережки з перлами': 'Сережки з перлами',
    'Сережки Xuping': 'Сережки Xuping',
    'Кулони знаки зодіаку': 'Кулони знаки зодіаку',
    'Хрестики та ладанки': 'Хрестики та ладанки',
    'Каучукові шнурки, ланцюжки': 'Каучукові шнурки, ланцюжки',
    білий: 'білий',
    чорний: 'чорний',
    червоний: 'червоний',
    жовтий: 'жовтий',
    зелений: 'зелений',
    'світло зелений': 'світло-зелений',
    голубий: 'блакитний',
    фіолетовий: 'фіолетовий',
    ліловий: 'ліловий',
    розовий: 'рожевий',
    шампань: 'шампань',
    'мультіколор світлий': 'мультиколір світлий',
    мультиколір: 'мультиколір',
    синій: 'синій',
    коричневий: 'коричневий',
    бірюзовий: 'бірюзовий',
    перлина: 'перлина',
    Золотий: 'Золотий',
    Рожевий: 'Рожевий',
    Жовтий: 'Жовтий',
    Білий: 'Білий',
  },
  EN: {
    Китай: 'China',
    'Сережки-гвоздики': 'Stud earrings',
    'Сережки-кільця та конго': 'Hoop & Congo earrings',
    'Сережки з перлами': 'Pearl earrings',
    'Сережки Xuping': 'Xuping earrings',
    'Кулони знаки зодіаку': 'Zodiac pendants',
    'Хрестики та ладанки': 'Crosses & medallions',
    'Каучукові шнурки, ланцюжки': 'Rubber cords & chains',
    білий: 'white',
    чорний: 'black',
    червоний: 'red',
    жовтий: 'yellow',
    зелений: 'green',
    'світло зелений': 'light green',
    голубий: 'sky blue',
    фіолетовий: 'violet',
    ліловий: 'lilac',
    розовий: 'pink',
    шампань: 'champagne',
    'мультіколор світлий': 'light multicolor',
    мультиколір: 'multicolor',
    синій: 'blue',
    коричневий: 'brown',
    бірюзовий: 'turquoise',
    перлина: 'pearl',
    Золотий: 'Gold',
    Рожевий: 'Rose gold',
    Жовтий: 'Yellow gold',
    Білий: 'White / Rhodium',
  },
};

export function getFilterGroupLabel(
  groupId: string,
  fallbackLabel: string,
  lang: AppLanguage
): string {
  return (
    FILTER_GROUP_LABELS[lang]?.[groupId] ??
    localizeJewelryText(fallbackLabel, lang)
  );
}

export function getFilterOptionLabel(
  groupId: string,
  option: string,
  lang: AppLanguage
): string {
  if (groupId === 'chainLength') {
    const mmMatch = /^(\d+)\s*мм$/i.exec(option.trim());
    if (mmMatch) {
      return `${mmMatch[1]} ${t(lang, 'mmUnit')}`;
    }
  }
  const direct = FILTER_OPTION_LABELS[lang]?.[option];
  if (direct) return direct;
  return localizeJewelryText(option, lang);
}

/**
 * Resolves a StorefrontGroup chip/header title in the active language so built-in
 * categories (saved in Firestore/defaults in Russian) always render in UA/RU/EN.
 */
export function getStorefrontGroupTitle(
  group: Pick<StorefrontGroup, 'id' | 'title' | 'builtInCategory'>,
  lang: AppLanguage
): string {
  if (group.builtInCategory) {
    return CATEGORY_NAMES[lang][group.builtInCategory];
  }
  const hay = `${group.id} ${group.title}`.toLowerCase();
  if (hay.includes('brooch') || hay.includes('брош')) {
    return t(lang, 'broochCategory');
  }
  if (hay.includes('earring') || hay.includes('серьг') || hay.includes('сереж')) {
    return CATEGORY_NAMES[lang].EARRINGS;
  }
  if (hay.includes('ring') || hay.includes('кольц') || hay.includes('каблуч')) {
    return CATEGORY_NAMES[lang].RINGS;
  }
  if (hay.includes('bracelet') || hay.includes('браслет')) {
    return CATEGORY_NAMES[lang].BRACELETS;
  }
  if (hay.includes('chain') || hay.includes('цепоч') || hay.includes('ланцюж')) {
    return CATEGORY_NAMES[lang].CHAINS;
  }
  if (hay.includes('pendant') || hay.includes('кулон')) {
    return CATEGORY_NAMES[lang].PENDANTS;
  }
  return localizeJewelryText(group.title, lang);
}

export function formatProductName(
  product: Pick<CatalogProduct, 'name' | 'nameRu' | 'nameUa'>,
  lang: AppLanguage
): string {
  if (lang === 'UA') {
    const explicitUa = product.nameUa?.trim();
    if (explicitUa) return explicitUa;
    return localizeJewelryText(product.name || product.nameRu || '', 'UA');
  }
  if (lang === 'RU') {
    const explicitRu = product.nameRu?.trim();
    if (explicitRu) return explicitRu;
    return localizeJewelryText(product.name || product.nameUa || '', 'RU');
  }
  return product.name || product.nameRu || product.nameUa || '';
}

export function formatProductDescription(
  product: Pick<CatalogProduct, 'description' | 'descriptionRu' | 'descriptionUa'>,
  lang: AppLanguage
): string {
  if (lang === 'UA') {
    const explicitUa = product.descriptionUa?.trim();
    if (explicitUa) return explicitUa;
    return localizeJewelryText(
      product.description || product.descriptionRu || '',
      'UA'
    );
  }
  if (lang === 'RU') {
    const explicitRu = product.descriptionRu?.trim();
    if (explicitRu) return explicitRu;
    return localizeJewelryText(
      product.description || product.descriptionUa || '',
      'RU'
    );
  }
  return product.description || product.descriptionRu || product.descriptionUa || '';
}


