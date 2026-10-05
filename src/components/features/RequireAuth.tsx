import { Outlet } from 'react-router-dom'
import { useAuthStore } from '../../store/useAuthStore'
import { LoginScreen } from './LoginScreen'
import { OnboardingScreen } from './OnboardingScreen'

export function RequireAuth() {
  const { user, status } = useAuthStore()

  if (status !== 'ready') {
    return (
      <div className="container-page py-24 text-center text-graphite-400">
        Загрузка…
      </div>
    )
  }

  if (!user) {
    return (
      <div className="container-page">
        <LoginScreen />
      </div>
    )
  }

  if (!user.onboarded) {
    return (
      <div className="container-page">
        <OnboardingScreen />
      </div>
    )
  }

  return <Outlet />
}
