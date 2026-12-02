// Provider payloads and consumer callbacks must not escape socket event handlers.
export function parseProviderEvent(raw) {
  if (Buffer.byteLength(raw) > 2_000_000) throw Error('Provider event too large.');
  const value = JSON.parse(raw.toString());
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid provider event.');
  return value;
}

export function stopTransport(socket) {
  // A WebSocket close handshake can leave media flowing until its timeout.
  // Terminal quota/cancellation/error paths need an immediate transport stop.
  try {
    if (typeof socket.terminate === 'function') socket.terminate();
    else socket.close();
  } catch { /* A failed close must not prevent usage finalization. */ }
}

export function notifyConsumer(callback, event, onFailure) {
  try {
    const result = callback(event);
    if (result && typeof result.then === 'function') result.catch(onFailure);
  } catch { onFailure(); }
}
