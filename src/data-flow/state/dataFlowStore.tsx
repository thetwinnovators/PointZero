// src/data-flow/state/dataFlowStore.tsx
//
// The workspace's state: one dataset, the charts made from it, and what is
// selected.
//
// ── Context and a reducer, not a new state library ───────────────────────────
//
// This repository does not use one, and adding one for a single screen would be
// a dependency the rest of the app has to live with for the benefit of one file.
//
// ── An edit is a new spec, never a mutated one ────────────────────────────────
//
// Every change to a chart produces a fresh object and pushes the old one onto an
// undo stack. That is what makes undo work, and it is also what makes a
// model-proposed edit safe to apply: applying it is the same operation as any
// other edit, and withdrawing it is the same as any other undo.

import {
  createContext, useCallback, useContext, useMemo, useReducer,
  type Dispatch, type ReactNode,
} from 'react'
import type { Dataset, DatasetWarning } from '../types/dataset.js'
import type { ChartSpec } from '../schemas/chartSpec.js'
import { validateChartSpec } from '../schemas/chartSpec.js'

/** How deep undo goes. Past this the oldest step is dropped — the alternative is
 *  a history that grows without limit for a workspace nobody reloads. */
const UNDO_DEPTH = 40

export interface DataFlowState {
  dataset: Dataset | null
  warnings: DatasetWarning[]
  charts: ChartSpec[]
  selectedChartId: string | null
  /** Previous versions of `charts`, newest last. */
  past: ChartSpec[][]
  future: ChartSpec[][]
  /** Set when an edit was refused, so the interface can say what was wrong
   *  rather than appearing to do nothing. */
  lastRefusal: { chartId: string; problems: Array<{ path: string; message: string }> } | null
  /** The saved project this workspace came from, or null when it has never been
   *  saved. Saving an unsaved workspace creates a project; saving a saved one
   *  updates it, rather than quietly making a second copy. */
  projectId: string | null
  projectName: string | null
  /** True when something has changed since the last save. Drives the "unsaved"
   *  mark — a save button that looks the same whether or not there is anything
   *  to save tells nobody anything. */
  dirty: boolean
}

export const initialState: DataFlowState = {
  dataset: null,
  warnings: [],
  charts: [],
  selectedChartId: null,
  past: [],
  future: [],
  lastRefusal: null,
  projectId: null,
  projectName: null,
  dirty: false,
}

export type DataFlowAction =
  | { type: 'loadDataset'; dataset: Dataset; warnings: DatasetWarning[] }
  | { type: 'openProject'; dataset: Dataset; warnings: DatasetWarning[]; charts: ChartSpec[];
      projectId: string; projectName: string }
  | { type: 'projectSaved'; projectId: string; projectName: string }
  | { type: 'clearDataset' }
  | { type: 'addChart'; spec: ChartSpec; select?: boolean }
  | { type: 'replaceChart'; spec: ChartSpec }
  | { type: 'removeChart'; chartId: string }
  | { type: 'selectChart'; chartId: string | null }
  | { type: 'reorderCharts'; ids: string[] }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'dismissRefusal' }

const remember = (s: DataFlowState): Pick<DataFlowState, 'past' | 'future'> => ({
  past: [...s.past, s.charts].slice(-UNDO_DEPTH),
  // A new edit ends the redo branch: keeping it would let a reader step forward
  // into a version that no longer follows from what is on screen.
  future: [],
})

export function reducer(state: DataFlowState, action: DataFlowAction): DataFlowState {
  switch (action.type) {
    case 'loadDataset':
      // A new dataset means the existing charts describe fields that may not
      // exist. Starting clean is the honest outcome; silently keeping them
      // would leave charts of nothing. It also detaches from any saved project:
      // different data is a different project, not an edit to this one.
      return {
        ...initialState,
        dataset: action.dataset,
        warnings: action.warnings,
      }

    case 'openProject':
      // Opened, not edited — so nothing is dirty until something changes.
      return {
        ...initialState,
        dataset: action.dataset,
        warnings: action.warnings,
        charts: action.charts,
        selectedChartId: action.charts[0]?.id ?? null,
        projectId: action.projectId,
        projectName: action.projectName,
      }

    case 'projectSaved':
      return {
        ...state,
        projectId: action.projectId,
        projectName: action.projectName,
        dirty: false,
      }

    case 'clearDataset':
      return initialState

    case 'addChart':
      return {
        ...state,
        ...remember(state),
        charts: [...state.charts, action.spec],
        selectedChartId: action.select === false ? state.selectedChartId : action.spec.id,
        lastRefusal: null,
        dirty: true,
      }

    case 'replaceChart': {
      // The gate again, on the way in. An edit from anywhere — a control, a
      // pasted spec, a model — is checked against the dataset it claims to
      // describe before it can replace something that renders.
      if (!state.dataset) return state
      const check = validateChartSpec(action.spec, state.dataset.fields)
      if (!check.ok) {
        return {
          ...state,
          lastRefusal: { chartId: action.spec.id, problems: check.problems },
        }
      }
      if (!state.charts.some((c) => c.id === action.spec.id)) return state
      return {
        ...state,
        ...remember(state),
        charts: state.charts.map((c) => (c.id === action.spec.id ? check.spec : c)),
        lastRefusal: null,
        dirty: true,
      }
    }

    case 'removeChart': {
      if (!state.charts.some((c) => c.id === action.chartId)) return state
      const charts = state.charts.filter((c) => c.id !== action.chartId)
      return {
        ...state,
        ...remember(state),
        charts,
        selectedChartId: state.selectedChartId === action.chartId
          ? charts[0]?.id ?? null
          : state.selectedChartId,
        lastRefusal: null,
        dirty: true,
      }
    }

    case 'selectChart':
      return { ...state, selectedChartId: action.chartId }

    case 'reorderCharts': {
      const byId = new Map(state.charts.map((c) => [c.id, c]))
      const next = action.ids.map((id) => byId.get(id)).filter((c): c is ChartSpec => Boolean(c))
      // Anything the caller left out keeps its place at the end rather than
      // disappearing because a list was built wrong.
      for (const c of state.charts) if (!action.ids.includes(c.id)) next.push(c)
      return { ...state, ...remember(state), charts: next, dirty: true }
    }

    case 'undo': {
      const previous = state.past[state.past.length - 1]
      if (!previous) return state
      return {
        ...state,
        charts: previous,
        past: state.past.slice(0, -1),
        future: [state.charts, ...state.future].slice(0, UNDO_DEPTH),
        selectedChartId: previous.some((c) => c.id === state.selectedChartId)
          ? state.selectedChartId
          : previous[0]?.id ?? null,
        lastRefusal: null,
        dirty: true,
      }
    }

    case 'redo': {
      const next = state.future[0]
      if (!next) return state
      return {
        ...state,
        charts: next,
        past: [...state.past, state.charts].slice(-UNDO_DEPTH),
        future: state.future.slice(1),
        selectedChartId: next.some((c) => c.id === state.selectedChartId)
          ? state.selectedChartId
          : next[0]?.id ?? null,
        lastRefusal: null,
        dirty: true,
      }
    }

    case 'dismissRefusal':
      return { ...state, lastRefusal: null }

    default:
      return state
  }
}

interface Store {
  state: DataFlowState
  dispatch: Dispatch<DataFlowAction>
  selectedChart: ChartSpec | null
  canUndo: boolean
  canRedo: boolean
  /** Charts whose fields no longer exist in the dataset. Empty in normal use;
   *  non-empty means something was loaded that the charts do not match, and the
   *  workspace says so rather than rendering them wrong. */
  orphanedCharts: ChartSpec[]
}

const DataFlowContext = createContext<Store | null>(null)

export function DataFlowProvider({
  children,
  initial,
}: { children: ReactNode; initial?: Partial<DataFlowState> }) {
  const [state, dispatch] = useReducer(reducer, { ...initialState, ...initial })

  const selectedChart = useMemo(
    () => state.charts.find((c) => c.id === state.selectedChartId) ?? null,
    [state.charts, state.selectedChartId],
  )

  const orphanedCharts = useMemo(() => {
    if (!state.dataset) return []
    const fields = state.dataset.fields
    return state.charts.filter((c) => !validateChartSpec(c, fields).ok)
  }, [state.charts, state.dataset])

  const value = useMemo<Store>(() => ({
    state,
    dispatch,
    selectedChart,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    orphanedCharts,
  }), [state, selectedChart, orphanedCharts])

  return <DataFlowContext.Provider value={value}>{children}</DataFlowContext.Provider>
}

export function useDataFlow(): Store {
  const ctx = useContext(DataFlowContext)
  if (!ctx) throw new Error('useDataFlow must be used inside a DataFlowProvider')
  return ctx
}

/** The actions a screen actually calls, named for what they do. */
export function useDataFlowActions() {
  const { dispatch } = useDataFlow()
  return useMemo(() => ({
    loadDataset: (dataset: Dataset, warnings: DatasetWarning[]) =>
      dispatch({ type: 'loadDataset', dataset, warnings }),
    openProject: (
      dataset: Dataset, warnings: DatasetWarning[], charts: ChartSpec[],
      projectId: string, projectName: string,
    ) => dispatch({ type: 'openProject', dataset, warnings, charts, projectId, projectName }),
    projectSaved: (projectId: string, projectName: string) =>
      dispatch({ type: 'projectSaved', projectId, projectName }),
    clearDataset: () => dispatch({ type: 'clearDataset' }),
    addChart: (spec: ChartSpec, select = true) => dispatch({ type: 'addChart', spec, select }),
    replaceChart: (spec: ChartSpec) => dispatch({ type: 'replaceChart', spec }),
    removeChart: (chartId: string) => dispatch({ type: 'removeChart', chartId }),
    selectChart: (chartId: string | null) => dispatch({ type: 'selectChart', chartId }),
    reorderCharts: (ids: string[]) => dispatch({ type: 'reorderCharts', ids }),
    undo: () => dispatch({ type: 'undo' }),
    redo: () => dispatch({ type: 'redo' }),
    dismissRefusal: () => dispatch({ type: 'dismissRefusal' }),
  }), [dispatch])
}

/** A stable callback that applies a partial change to a chart. The merge happens
 *  here so no caller has to remember to spread the existing spec. */
export function useEditChart() {
  const { state, dispatch } = useDataFlow()
  return useCallback((chartId: string, change: Partial<ChartSpec>) => {
    const current = state.charts.find((c) => c.id === chartId)
    if (!current) return
    dispatch({ type: 'replaceChart', spec: { ...current, ...change, id: chartId } })
  }, [state.charts, dispatch])
}
