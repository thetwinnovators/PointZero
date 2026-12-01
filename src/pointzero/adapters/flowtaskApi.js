// Stand-in for src/flowtask/flowtaskApi.js in the PointZero build.
// FlowTask is a FlowAgent app. PointZero hides "create tasks" and offers the
// checklist as text instead (decision D5); if anything still calls this, it
// fails with a message rather than reaching for a service that is not there.
const unavailable = async () => { throw new Error('FlowTask is not part of PointZero — copy the checklist instead.') }
export const listTasks = unavailable
export const createTask = unavailable
export const getTask = unavailable
export const updateTask = unavailable
export const enableTask = unavailable
export const disableTask = unavailable
export const runNow = unavailable
export const getTaskRuns = unavailable
export const getRunDetail = unavailable
export const retryRun = unavailable
export const getInbox = unavailable
export const getCalendar = unavailable
