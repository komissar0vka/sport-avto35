import nodemailer from 'nodemailer'

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: Number(process.env.SMTP_PORT) === 465,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
})

function formatRuDate(dateStr) {
  return new Date(`${dateStr}T00:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' })
}

export async function sendOrderConfirmationEmail(to, order) {
  const { number, total, deliveryMethod, address, shopName, shopAddress, items } = order
  const itemRows = items
    .map(
      (i) =>
        `<tr><td style="padding:6px 0;color:#4a4d55">${i.title}${i.quantity > 1 ? ` × ${i.quantity}` : ''}</td><td style="padding:6px 0;text-align:right;font-weight:600;white-space:nowrap">${(i.price * i.quantity).toLocaleString('ru-RU')} ₽</td></tr>`,
    )
    .join('')
  const itemLines = items.map((i) => `${i.title}${i.quantity > 1 ? ` × ${i.quantity}` : ''} — ${i.price * i.quantity} ₽`).join('\n')
  const deliveryText = deliveryMethod === 'pickup' ? `Самовывоз: ${shopName ?? ''}${shopAddress ? `, ${shopAddress}` : ''}` : `Доставка: ${address ?? ''}`

  await transporter.sendMail({
    from: `"Спорт-авто" <${process.env.SMTP_USER}>`,
    to,
    subject: `Заказ №${number} принят`,
    text: `Ваш заказ №${number} принят.\n\n${itemLines}\n\nИтого: ${total} ₽\n${deliveryText}\n\nСледить за статусом заказа можно в личном кабинете на avto.komissarovka.ru/account/orders.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0a0b0d">
        <h2 style="margin:0 0 16px">Заказ №${number} принят</h2>
        <table style="width:100%;border-collapse:collapse;font-size:15px">
          ${itemRows}
          <tr style="border-top:1px solid #f0f1f3"><td style="padding:8px 0;font-weight:700">Итого</td><td style="padding:8px 0;text-align:right;font-weight:700">${total.toLocaleString('ru-RU')} ₽</td></tr>
        </table>
        <p style="margin:16px 0 0;color:#4a4d55">${deliveryText}</p>
        <p style="margin:24px 0 0;font-size:13px;color:#9498a1">Следить за статусом заказа можно в личном кабинете на avto.komissarovka.ru/account/orders.</p>
      </div>
    `,
  })
}

export async function sendBookingConfirmationEmail(to, booking) {
  const { serviceTitle, shopName, shopAddress, date, time } = booking
  const dateLabel = formatRuDate(date)
  await transporter.sendMail({
    from: `"Спорт-авто" <${process.env.SMTP_USER}>`,
    to,
    subject: `Заявка на запись принята: ${serviceTitle}, ${dateLabel} в ${time}`,
    text: `Мы получили вашу заявку на услугу «${serviceTitle}». Менеджер подтвердит время в ближайшее время.\n\nДата: ${dateLabel}\nВремя: ${time}\nМесто: ${shopName}${shopAddress ? `, ${shopAddress}` : ''}\n\nПосмотреть или изменить запись можно в личном кабинете на avto.komissarovka.ru/account/bookings.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0a0b0d">
        <h2 style="margin:0 0 16px">Запись ожидает подтверждения</h2>
        <p style="margin:0 0 20px;color:#4a4d55">Мы получили вашу заявку на услугу «${serviceTitle}». Менеджер подтвердит время в ближайшее время.</p>
        <table style="width:100%;border-collapse:collapse;font-size:15px">
          <tr><td style="padding:8px 0;color:#9498a1">Дата</td><td style="padding:8px 0;text-align:right;font-weight:600">${dateLabel}</td></tr>
          <tr style="border-top:1px solid #f0f1f3"><td style="padding:8px 0;color:#9498a1">Время</td><td style="padding:8px 0;text-align:right;font-weight:600">${time}</td></tr>
          <tr style="border-top:1px solid #f0f1f3"><td style="padding:8px 0;color:#9498a1">Место</td><td style="padding:8px 0;text-align:right;font-weight:600">${shopName}${shopAddress ? `<br><span style="font-weight:400;color:#9498a1">${shopAddress}</span>` : ''}</td></tr>
        </table>
        <p style="margin:24px 0 0;font-size:13px;color:#9498a1">Посмотреть или изменить запись можно в личном кабинете на avto.komissarovka.ru/account/bookings.</p>
      </div>
    `,
  })
}

// Sent to shop staff (not the customer) when a customer books themselves online, so someone
// notices without having to keep the calendar open — staff-created bookings skip this, since
// whoever created it already knows.
export async function sendStaffNewBookingEmail(to, booking) {
  const { serviceTitle, shopName, shopAddress, date, time, contactName, contactPhone } = booking
  const dateLabel = formatRuDate(date)
  await transporter.sendMail({
    from: `"Спорт-авто" <${process.env.SMTP_USER}>`,
    to,
    subject: `Новая онлайн-запись: ${serviceTitle}, ${dateLabel} в ${time} — ${shopName}`,
    text: `Клиент записался онлайн.\n\nУслуга: ${serviceTitle}\nДата: ${dateLabel}\nВремя: ${time}\nМесто: ${shopName}${shopAddress ? `, ${shopAddress}` : ''}\nКлиент: ${contactName || '—'}\nТелефон: ${contactPhone || '—'}\n\nПодробнее в панели: avto.komissarovka.ru/admin/bookings`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0a0b0d">
        <h2 style="margin:0 0 16px">Новая онлайн-запись</h2>
        <table style="width:100%;border-collapse:collapse;font-size:15px">
          <tr><td style="padding:8px 0;color:#9498a1">Услуга</td><td style="padding:8px 0;text-align:right;font-weight:600">${serviceTitle}</td></tr>
          <tr style="border-top:1px solid #f0f1f3"><td style="padding:8px 0;color:#9498a1">Дата</td><td style="padding:8px 0;text-align:right;font-weight:600">${dateLabel}</td></tr>
          <tr style="border-top:1px solid #f0f1f3"><td style="padding:8px 0;color:#9498a1">Время</td><td style="padding:8px 0;text-align:right;font-weight:600">${time}</td></tr>
          <tr style="border-top:1px solid #f0f1f3"><td style="padding:8px 0;color:#9498a1">Место</td><td style="padding:8px 0;text-align:right;font-weight:600">${shopName}${shopAddress ? `<br><span style="font-weight:400;color:#9498a1">${shopAddress}</span>` : ''}</td></tr>
          <tr style="border-top:1px solid #f0f1f3"><td style="padding:8px 0;color:#9498a1">Клиент</td><td style="padding:8px 0;text-align:right;font-weight:600">${contactName || '—'}</td></tr>
          <tr style="border-top:1px solid #f0f1f3"><td style="padding:8px 0;color:#9498a1">Телефон</td><td style="padding:8px 0;text-align:right;font-weight:600">${contactPhone || '—'}</td></tr>
        </table>
        <p style="margin:24px 0 0;font-size:13px;color:#9498a1">Подробнее — в панели администратора на avto.komissarovka.ru/admin/bookings.</p>
      </div>
    `,
  })
}

export async function sendEmployeeInviteEmail(to, { fullName, inviteUrl }) {
  const name = fullName ? `, ${fullName}` : ''
  await transporter.sendMail({
    from: `"Спорт-авто" <${process.env.SMTP_USER}>`,
    to,
    subject: 'Доступ к панели сотрудника Спорт-авто',
    text: `Здравствуйте${name}!\n\nВам открыт доступ к панели сотрудника Спорт-авто. Перейдите по ссылке, чтобы задать свой пароль:\n${inviteUrl}\n\nСсылка действует 3 дня.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0a0b0d">
        <h2 style="margin:0 0 16px">Доступ к панели сотрудника</h2>
        <p style="margin:0 0 20px;color:#4a4d55">Здравствуйте${name}! Вам открыт доступ к панели сотрудника Спорт-авто. Перейдите по ссылке, чтобы задать свой пароль.</p>
        <p style="margin:0 0 20px"><a href="${inviteUrl}" style="display:inline-block;background:#e4002b;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600">Задать пароль</a></p>
        <p style="margin:24px 0 0;font-size:13px;color:#9498a1">Ссылка действует 3 дня. Если это письмо пришло по ошибке — просто проигнорируйте его.</p>
      </div>
    `,
  })
}

// Invitation into the staff system (sto. «Пользователи») — the user sets their own password.
export async function sendUserInviteEmail(to, { fullName, roleLabel, shopName, inviteUrl, inviterName }) {
  const name = fullName ? `, ${fullName.split(' ')[0]}` : ''
  const details = [`Роль: ${roleLabel}`, shopName && `Филиал: ${shopName}`].filter(Boolean)
  await transporter.sendMail({
    from: `"Спорт-авто" <${process.env.SMTP_USER}>`,
    to,
    subject: 'Вас пригласили в систему Спорт-авто',
    text: `Здравствуйте${name}!\n\n${inviterName ? `${inviterName} предоставил(а) вам` : 'Вам предоставлен'} доступ к рабочей системе Спорт-авто.\n${details.join('\n')}\n\nПримите приглашение и создайте пароль:\n${inviteUrl}\n\nСсылка действительна 24 часа.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0a0b0d">
        <h2 style="margin:0 0 16px">Вас пригласили в систему Спорт-авто</h2>
        <p style="margin:0 0 16px;color:#4a4d55">Здравствуйте${name}! ${inviterName ? `${inviterName} предоставил(а) вам` : 'Вам предоставлен'} доступ к рабочей системе.</p>
        <p style="margin:0 0 20px;color:#0a0b0d;line-height:1.6">${details.join('<br>')}</p>
        <p style="margin:0 0 20px"><a href="${inviteUrl}" style="display:inline-block;background:#e4002b;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600">Принять приглашение</a></p>
        <p style="margin:24px 0 0;font-size:13px;color:#9498a1">Ссылка действительна 24 часа. Пароль вы зададите сами — никто, кроме вас, его не узнает.</p>
      </div>
    `,
  })
}

export async function sendPasswordResetEmail(to, { fullName, resetUrl }) {
  const name = fullName ? `, ${fullName.split(' ')[0]}` : ''
  await transporter.sendMail({
    from: `"Спорт-авто" <${process.env.SMTP_USER}>`,
    to,
    subject: 'Восстановление пароля — Спорт-авто',
    text: `Здравствуйте${name}!\n\nДля вашей учётной записи запрошен сброс пароля. Задайте новый пароль по ссылке:\n${resetUrl}\n\nСсылка действительна 24 часа. Если вы не ожидали это письмо — просто проигнорируйте его, старый пароль продолжит работать.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px 24px;color:#0a0b0d">
        <h2 style="margin:0 0 16px">Восстановление пароля</h2>
        <p style="margin:0 0 20px;color:#4a4d55">Здравствуйте${name}! Для вашей учётной записи в системе Спорт-авто запрошен сброс пароля.</p>
        <p style="margin:0 0 20px"><a href="${resetUrl}" style="display:inline-block;background:#e4002b;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:600">Задать новый пароль</a></p>
        <p style="margin:24px 0 0;font-size:13px;color:#9498a1">Ссылка действительна 24 часа. Если вы не ожидали это письмо — просто проигнорируйте его, старый пароль продолжит работать.</p>
      </div>
    `,
  })
}

export async function sendOtpEmail(to, code) {
  await transporter.sendMail({
    from: `"Спорт-авто" <${process.env.SMTP_USER}>`,
    to,
    subject: `Код входа: ${code}`,
    text: `Ваш код для входа на avto.komissarovka.ru: ${code}\n\nКод действует 10 минут. Если вы не запрашивали код — просто проигнорируйте это письмо.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:420px;margin:0 auto;padding:32px 24px;color:#0a0b0d">
        <h2 style="margin:0 0 16px">Код для входа</h2>
        <p style="margin:0 0 20px;color:#4a4d55">Введите этот код на сайте, чтобы войти в личный кабинет Спорт-авто.</p>
        <div style="font-size:32px;font-weight:800;letter-spacing:8px;background:#f0f1f3;border-radius:12px;padding:16px 0;text-align:center">${code}</div>
        <p style="margin:20px 0 0;font-size:13px;color:#9498a1">Код действует 10 минут. Если вы не запрашивали код — просто проигнорируйте это письмо.</p>
      </div>
    `,
  })
}
