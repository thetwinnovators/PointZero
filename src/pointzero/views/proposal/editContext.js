// The client proposal's edit context (user, 2026-12-07): { onEdit(field, value), locked }
// in the modal; null in the PDF, where every piece of text is plain.
import { createContext } from 'react'

export const EditContext = createContext(null)
