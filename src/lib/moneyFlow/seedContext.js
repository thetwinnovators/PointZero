// src/lib/moneyFlow/seedContext.js
// Provides seedMode boolean + toggleSeed to all Money Flow pages via context.
// MoneyLayout is the provider. Any page calls useSeedMode() to read/toggle.

import { createContext, useContext } from 'react'

export const SeedModeContext = createContext({
  seedMode:   false,
  toggleSeed: () => {},
})

export function useSeedMode() {
  return useContext(SeedModeContext)
}
