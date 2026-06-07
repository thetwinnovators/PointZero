import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStoreSelector } from '../../store/useStore.js'
import MoneyFlowLanding from '../moneyFlow/MoneyFlowLanding.jsx'

export default function MoneyOverview() {
  const navigate = useNavigate()
  const onboarding = useStoreSelector(s => s.moneyFlowOnboarding)
  // isUnlocked: completed old 6-step flow (completedAt set) OR completed v2 step 4+ (unlockedDashboard)
  const isUnlocked = !!onboarding?.completedAt || !!onboarding?.unlockedDashboard

  useEffect(() => {
    if (!isUnlocked) navigate('/money-flow/onboarding', { replace: true })
  }, [isUnlocked, navigate])

  if (!isUnlocked) return null
  // Show banner when unlocked via v2 but not fully finished
  const showBanner = !!onboarding?.unlockedDashboard && !onboarding?.completedAt
  return <MoneyFlowLanding onboardingBanner={showBanner} />
}
