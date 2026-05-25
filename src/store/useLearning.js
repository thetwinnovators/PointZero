import { useMemo } from 'react'
import { useSeed } from './useSeed.js'
import { useStoreSelector } from './useStore.js'
import { computePatterns } from '../lib/graph/pattern.js'

export function useLearning() {
  const seed = useSeed()
  const saves   = useStoreSelector(s => s.saves)
  const follows = useStoreSelector(s => s.follows)
  const views   = useStoreSelector(s => s.views)

  return useMemo(
    () => computePatterns(seed, { saves, follows, views }),
    [seed, saves, follows, views]
  )
}
