import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup, configure } from '@testing-library/react'

// The whole suite runs in parallel; under load a lazily loaded page can take
// longer than Testing Library's 1 s default to appear. 3 s keeps findBy and
// waitFor honest without failing on a busy machine.
configure({ asyncUtilTimeout: 3000 })

afterEach(() => {
  cleanup()
})