// src/pointzero/views/sprint/railContext.js — true when the stage rail lists
// this tab's sub-tabs (core/stages.js, user 2026-12-09), so the tab does not
// show its own bar of them too (no control twice on a screen).
import { createContext } from 'react'

export const InRail = createContext(false)
