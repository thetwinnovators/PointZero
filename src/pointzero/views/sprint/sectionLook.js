// src/pointzero/views/sprint/sectionLook.js — how Sections look on a page.
// 'panel' (Problem definition, user, 2026-12-06): each Section is the shared TrayPanel, a
// white panel with its pills and actions on the header over a grey tray of
// white cards. 'open' (the default): a heading row over the content.

import { createContext } from 'react'

export const SectionLook = createContext('open')
