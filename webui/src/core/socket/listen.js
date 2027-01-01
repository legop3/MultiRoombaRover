// Socket Listener Helper
// Purpose: Registers a map of socket handlers and returns one function that removes them all.
export function listen(socket, handlers) {
  const entries = Object.entries(handlers);
  entries.forEach(([event, handler]) => socket.on(event, handler));
  return () => entries.forEach(([event, handler]) => socket.off(event, handler));
}
