// src/pointzero/views/path/outputIcons.js — an icon for each output, shown on
// its tile in Your path in place of the step number (user, 2026-12-03). The
// order stays in the list itself (an ordered list) and in the words above it.

import {
  Target, ListChecks, Building2, Workflow, Network, Crosshair, UserRound, Heart, Briefcase, Route, Flame,
  MousePointerClick, Gem, Lightbulb, Swords, Wrench, Gauge, FileSearch, ClipboardList, MessagesSquare,
  CalendarRange, Database, FileText, Rocket, ScrollText,
} from 'lucide-react'

export const OUTPUT_ICONS = {
  framing: Target,
  tracker: ListChecks,
  businessModel: Building2,
  operations: Workflow,
  stakeholders: Network,
  intents: Crosshair,
  personas: UserRound,
  empathyMap: Heart,
  jobs: Briefcase,
  journey: Route,
  painMap: Flame,
  usability: MousePointerClick,
  valueProp: Gem,
  concepts: Lightbulb,
  competitive: Swords,
  feasibility: Wrench,
  scorecard: Gauge,
  evidence: FileSearch,
  register: ClipboardList,
  interviewGuide: MessagesSquare,
  researchPlan: CalendarRange,
  dataRequest: Database,
  prd: FileText,
  launchKit: Rocket,
  summary: ScrollText,
}

/** The icon for an output; a plain document for one without its own. */
export const outputIcon = (key) => OUTPUT_ICONS[key] ?? FileText
