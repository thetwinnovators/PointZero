import { useStoreSelector } from '../../store/useStore.js'
import MoneyFlowOnboarding from '../moneyFlow/MoneyFlowOnboarding.jsx'
import MoneyFlowLanding from '../moneyFlow/MoneyFlowLanding.jsx'

export default function MoneyOverview() {
  const onboarding = useStoreSelector(s => s.moneyFlowOnboarding)
  if (!onboarding?.completedAt) {
    return <MoneyFlowOnboarding />
  }
  return <MoneyFlowLanding />
}
