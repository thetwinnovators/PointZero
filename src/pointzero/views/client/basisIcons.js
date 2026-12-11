// src/pointzero/views/client/basisIcons.js — the icon for each place a fact can
// come from, shared by BasisBadge and the Define source chip.

import { MessageSquareQuote, Globe, CircleHelp, CircleDashed, CircleSlash } from 'lucide-react'

export const BASIS_ICON = { 'known-client': MessageSquareQuote, 'known-public': Globe, assumed: CircleHelp, unknown: CircleDashed, unavailable: CircleSlash }
