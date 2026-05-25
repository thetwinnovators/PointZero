import { useMemo } from 'react'
import { useSeed } from './useSeed.js'
import { useStoreSelector } from './useStore.js'
import { buildGraph } from '../lib/graph/buildGraph.js'
import { generatePositions } from '../lib/graph/nodePositions.js'

export function useGraph() {
  const seed = useSeed()
  const userTopics    = useStoreSelector(s => s.userTopics)
  const documents     = useStoreSelector(s => s.documents)
  const manualContent = useStoreSelector(s => s.manualContent)
  const memoryEntries = useStoreSelector(s => s.memoryEntries)
  const saves         = useStoreSelector(s => s.saves)
  const views         = useStoreSelector(s => s.views)
  const follows       = useStoreSelector(s => s.follows)

  return useMemo(() => {
    const { nodes, edges } = buildGraph(seed, {
      userTopics, documents, manualContent, memoryEntries, saves, views, follows,
    })
    const positioned = generatePositions(nodes)
    return { nodes: positioned, edges }
  }, [seed, userTopics, documents, manualContent, memoryEntries, saves, views, follows])
}
