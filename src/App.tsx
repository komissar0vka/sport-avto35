import { lazy, Suspense, useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { Layout } from './components/layout/Layout'
import { RequireAuth } from './components/features/RequireAuth'
import { useAuthStore } from './store/useAuthStore'
import { useFavoritesStore } from './store/useFavoritesStore'

const HomePage = lazy(() => import('./pages/HomePage'))
const CatalogPage = lazy(() => import('./pages/catalog/CatalogPage'))
const CategoryPage = lazy(() => import('./pages/catalog/CategoryPage'))
const ProductPage = lazy(() => import('./pages/product/ProductPage'))
const AutoPage = lazy(() => import('./pages/auto/AutoPage'))
const AutoSelectPage = lazy(() => import('./pages/auto/AutoSelectPage'))
const AutoDetailPage = lazy(() => import('./pages/auto/AutoDetailPage'))
const VinSearchPage = lazy(() => import('./pages/auto/VinSearchPage'))
const ServicePage = lazy(() => import('./pages/service/ServicePage'))
const ServiceDetailPage = lazy(() => import('./pages/service/ServiceDetailPage'))
const ServiceBookingPage = lazy(() => import('./pages/service/ServiceBookingPage'))
const ServiceLocationPage = lazy(() => import('./pages/service/ServiceLocationPage'))
const ShopsPage = lazy(() => import('./pages/shops/ShopsPage'))
const ShopDetailPage = lazy(() => import('./pages/shops/ShopDetailPage'))
const OffersPage = lazy(() => import('./pages/offers/OffersPage'))
const DeliveryPage = lazy(() => import('./pages/delivery/DeliveryPage'))
const BusinessPage = lazy(() => import('./pages/business/BusinessPage'))
const BusinessFleetPage = lazy(() => import('./pages/business/BusinessFleetPage'))
const AccountPage = lazy(() => import('./pages/account/AccountPage'))
const AccountCarsPage = lazy(() => import('./pages/account/AccountCarsPage'))
const AccountOrdersPage = lazy(() => import('./pages/account/AccountOrdersPage'))
const AccountOrderDetailPage = lazy(() => import('./pages/account/AccountOrderDetailPage'))
const AccountServiceHistoryPage = lazy(() => import('./pages/account/AccountServiceHistoryPage'))
const AccountBookingsPage = lazy(() => import('./pages/account/AccountBookingsPage'))
const AccountBonusesPage = lazy(() => import('./pages/account/AccountBonusesPage'))
const AccountFavoritesPage = lazy(() => import('./pages/account/AccountFavoritesPage'))
const AccountDocumentsPage = lazy(() => import('./pages/account/AccountDocumentsPage'))
const AccountSettingsPage = lazy(() => import('./pages/account/AccountSettingsPage'))
const BlogPage = lazy(() => import('./pages/blog/BlogPage'))
const ArticlePage = lazy(() => import('./pages/blog/ArticlePage'))
const AboutPage = lazy(() => import('./pages/about/AboutPage'))
const ContactsPage = lazy(() => import('./pages/contacts/ContactsPage'))
const CartPage = lazy(() => import('./pages/cart/CartPage'))
const CheckoutPage = lazy(() => import('./pages/checkout/CheckoutPage'))
const SearchPage = lazy(() => import('./pages/search/SearchPage'))
const PrivacyPage = lazy(() => import('./pages/privacy/PrivacyPage'))
const NotFoundPage = lazy(() => import('./pages/NotFoundPage'))

const AdminLoginPage = lazy(() => import('./pages/admin/AdminLoginPage'))
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout'))
const AdminProductsPage = lazy(() => import('./pages/admin/AdminProductsPage'))
const AdminFitmentPage = lazy(() => import('./pages/admin/AdminFitmentPage'))
const FitmentReviewPage = lazy(() => import('./pages/admin/FitmentReviewPage'))
const AdminOrdersPage = lazy(() => import('./pages/admin/AdminOrdersPage'))
const AdminContentPage = lazy(() => import('./pages/admin/AdminContentPage'))
const AdminSettingsPage = lazy(() => import('./pages/admin/AdminSettingsPage'))
const AdminEmployeesPage = lazy(() => import('./pages/admin/AdminEmployeesPage'))
const AdminSchedulePage = lazy(() => import('./pages/admin/AdminSchedulePage'))
const AdminScheduleOverviewPage = lazy(() => import('./pages/admin/AdminScheduleOverviewPage'))
const AdminBookingsPage = lazy(() => import('./pages/admin/AdminBookingsPage'))
const AdminPushPage = lazy(() => import('./pages/admin/AdminPushPage'))
const AdminInvitePage = lazy(() => import('./pages/admin/AdminInvitePage'))
const StoLayout = lazy(() => import('./pages/sto/StoLayout'))
const StoNewLayout = lazy(() => import('./pages/sto-new/StoNewLayout'))
const StoDeskPage = lazy(() => import('./pages/sto-new/DeskPage'))
const StoNewBookingsPage = lazy(() => import('./pages/sto-new/NewBookingsPage'))
const StoRecordsPage = lazy(() => import('./pages/sto-new/RecordsPage'))
const StoClientsPage = lazy(() => import('./pages/sto-new/ClientsPage'))
const StoServicesPage = lazy(() => import('./pages/sto-new/ServicesPage'))
const StoBranchPage = lazy(() => import('./pages/sto-new/BranchPage'))
const StoChatsPage = lazy(() => import('./pages/sto-new/ChatsPage'))
const StoSchedulePage = lazy(() => import('./pages/sto-new/SchedulePage'))
const StoStaffPage = lazy(() => import('./pages/sto-new/StaffPage'))
const StoHistoryPage = lazy(() => import('./pages/sto-new/HistoryPage'))
const StoUsersPage = lazy(() => import('./pages/sto-new/UsersPage'))
const StoTerminalPage = lazy(() => import('./pages/sto-new/TerminalPage'))
const StoInvitePage = lazy(() => import('./pages/sto-new/InvitePage'))

const ManagerLayout = lazy(() => import('./pages/manager/ManagerLayout'))
const ManagerDashboardPage = lazy(() => import('./pages/manager/ManagerDashboardPage'))
const ManagerCatalogPage = lazy(() => import('./pages/manager/ManagerCatalogPage'))
const ManagerProductPage = lazy(() => import('./pages/manager/ManagerProductPage'))

function PageFallback() {
  return (
    <div className="container-page py-24">
      <div className="mx-auto h-8 w-40 animate-pulse rounded-lg bg-graphite-100" />
    </div>
  )
}

const IS_STO_HOST = typeof window !== 'undefined' && window.location.hostname.startsWith('sto.')

function StoApp() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="/login" element={<AdminLoginPage redirectTo="/" title="Спорт-авто · Записи в СТО" />} />
          <Route path="/invite/:token" element={<StoInvitePage />} />
          <Route path="/" element={<StoLayout />}>
            <Route index element={<AdminBookingsPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
            <Route path="employees" element={<AdminEmployeesPage />} />
            <Route path="schedule" element={<AdminScheduleOverviewPage />} />
            <Route path="schedule/:masterId" element={<AdminSchedulePage />} />
          </Route>
          {/* Trial redesign of the СТО workspace — runs alongside the routes above. */}
          <Route path="/testnewdesign" element={<StoNewLayout />}>
            <Route index element={<StoDeskPage />} />
            <Route path="new" element={<StoNewBookingsPage />} />
            <Route path="bookings" element={<StoRecordsPage />} />
            <Route path="clients" element={<StoClientsPage />} />
            <Route path="chats" element={<StoChatsPage />} />
            <Route path="services" element={<StoServicesPage />} />
            <Route path="staff" element={<StoStaffPage />} />
            <Route path="history" element={<StoHistoryPage />} />
            <Route path="users" element={<StoUsersPage />} />
            <Route path="terminal" element={<StoTerminalPage />} />
            <Route path="branch" element={<StoBranchPage />} />
            <Route path="schedule" element={<StoSchedulePage />} />
            <Route path="schedule/:masterId" element={<AdminSchedulePage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}

export default function App() {
  const initAuth = useAuthStore((s) => s.init)
  const authStatus = useAuthStore((s) => s.status)
  const authUser = useAuthStore((s) => s.user)
  const initFavorites = useFavoritesStore((s) => s.init)

  useEffect(() => {
    if (!IS_STO_HOST) initAuth()
  }, [initAuth])

  useEffect(() => {
    if (!IS_STO_HOST && authStatus === 'ready') initFavorites(!!authUser)
  }, [authStatus, authUser, initFavorites])

  if (IS_STO_HOST) return <StoApp />

  return (
    <BrowserRouter>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route path="admin/login" element={<AdminLoginPage />} />
          <Route path="admin/invite/:token" element={<AdminInvitePage />} />

          <Route path="manager/login" element={<AdminLoginPage redirectTo="/manager" title="Кабинет менеджера" />} />
          <Route path="manager" element={<ManagerLayout />}>
            <Route index element={<ManagerDashboardPage />} />
            <Route path="catalog" element={<ManagerCatalogPage />} />
            <Route path="products/:id" element={<ManagerProductPage />} />
          </Route>
          <Route path="fitment-review" element={<FitmentReviewPage />} />
          <Route path="admin" element={<AdminLayout />}>
            <Route index element={<Navigate to="/admin/bookings" replace />} />
            <Route path="bookings" element={<AdminBookingsPage />} />
            <Route path="products" element={<AdminProductsPage />} />
            <Route path="fitment" element={<AdminFitmentPage />} />
            <Route path="orders" element={<AdminOrdersPage />} />
            <Route path="content" element={<AdminContentPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
            <Route path="employees" element={<AdminEmployeesPage />} />
            <Route path="schedule" element={<AdminScheduleOverviewPage />} />
            <Route path="schedule/:masterId" element={<AdminSchedulePage />} />
            <Route path="push" element={<AdminPushPage />} />
          </Route>

          <Route element={<Layout />}>
            <Route index element={<HomePage />} />

            <Route path="catalog" element={<CatalogPage />} />
            <Route path="catalog/:category" element={<CategoryPage />} />
            <Route path="product/:id" element={<ProductPage />} />

            <Route path="auto" element={<AutoPage />} />
            <Route path="auto/select" element={<AutoSelectPage />} />
            <Route path="auto/:id" element={<AutoDetailPage />} />
            <Route path="vin-search" element={<VinSearchPage />} />

            <Route path="service" element={<ServicePage />} />
            <Route path="service/booking" element={<ServiceBookingPage />} />
            <Route path="service/:service" element={<ServiceDetailPage />} />
            <Route path="service/location/:location" element={<ServiceLocationPage />} />

            <Route path="shops" element={<ShopsPage />} />
            <Route path="shops/:id" element={<ShopDetailPage />} />

            <Route path="offers" element={<OffersPage />} />
            <Route path="delivery" element={<DeliveryPage />} />

            <Route path="business" element={<BusinessPage />} />
            <Route path="business/fleet" element={<BusinessFleetPage />} />

            <Route path="account" element={<RequireAuth />}>
              <Route index element={<AccountPage />} />
              <Route path="cars" element={<AccountCarsPage />} />
              <Route path="orders" element={<AccountOrdersPage />} />
              <Route path="orders/:id" element={<AccountOrderDetailPage />} />
              <Route path="service-history" element={<AccountServiceHistoryPage />} />
              <Route path="bookings" element={<AccountBookingsPage />} />
              <Route path="bonuses" element={<AccountBonusesPage />} />
              <Route path="favorites" element={<AccountFavoritesPage />} />
              <Route path="documents" element={<AccountDocumentsPage />} />
              <Route path="settings" element={<AccountSettingsPage />} />
            </Route>

            <Route path="blog" element={<BlogPage />} />
            <Route path="blog/:article" element={<ArticlePage />} />

            <Route path="about" element={<AboutPage />} />
            <Route path="contacts" element={<ContactsPage />} />

            <Route path="cart" element={<CartPage />} />
            <Route path="checkout" element={<CheckoutPage />} />

            <Route path="search" element={<SearchPage />} />
            <Route path="privacy" element={<PrivacyPage />} />

            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  )
}
