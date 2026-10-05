import { Outlet } from 'react-router-dom'
import { Header } from './Header'
import { Footer } from './Footer'
import { MobileNav } from './MobileNav'
import { AiAssistant } from '../features/AiAssistant'
import { InstallPrompt } from '../features/InstallPrompt'
import { ToastContainer } from '../ui/Toast'

export function Layout() {
  return (
    <div className="flex min-h-screen flex-col bg-white">
      <Header />
      <main className="flex-1 pb-20 lg:pb-0">
        <Outlet />
      </main>
      <Footer />
      <MobileNav />
      <AiAssistant />
      <InstallPrompt />
      <ToastContainer />
    </div>
  )
}
