// Stand-in for src/lib/chatPanelState.js in the PointZero build.
// The real one dispatches `fm-chat-inject` for the Flow.AI chat launcher,
// which PointZero does not include. Nothing listens, so nothing is sent.
export function openChatWithMessage() {}
export function openChatProactive() {}
