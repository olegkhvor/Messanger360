let ws;
let myId = null;
let activeChatId = 'general';

const chatHistories = { general: [] };
const unreadCounts = { general: 0 };

const $loginOverlay = document.getElementById('login-overlay');
const $nameInput    = document.getElementById('name-input');
const $loginBtn     = document.getElementById('login-btn');
const $app          = document.getElementById('app');
const $themeToggle  = document.getElementById('theme-toggle');

const $myId       = document.getElementById('my-id');
const $peers      = document.getElementById('peers');
const $select     = document.getElementById('target-peer');
const $messages   = document.getElementById('messages');
const $textInput  = document.getElementById('text-input');
const $sendText   = document.getElementById('send-text');
const $fileInput  = document.getElementById('file-input');
const $recordBtn  = document.getElementById('record-btn');
const $recStatus  = document.getElementById('record-status');

const $videoBtn       = document.getElementById('video-call-btn');
const $audioBtn       = document.getElementById('audio-call-btn');
const $screenBtn      = document.getElementById('screen-share-btn');
const $videoContainer = document.getElementById('video-container');
const $audioContainer = document.getElementById('audio-container');
const $localVideo     = document.getElementById('local-video');
const $remoteVideo    = document.getElementById('remote-video');
const $remoteAudio    = document.getElementById('remote-audio');
const $endVideoBtn    = document.getElementById('end-video-btn');
const $endAudioBtn    = document.getElementById('end-audio-btn');

let myName = localStorage.getItem('lan_myName') || null;
let localVideoStream = null;
let localAudioStream = null;
let localScreenStream = null;
let localMicStream = null;
const peers = new Map();
const incomingFiles = new Map();
const CHUNK_SIZE = 16 * 1024;

/* ==== Логин и Тема ==== */
const savedTheme = localStorage.getItem('lan_theme') || 'light';
document.documentElement.setAttribute('data-theme', savedTheme);
$themeToggle.textContent = savedTheme === 'dark' ? '☀️' : '🌙';

$themeToggle.onclick = () => {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('lan_theme', next);
  $themeToggle.textContent = next === 'dark' ? '☀️' : '🌙';
};

if (myName) {
  startApp();
} else {
  $loginOverlay.style.display = 'flex';
  $nameInput.focus();
}

$loginBtn.onclick = () => {
  const name = $nameInput.value.trim().replace(/\s+/g, '_');
  if (!name) return alert('Введите имя!');
  myName = name;
  localStorage.setItem('lan_myName', myName);
  startApp();
};

$nameInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $loginBtn.click();
});

function startApp() {
  $loginOverlay.style.display = 'none';
  $app.style.display = 'flex';
  $myId.textContent = myName;
  connectWebSocket();
}

/* ==== WebSocket ==== */
function connectWebSocket() {
  const safeName = encodeURIComponent(myName);
  ws = new WebSocket(`wss://${location.hostname}:${location.port || 3000}/ws?name=${safeName}`);

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'get-history' }));
  };

  ws.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }

    if (msg.signal && msg.from) {
      handleSignal(msg.from, msg.signal);
      return;
    }

    switch (msg.type) {
      case 'init':
        myId = msg.id;
        $myId.textContent = myId;
        break;
      case 'peer-list':
        updatePeerList(msg.peers);
        break;
      case 'history':
        chatHistories['general'] = msg.messages.map(m => {
          return { type: m.type, sender: m.sender, content: m.content, url: m.url, meta: m.meta };
        });
        if (activeChatId === 'general') renderChat('general');
        break;
      case 'general-message':
        handleNewMessage('general', { type: 'text', sender: msg.sender, content: msg.content });
        break;
      case 'general-file-end':
        handleNewMessage('general', { type: 'file', sender: msg.sender, url: msg.url, meta: msg.meta });
        break;
    }
  };

  ws.onclose = () => { $myId.textContent = 'офлайн'; };
}

/* ==== Логика сообщений и индикаторов ==== */
function handleNewMessage(chatId, msgObj) {
  if (!chatHistories[chatId]) chatHistories[chatId] = [];
  chatHistories[chatId].push(msgObj);

  if (activeChatId === chatId) {
    renderMessage(msgObj);
  } else {
    unreadCounts[chatId] = (unreadCounts[chatId] || 0) + 1;
    refreshDropdown();
  }
}

function renderChat(chatId) {
  $messages.innerHTML = '';
  const history = chatHistories[chatId] || [];

  if (chatId === 'general') addSystem('🌍 Общий чат');
  else addSystem(`💬 Приватный чат с ${chatId}`);

  history.forEach(msg => renderMessage(msg));
  $messages.scrollTop = $messages.scrollHeight;
}

function renderMessage(msg) {
  const isOwn = msg.sender === myId;

  if (msg.type === 'text') {
    if (isOwn) addText(msg.content, 'own');
    else addText(`${msg.sender}: ${msg.content}`, 'other');
  } else if (msg.type === 'file') {
    let html = '';
    const mime = msg.meta.mime || '';
    if (mime.startsWith('image/')) html = `<img src="${msg.url}">`;
    else if (mime.startsWith('video/')) html = `<video controls src="${msg.url}"></video>`;
    else if (mime.startsWith('audio/')) html = `<audio controls src="${msg.url}"></audio>`;
    else html = `📎 <a href="${msg.url}" download="${msg.meta.name}">${msg.meta.name}</a>`;

    addHtml(isOwn ? html : `<div style="font-size:0.75rem;margin-bottom:4px;opacity:0.7;">${msg.sender}</div>${html}`, isOwn ? 'own' : 'file');
  }
}

/* ==== Список пользователей ==== */
function updatePeerList(ids) {
  const others = ids.filter((id) => id !== myId);
  $peers.textContent = others.length ? others.join(', ') : 'никого';
  window.currentPeers = others;
  refreshDropdown();
}

function refreshDropdown() {
  const others = window.currentPeers || [];
  const prev = $select.value;
  $select.innerHTML = '';

  let totalUnread = 0;

  const genUnread = unreadCounts['general'] || 0;
  totalUnread += genUnread;
  const genOpt = document.createElement('option');
  genOpt.value = 'general';
  genOpt.textContent = (genUnread > 0 ? '🔵 ' : '🌍 ') + 'Общий чат' + (genUnread > 0 ? ` (${genUnread})` : '');
  $select.appendChild(genOpt);

  others.forEach((id) => {
    const unread = unreadCounts[id] || 0;
    totalUnread += unread;
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = (unread > 0 ? '🔵 ' : '👤 ') + id + (unread > 0 ? ` (${unread})` : '');
    $select.appendChild(opt);
  });

  if (others.includes(prev) || prev === 'general') {
    $select.value = prev;
  }

  const badge = document.getElementById('total-unread-badge');
  if (totalUnread > 0) {
    badge.textContent = totalUnread;
    badge.style.display = 'block';
  } else {
    badge.style.display = 'none';
  }
}

$select.onchange = () => {
  const target = $select.value;
  activeChatId = target;

  unreadCounts[target] = 0;
  refreshDropdown();

  if (target === 'general') {
    ws.send(JSON.stringify({ type: 'get-history' }));
  } else {
    if (!peers.has(target)) createPeer(target, true);
    else renderChat(target);
  }
};

/* ==== WebRTC Логика ==== */
function createPeer(targetId, initiator) {
  if (peers.has(targetId)) return peers.get(targetId);

  const peer = new SimplePeer({
    initiator,
    trickle: true,
    config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
    preferCodec: 'H264' // опционально (SimplePeer игнорирует неизвестные опции)
  });

  peer.on('signal', (s) => {
    ws.send(JSON.stringify({ target: targetId, signal: s }));
  });

  peer.on('connect', () => {
    if (activeChatId === targetId) addSystem(`✅ Соединение установлено`);
    if (!chatHistories[targetId]) chatHistories[targetId] = [];
    if (activeChatId === targetId) renderChat(targetId);
  });

  peer.on('data', (d) => handleIncomingData(d, targetId));

  peer.on('error', (err) => {
    if (activeChatId === targetId) addSystem(`❌ Ошибка с ${targetId}: ${err.message}`);
  });

  peer.on('close', () => {
    peers.delete(targetId);
    endCall();
    if (activeChatId === targetId) addSystem(`🔌 Соединение с ${targetId} закрыто`);
  });

  peer.on('stream', async (stream) => {
    const hasVideo = stream.getVideoTracks().length > 0;

    if (hasVideo) {
      $videoContainer.style.display = 'flex';
      $remoteVideo.srcObject = stream;
      try { await $remoteVideo.play(); } catch (e) {}
    } else {
      $audioContainer.style.display = 'flex';
      $remoteAudio.srcObject = stream;
      try { await $remoteAudio.play(); } catch (e) {}
    }

    if (!localVideoStream && !localAudioStream && !localScreenStream) {
      try {
        const constraints = hasVideo ? { video: true, audio: true } : { audio: true };
        let myStream;

        try {
          myStream = await navigator.mediaDevices.getUserMedia(constraints);
        } catch (err) {
          console.warn('Камера не найдена, пробуем только микрофон...', err);
          myStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          $localVideo.style.display = 'none';
        }

        if (hasVideo && myStream.getVideoTracks().length > 0) {
          localVideoStream = myStream;
          $localVideo.srcObject = localVideoStream;
        } else {
          localAudioStream = myStream;
          $localVideo.style.display = 'none';
        }

        peer.addStream(myStream);
      } catch (err) {
        console.error('Нет доступа к медиаустройствам:', err);
        addSystem('⚠️ У вас нет доступа к микрофону. Вы можете только смотреть.');
      }
    }
  });

  peers.set(targetId, peer);

  // --- Оптимизация задержки ---
  peer.on('connect', () => {
    if (!peer._pc) return;

    peer._pc.getReceivers().forEach(receiver => {
      if (receiver.track.kind === 'video') {
        try {
          receiver.jitterBufferTarget = 50;
          console.log("Установлен jitterBufferTarget = 50ms");
        } catch (e) {
          console.warn("Не удалось установить jitterBufferTarget:", e);
        }
      }
    });

    if (peer._pc.getSenders) {
      peer._pc.getSenders().forEach(sender => {
        if (sender.track && sender.track.kind === 'video') {
          try {
            const params = sender.getParameters();
            if (params.encodings && params.encodings.length > 0) {
              params.encodings[0].active = true;
            }
          } catch (e) {
            console.warn("Не удалось настроить параметры отправителя:", e);
          }
        }
      });
    }
  });

  return peer;
}

function handleSignal(fromId, signal) {
  let peer = peers.get(fromId);
  if (!peer) peer = createPeer(fromId, false);
  peer.signal(signal);
}

/* ==== Приём файлов и текста (P2P) ==== */
function handleIncomingData(raw, senderId) {
  if (raw instanceof ArrayBuffer || raw instanceof Uint8Array) {
    const buf = raw instanceof Uint8Array ? raw : new Uint8Array(raw);

    try {
      const text = new TextDecoder().decode(buf);
      if (text.startsWith('{') && text.endsWith('}')) {
        processJsonMessage(JSON.parse(text), senderId);
        return;
      }
    } catch (e) {}

    if (buf.byteLength < 2) return;
    const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const idLen = view.getUint16(0);
    if (buf.byteLength < 2 + idLen) return;

    const fileId = new TextDecoder().decode(buf.subarray(2, 2 + idLen));
    const chunk = buf.slice(2 + idLen);

    const entry = incomingFiles.get(fileId);
    if (entry) entry.chunks.push(chunk);
    return;
  }

  if (typeof raw === 'string') {
    try { processJsonMessage(JSON.parse(raw), senderId); } catch (e) {}
  }
}

function processJsonMessage(msg, senderId) {
  switch (msg.type) {
    case 'text':
      handleNewMessage(senderId, { type: 'text', sender: senderId, content: msg.content });
      break;
    case 'file-start':
      incomingFiles.set(msg.fileId, { meta: msg.meta, chunks: [] });
      break;
    case 'file-end':
      finalizeFile(msg.fileId, senderId);
      break;
  }
}

function finalizeFile(fileId, senderId) {
  const entry = incomingFiles.get(fileId);
  if (!entry) return;
  incomingFiles.delete(fileId);

  const blob = new Blob(entry.chunks, { type: entry.meta.mime || 'application/octet-stream' });
  const url = URL.createObjectURL(blob);

  handleNewMessage(senderId, { type: 'file', sender: senderId, url: url, meta: entry.meta });
}

/* ==== Отправка ==== */
function getActivePeer() {
  const id = $select.value;
  if (id === 'general') return null;
  if (!id || !peers.has(id)) return null;
  const peer = peers.get(id);
  if (!peer.connected) return null;
  return peer;
}

function sendText() {
  const text = $textInput.value.trim();
  if (!text) return;

  const myMsg = { type: 'text', sender: myId, content: text };

  if (activeChatId === 'general') {
    ws.send(JSON.stringify({ type: 'general-message', content: text }));
  } else {
    const peer = getActivePeer();
    if (!peer) return alert('Соединение еще не установлено.');
    peer.send(JSON.stringify({ type: 'text', content: text }));
  }

  handleNewMessage(activeChatId, myMsg);
  $textInput.value = '';
  $textInput.focus();
}

function sendFile(file) {
  const myMsg = { type: 'file', sender: myId, url: URL.createObjectURL(file), meta: { name: file.name, mime: file.type } };

  if (activeChatId === 'general') {
    const fileId = Date.now().toString();
    const reader = new FileReader();

    reader.onload = () => {
      const base64 = reader.result.split(',')[1];
      ws.send(JSON.stringify({ type: 'general-file-start', fileId, meta: { name: file.name, mime: file.type, size: file.size } }));
      const WS_CHUNK_SIZE = 32 * 1024;
      for (let i = 0; i < base64.length; i += WS_CHUNK_SIZE) {
        ws.send(JSON.stringify({ type: 'general-file-chunk', fileId, chunk: base64.slice(i, i + WS_CHUNK_SIZE) }));
      }
      ws.send(JSON.stringify({ type: 'general-file-end', fileId }));
    };
    reader.readAsDataURL(file);
    handleNewMessage('general', myMsg);
    return;
  }

  const peer = getActivePeer();
  if (!peer) return alert('Соединение не установлено.');

  const fileId = Math.random().toString(36).slice(2, 11);
  peer.send(JSON.stringify({ type: 'file-start', fileId, meta: { name: file.name, mime: file.type, size: file.size } }));

  let offset = 0;
  const reader = new FileReader();

  function next() {
    if (offset >= file.size) {
      peer.send(JSON.stringify({ type: 'file-end', fileId }));
      handleNewMessage(activeChatId, myMsg);
      return;
    }
    const end = Math.min(offset + CHUNK_SIZE, file.size);
    reader.onload = () => {
      const arrayBuffer = reader.result;
      const idBytes = new TextEncoder().encode(fileId);
      const combined = new Uint8Array(2 + idBytes.length + arrayBuffer.byteLength);
      new DataView(combined.buffer).setUint16(0, idBytes.length);
      combined.set(idBytes, 2);
      combined.set(new Uint8Array(arrayBuffer), 2 + idBytes.length);

      peer.send(combined);
      offset = end;
      next();
    };
    reader.readAsArrayBuffer(file.slice(offset, end));
  }
  next();
}

let mediaRecorder = null;
let audioChunks = [];

async function toggleRecording() {
  if (mediaRecorder && mediaRecorder.state === 'recording') {
    mediaRecorder.stop();
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    mediaRecorder = new MediaRecorder(stream);
    audioChunks = [];

    mediaRecorder.ondataavailable = (e) => { if (e.data.size > 0) audioChunks.push(e.data); };

    mediaRecorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(audioChunks, { type: 'audio/webm' });
      sendFile(new File([blob], `voice-${Date.now()}.webm`, { type: 'audio/webm' }));
      $recordBtn.textContent = '🎤 Запись';
      $recordBtn.classList.remove('danger');
      $recordBtn.classList.add('secondary');
      $recStatus.textContent = '';
    };

    mediaRecorder.start();
    $recordBtn.textContent = '⏹ Стоп';
    $recordBtn.classList.remove('secondary');
    $recordBtn.classList.add('danger');
    $recStatus.textContent = '● Запись...';
  } catch (err) {
    alert('Нет доступа к микрофону: ' + err.message);
  }
}

/* ==== Звонки и Экран ==== */
function limitBitrate(peer, maxBitrate) {
  if (peer && peer._pc) {
    peer._pc.getSenders().forEach(sender => {
      if (sender.track && sender.track.kind === 'video') {
        const params = sender.getParameters();
        if (!params.encodings || params.encodings.length === 0) {
          params.encodings = [{}];
        }
        params.encodings[0].maxBitrate = maxBitrate;
        sender.setParameters(params).catch(e => console.error('Ошибка установки битрейта:', e));
      }
    });
  }
}

function endCall() {
  if (localVideoStream) {
    localVideoStream.getTracks().forEach(t => t.stop());
    localVideoStream = null;
  }
  if (localAudioStream) {
    localAudioStream.getTracks().forEach(t => t.stop());
    localAudioStream = null;
  }
  if (localScreenStream) {
    localScreenStream.getTracks().forEach(t => t.stop());
    localScreenStream = null;
  }
  if (localMicStream) {
    localMicStream.getTracks().forEach(t => t.stop());
    localMicStream = null;
  }

  $localVideo.srcObject = null;
  $remoteVideo.srcObject = null;
  $remoteAudio.srcObject = null;

  $localVideo.style.display = 'block';
  $remoteVideo.style.display = 'block';

  let placeholder = document.getElementById('share-placeholder');
  if (placeholder) placeholder.style.display = 'none';

  $remoteVideo.muted = false;
  $videoContainer.style.display = 'none';
  $audioContainer.style.display = 'none';
}

$videoBtn.onclick = async () => {
  if (activeChatId === 'general') return alert('В общем чате нет звонков.');
  const peer = getActivePeer();
  if (!peer) return alert('Соединение еще не установлено!');
  if (localVideoStream || localAudioStream || localScreenStream) return alert('Вы уже в звонке или трансляции');

  try {
    localVideoStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { max: 24 } },
      audio: true
    });
    $videoContainer.style.display = 'flex';
    $localVideo.srcObject = localVideoStream;
    peer.addStream(localVideoStream);

    limitBitrate(peer, 1500000);
  } catch (err) { alert('Нет доступа к камере:\n' + err.message); }
};

$audioBtn.onclick = async () => {
  if (activeChatId === 'general') return alert('В общем чате нет звонков.');
  const peer = getActivePeer();
  if (!peer) return alert('Соединение еще не установлено!');
  if (localVideoStream || localAudioStream || localScreenStream) return alert('Вы уже в звонке');

  try {
    localAudioStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    $audioContainer.style.display = 'flex';
    peer.addStream(localAudioStream);
  } catch (err) { alert('Нет доступа к микрофону:\n' + err.message); }
};

$screenBtn.onclick = async () => {
  if (activeChatId === 'general') return alert('В общем чате нет звонков.');
  const peer = getActivePeer();
  if (!peer) return alert('Соединение еще не установлено!');

  if (localVideoStream || localAudioStream || localScreenStream) {
    endCall();
  }

  if (!navigator.mediaDevices.getDisplayMedia) {
    return alert('Ваш браузер не поддерживает демонстрацию экрана.');
  }

  try {
    const screenStream = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: { max: 15 } },
      audio: true
    });

    localMicStream = await navigator.mediaDevices.getUserMedia({ audio: true });

    const combinedTracks = [
      ...screenStream.getVideoTracks(),
      ...screenStream.getAudioTracks(),
      ...localMicStream.getAudioTracks()
    ];
    localScreenStream = new MediaStream(combinedTracks);

    $videoContainer.style.display = 'flex';

    $remoteVideo.style.display = 'none';

    let placeholder = document.getElementById('share-placeholder');
    if (!placeholder) {
      placeholder = document.createElement('div');
      placeholder.id = 'share-placeholder';
      placeholder.style.cssText = 'color: white; text-align: center; display: flex; flex-direction: column; align-items: center; justify-content: center; height: 100%; gap: 15px; position: absolute; inset: 0; z-index: 5;';
      placeholder.innerHTML = '<div style="font-size: 5rem;">🖥️</div><h2 style="font-weight: 500;">Вы демонстрируете экран</h2><p style="color: #888;">Собеседник видит вашу трансляцию</p>';
      document.querySelector('.video-wrapper').appendChild(placeholder);
    }
    placeholder.style.display = 'flex';

    if (!localVideoStream) $localVideo.style.display = 'none';

    peer.addStream(localScreenStream);
    limitBitrate(peer, 2000000);

    screenStream.getVideoTracks()[0].onended = () => {
      endCall();
    };

    addSystem(`🖥️ Вы начали демонстрацию экрана со звуком`);
  } catch (err) {
    console.log('Демонстрация отменена или ошибка:', err);
  }
};

$endVideoBtn.onclick = endCall;
$endAudioBtn.onclick = endCall;

/* ==== UI-хелперы ==== */
function addText(text, type) {
  const div = document.createElement('div');
  div.className = `msg ${type}`;
  div.textContent = text;
  $messages.appendChild(div);
  $messages.scrollTop = $messages.scrollHeight;
}

function addHtml(html, type) {
  const div = document.createElement('div');
  div.className = `msg ${type}`;
  div.innerHTML = html;
  $messages.appendChild(div);
  $messages.scrollTop = $messages.scrollHeight;
}

function addSystem(text) {
  const div = document.createElement('div');
  div.className = 'msg system';
  div.textContent = text;
  $messages.appendChild(div);
  $messages.scrollTop = $messages.scrollHeight;
}

$sendText.onclick = sendText;

$textInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); sendText(); }
});

$fileInput.onchange = () => {
  const f = $fileInput.files[0];
  if (!f) return;
  sendFile(f);
  $fileInput.value = '';
};

$recordBtn.onclick = toggleRecording;