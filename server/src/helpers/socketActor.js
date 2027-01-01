// Socket Actor Helper
// Purpose: Names whoever is behind a socket for audit entries and logs.
function actorFor(socket) {
  return socket?.data?.user?.username || socket?.id;
}

module.exports = { actorFor };
