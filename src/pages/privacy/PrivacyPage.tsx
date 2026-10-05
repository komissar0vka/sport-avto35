import { Breadcrumbs } from '../../components/ui/Breadcrumbs'

export default function PrivacyPage() {
  return (
    <div className="container-page py-8">
      <Breadcrumbs items={[{ label: 'Главная', to: '/' }, { label: 'Политика конфиденциальности' }]} />
      <h1 className="mt-3 text-3xl font-bold text-graphite-950 sm:text-4xl">Политика конфиденциальности</h1>

      <div className="mt-6 max-w-2xl space-y-5 text-sm leading-relaxed text-graphite-700">
        <p className="rounded-xl bg-warning/10 p-4 text-warning">
          Этот текст — типовой шаблон для запуска функции входа по email. Перед началом реальной обработки персональных
          данных пользователей его должен проверить и утвердить юрист, с учётом 152-ФЗ «О персональных данных» и
          требования о хранении баз данных с персданными граждан РФ на территории России.
        </p>

        <section>
          <h2 className="text-base font-semibold text-graphite-950">1. Оператор персональных данных</h2>
          <p className="mt-1.5">Комиссаров Кирилл, владелец сайта avto.komissarovka.ru (далее — «Оператор»).</p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-graphite-950">2. Какие данные собираются</h2>
          <ul className="mt-1.5 list-disc space-y-1 pl-5">
            <li>Адрес электронной почты — для входа в личный кабинет по одноразовому коду.</li>
            <li>Имя и телефон — если вы указали их в личном кабинете.</li>
            <li>Данные об автомобилях, заказах и записях в сервис — которые вы добавляете сами.</li>
          </ul>
        </section>

        <section>
          <h2 className="text-base font-semibold text-graphite-950">3. Цели обработки</h2>
          <p className="mt-1.5">
            Идентификация пользователя при входе, работа личного кабинета, оформление заказов и записи на сервис,
            начисление бонусов.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-graphite-950">4. Правовое основание</h2>
          <p className="mt-1.5">
            Согласие субъекта персональных данных, которое даётся при регистрации отметкой в форме входа.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-graphite-950">5. Срок хранения</h2>
          <p className="mt-1.5">
            Данные хранятся до тех пор, пока у вас есть учётная запись, либо до отзыва согласия.
          </p>
        </section>

        <section>
          <h2 className="text-base font-semibold text-graphite-950">6. Права пользователя</h2>
          <p className="mt-1.5">
            Вы вправе запросить удаление своих данных, отозвать согласие на обработку и получить информацию о том,
            какие данные о вас хранятся — обратитесь по контактам, указанным на странице «Контакты».
          </p>
        </section>
      </div>
    </div>
  )
}
