// Stand-in for src/store/directDocumentStorage.js in the PointZero build.
// The real module writes into FlowAgent's Knowledge store (the flowagent.v1
// localStorage blob). PointZero keeps Launch Kit content on the sprint itself
// (item.buildKit) and saveKitDocument short-circuits before reaching here; if
// anything does, it fails loudly instead of writing another app's data.
export function addDocumentDirect() {
  throw new Error('The Knowledge document store is not part of PointZero.')
}
