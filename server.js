const path = require('path');
const https = require('https');
const fs = require('fs');
const express = require('express');
const WebSocket = require('ws');

const PORT = 3000;
const app = express();

const uploadsDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });

app.use(express.static(path.join(__dirname, 'public')));

// Убедитесь, что имена файлов сертификата ваши!
const server = https.createServer({
  key: fs.readFileSync('localhost+3-key.pem'),
  cert: fs.readFileSync('localhost+3.pem')
}, app);

const wss = new WebSocket.Server({ server, path: '/ws' });
const peers = new Map();
let chatHistory = [];
const incomingGeneralFiles = new Map();

function broadcast(obj, excludeId = null) {
  const str = JSON.stringify(obj);
  for (const [id, ws] of peers.entries()) {
    if (id !== excludeId && ws.readyState === WebSocket.OPEN) ws.send(str);
  }
}

function broadcastPeerList() {
  broadcast({ type: 'peer-list', peers: Array.from(peers.keys()) });
}

wss.on('connection', (ws, req) => {
  const urlParams = new URLSearchParams(req.url.split('?')[1]);
  let id = urlParams.get('name');

  if (!id || peers.has(id)) id = Math.random().toString(36).slice(2, 6).toUpperCase();

  ws.id = id;
  peers.set(id, ws);
  console.log(`[+] ${id} connected (total: ${peers.size})`);

  ws.send(JSON.stringify({ type: 'init', id }));
  broadcastPeerList();

  ws.on('message', (raw) => {
    let data;
    try { data = JSON.parse(raw); } catch { return; }

    // --- Общий чат ---
    if (data.type === 'get-history') {
      ws.send(JSON.stringify({ type: 'history', messages: chatHistory }));
      return;
    }

    if (data.type === 'general-message') {
      const msgObj = { type: 'text', sender: id, content: data.content };
      chatHistory.push(msgObj);
      if (chatHistory.length > 50) chatHistory.shift();
      // Отправляем всем КРОМЕ отправителя
      broadcast({ type: 'general-message', ...msgObj }, id);
      return;
    }

    if (data.type === 'general-file-start') {
      const safeName = Date.now() + '_' + data.meta.name.replace(/[^a-zA-Z0-9.]/g, '_');
      const filePath = path.join(uploadsDir, safeName);
      const stream = fs.createWriteStream(filePath);
      incomingGeneralFiles.set(data.fileId, { stream, meta: data.meta, url: '/uploads/' + safeName });
      return;
    }

    if (data.type === 'general-file-chunk') {
      const entry = incomingGeneralFiles.get(data.fileId);
      if (entry) entry.stream.write(Buffer.from(data.chunk, 'base64'));
      return;
    }

    if (data.type === 'general-file-end') {
      const entry = incomingGeneralFiles.get(data.fileId);
      if (entry) {
        entry.stream.end();
        incomingGeneralFiles.delete(data.fileId);
        const msgObj = { type: 'file', sender: id, url: entry.url, meta: entry.meta };
        chatHistory.push(msgObj);
        if (chatHistory.length > 50) chatHistory.shift();
        // Отправляем всем КРОМЕ отправителя
        broadcast({ type: 'general-file-end', ...msgObj }, id);
      }
      return;
    }

    // --- Логика P2P (WebRTC) ---
    if (!data.target) return;
    const target = peers.get(data.target);
    if (target && target.readyState === WebSocket.OPEN) {
      target.send(JSON.stringify({ ...data, from: id }));
    }
  });

  ws.on('close', () => {
    peers.delete(id);
    console.log(`[-] ${id} disconnected (total: ${peers.size})`);
    broadcastPeerList();
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`➡  Open on PC:  https://localhost:${PORT}`);
  console.log(`➡  Open on phone: https://<YOUR_LAN_IP>:${PORT}`);
});