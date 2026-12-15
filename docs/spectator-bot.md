# Simple spectator bot

A spectator bot connects to the rover server with Socket.IO. It can receive the current session, read chat, and send messages that are visually tagged as bot messages.

## Install

Create a small Node.js project and install the Socket.IO client:

```bash
npm install socket.io-client immutable-json-patch
```

## Example bot

Create `bot.js`:

```js
import { immutableJSONPatch } from 'immutable-json-patch';
import { io } from 'socket.io-client';

// Replace this with the public URL of the MultiRoombaRover server.
const socket = io('https://your-rover-server.example', {
  // Match the transports supported by the server while retaining polling as a
  // fallback for networks or proxies that do not allow WebSocket connections.
  transports: ['websocket', 'polling'],
});

// Socket.IO acknowledgements use callbacks. This small wrapper turns them into
// promises so setup failures and rejected chat messages are easy to handle.
function emitWithAck(event, payload) {
  return new Promise((resolve, reject) => {
    socket.emit(event, payload, (response = {}) => {
      if (response.error) {
        reject(new Error(response.error));
        return;
      }

      resolve(response);
    });
  });
}

socket.on('connect', async () => {
  console.log('Connected:', socket.id);

  try {
    // Set the name that will appear beside this connection and its messages.
    await emitWithAck('nickname:set', {
      nickname: 'My spectator bot',
    });

    // Ask the server to make this passive connection a spectator. Performing
    // this after every connection also restores the role after a reconnect.
    await emitWithAck('session:setRole', {
      role: 'spectator',
    });

    console.log('Connected as a spectator');
  } catch (error) {
    console.error('Spectator setup failed:', error.message);
  }
});

let session;
let revision;
let awaitingSnapshot = false;
socket.on('session:sync', (snapshot, nextRevision) => {
  session = snapshot;
  revision = nextRevision;
  awaitingSnapshot = false;
  console.log('Server mode:', session.mode);
});

socket.on('session:patch', ({ revision: nextRevision, operations }) => {
  if (awaitingSnapshot) return;
  if (session && nextRevision === revision + 1) {
    session = immutableJSONPatch(session, operations);
    revision = nextRevision;
    return;
  }
  awaitingSnapshot = true;
  socket.emit('session:resync');
});

// chat:init contains the recent chat history available when the bot connects.
socket.on('chat:init', (messages) => {
  console.log('Recent chat:', messages);
});

// chat:message fires whenever a new message is broadcast, including messages
// sent by this bot itself.
socket.on('chat:message', (message) => {
  console.log(`${message.nickname || 'Unknown'}: ${message.text}`);
});

socket.on('disconnect', (reason) => {
  session = undefined;
  revision = undefined;
  awaitingSnapshot = false;
  console.log('Disconnected:', reason);
});

// Setting bot to true adds the normal bot tag to the displayed chat message.
// It does not grant the connection any additional permissions.
function sendBotMessage(text) {
  return emitWithAck('chat:send', {
    text,
    bot: true,
  });
}

// Send one example message after the connection has had time to finish setup.
// A real bot would call sendBotMessage from its own message-handling logic.
setTimeout(() => {
  sendBotMessage('Hello from my spectator bot!').catch((error) => {
    console.error('Message failed:', error.message);
  });
}, 5000);
```

Run it with:

```bash
node bot.js
```

## Reading server mode

Read `session.mode` from the locally updated session. Its possible values are
`open`, `turns`, `admin`, and `lockdown`. Each connection receives a full snapshot
on connect and at a staggered interval of four to six minutes. Between snapshots,
apply each batch of JSON Patch operations in order. Request a fresh snapshot if
a revision is missing.

`session.mode` is the server-wide mode; `session.role` is this connection's role
(such as `spectator`), and `session.operatingMode` is a separate connection field.
Use `session.mode` when answering chat questions about the server's current mode.

## Events used

- `nickname:set` sets the bot's visible nickname.
- `session:setRole` changes the connection to a spectator.
- `session:sync` provides the latest complete session state.
- `session:patch` provides incremental changes and the next revision.
- `session:resync` requests a fresh snapshot for this connection.
- `chat:init` provides recent chat history after connecting.
- `chat:message` provides new chat messages.
- `chat:send` sends a chat message. Include `bot: true` to give it the bot tag. Any sender can include `hidden: true` to hide the message by default. The chat panel’s **Show hidden** button reveals it. Clients still receive it through `chat:message` and `chat:init`.

The server can reject spectator access or a chat message. Always check the acknowledgement callback, as the example does, so those errors are not silently ignored.
