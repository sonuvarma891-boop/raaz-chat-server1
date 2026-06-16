const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: '*',
    methods: ['GET', 'POST']
  }
});

app.use(cors());
app.use(express.json());

// ── Health check (Railway/Render ping) ──
app.get('/', (req, res) => {
  res.json({
    status: 'ok',
    name: 'Raaz Chat Server',
    online: Object.keys(io.sockets.sockets).length,
    waiting: waitingQueue.length,
    pairs: activePairs.size
  });
});

// ── State ──
let waitingQueue = [];           // sockets waiting for a partner
const activePairs = new Map();   // socketId → partnerSocketId

const EMOJIS = ['🦊','🦉','🐺','🐱','🦋','🐧','🦁','🐻','🦄','🐸','🦅','🐬'];
const NAMES  = ['Shadow','Wanderer','NightOwl','Curious','Anon','Ghost','Phantom','Echo','Nova','Spark'];

function randomName() {
  const n = NAMES[Math.floor(Math.random() * NAMES.length)];
  const d = Math.floor(Math.random() * 90) + 10;
  return `${n}_${d}`;
}
function randomEmoji() {
  return EMOJIS[Math.floor(Math.random() * EMOJIS.length)];
}

io.on('connection', (socket) => {
  console.log(`[+] Connected: ${socket.id}`);

  // ── Join queue ──
  socket.on('find_stranger', (data) => {
    // Assign identity
    socket.stranger = {
      name: randomName(),
      emoji: randomEmoji(),
      interests: data?.interests || []
    };

    // Remove from any existing pair
    leaveCurrentPair(socket);

    // Try to match
    if (waitingQueue.length > 0) {
      const partner = waitingQueue.shift();

      // Pair them
      activePairs.set(socket.id, partner.id);
      activePairs.set(partner.id, socket.id);

      // Notify both
      socket.emit('matched', {
        partnerName: partner.stranger.name,
        partnerEmoji: partner.stranger.emoji
      });
      partner.emit('matched', {
        partnerName: socket.stranger.name,
        partnerEmoji: socket.stranger.emoji
      });

      console.log(`[~] Paired: ${socket.id} ↔ ${partner.id}`);
    } else {
      waitingQueue.push(socket);
      socket.emit('waiting');
      console.log(`[…] Waiting: ${socket.id} (queue: ${waitingQueue.length})`);
    }
  });

  // ── Send message ──
  socket.on('message', (text) => {
    const partnerId = activePairs.get(socket.id);
    if (!partnerId) return;
    const partner = io.sockets.sockets.get(partnerId);
    if (partner) {
      partner.emit('message', { text, time: Date.now() });
    }
  });

  // ── Typing indicator ──
  socket.on('typing', (isTyping) => {
    const partnerId = activePairs.get(socket.id);
    if (!partnerId) return;
    const partner = io.sockets.sockets.get(partnerId);
    if (partner) partner.emit('partner_typing', isTyping);
  });

  // ── Skip / next stranger ──
  socket.on('skip', () => {
    leaveCurrentPair(socket);
    // Re-queue
    waitingQueue.push(socket);
    socket.emit('waiting');
  });

  // ── Disconnect ──
  socket.on('disconnect', () => {
    console.log(`[-] Disconnected: ${socket.id}`);
    leaveCurrentPair(socket);
    waitingQueue = waitingQueue.filter(s => s.id !== socket.id);
  });

  function leaveCurrentPair(sock) {
    const partnerId = activePairs.get(sock.id);
    if (partnerId) {
      activePairs.delete(sock.id);
      activePairs.delete(partnerId);
      const partner = io.sockets.sockets.get(partnerId);
      if (partner) {
        partner.emit('partner_left');
      }
    }
  }
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`🚀 Raaz Chat Server running on port ${PORT}`);
});
