// Подключение к серверу (автоматически определяет хост/порт)
// Если запускаешь локально, это будет localhost:5000
const socket = io();

const statusText = document.getElementById('status-text');
const statusBox = document.getElementById('connection-box');
const noSignalMsg = document.getElementById('no-signal-msg');
const videoStream = document.getElementById('video-stream');

// --- 1. Управление соединением ---

socket.on('connect', () => {
    logSystem("Connected to Robot Server");
    statusText.innerText = "CONNECTED";
    statusBox.classList.remove('disconnected');
    statusBox.classList.add('connected');
    
    // Включаем видео (ссылка на поток)
    noSignalMsg.style.display = 'none';
    videoStream.src = "/video_feed"; 
});

socket.on('disconnect', () => {
    logSystem("Connection Lost!");
    statusText.innerText = "DISCONNECTED";
    statusBox.classList.remove('connected');
    statusBox.classList.add('disconnected');
    
    noSignalMsg.style.display = 'block';
});

// --- 2. Прием Телеметрии от Робота ---
// Ожидаем событие 'telemetry_data' от Python сервера
socket.on('telemetry_data', (data) => {
    // data = { voltage: 12.4, speed: 0.5, temp: 42, signal: -80 }
    
    // Батарея
    document.getElementById('voltage-val').innerText = data.voltage + ' V';
    // Расчет процента (примерно для 3S Li-ion: 12.6V = 100%, 9.6V = 0%)
    let percent = Math.min(100, Math.max(0, ((data.voltage - 9.6) / 3.0) * 100)).toFixed(0);
    document.getElementById('battery-percent').innerText = percent;
    document.getElementById('battery-fill').style.width = percent + '%';

    // Скорость и прочее
    document.getElementById('speed-val').innerText = data.speed;
    document.getElementById('cpu-temp').innerText = data.temp + '°C';
    document.getElementById('signal-val').innerText = data.signal + ' dBm';
});

// --- 3. Управление (WASD) ---

const keys = { w: false, a: false, s: false, d: false };

document.addEventListener('keydown', (e) => {
    const key = e.key.toLowerCase();
    if (keys.hasOwnProperty(key) && !keys[key]) {
        keys[key] = true;
        updateKeyVisual(key, true);
        socket.emit('control_command', { key: key, status: 'down' });
    }
});

document.addEventListener('keyup', (e) => {
    const key = e.key.toLowerCase();
    if (keys.hasOwnProperty(key)) {
        keys[key] = false;
        updateKeyVisual(key, false);
        socket.emit('control_command', { key: key, status: 'up' });
    }
});

function updateKeyVisual(key, isActive) {
    const btn = document.getElementById(`btn-${key}`);
    if(isActive) btn.classList.add('active');
    else btn.classList.remove('active');
}

// --- Логгер ---
function logSystem(msg) {
    const box = document.getElementById('console-log');
    const div = document.createElement('div');
    div.className = 'log-line';
    const time = new Date().toLocaleTimeString('ru-RU');
    div.innerText = `[${time}] ${msg}`;
    box.prepend(div);
}