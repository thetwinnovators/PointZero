// src/pointzero/design/components/classic.js — the landing look.
//
// Home and sign-in keep the look they had before the project-page restyle
// (user, 2026-12-05: "do not change the landing/homepage"). TechFrame's
// `classic` prop sets this context and the `pz-classic` class; Button reads the
// context for its secondary and destructive styles, tokens.css resets the card
// shadow under the class.
import { createContext } from 'react'

export const ClassicContext = createContext(false)
