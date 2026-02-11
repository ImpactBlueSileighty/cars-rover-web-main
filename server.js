const express = require('express');
const app = express();
const http = require('http').Server(app);
const io = require('socket.io')(http);
const { spawn } = require('child_process');
const fs = require('fs');

// --- НАСТРОЙКИ GPIO (PIGPIO) ---
// Внимание: для работы pigpio скрипт нужно запускать через SUDO
let Gpio;
try {
    Gpio = require('pigpio').Gpio;
} catch (e) {
    console.warn("⚠️ Библиотека pigpio не найдена (вы не на RPi?). Запущен режим эмуляции.");
    Gpio = null;
}

// Конфигурация пинов (BCM номера)
// Подключи драйвер моторов (L298N или аналогичный) к этим пинам
const MOTOR_LEFT_F = 17;  // Вперед левый
const MOTOR_LEFT_B = 18;  // Назад левый
const MOTOR_RIGHT_F = 22; // Вперед правый
const MOTOR_RIGHT_B = 23; // Назад правый

// Инициализация пинов (если мы на RPi)
const motors = {
    lf: Gpio ? new Gpio(MOTOR_LEFT_F, {mode: Gpio.OUTPUT}) : null,
    lb: Gpio ? new Gpio(MOTOR_LEFT_B, {mode: Gpio.OUTPUT}) : null,
    rf: Gpio ? new Gpio(MOTOR_RIGHT_F, {mode: Gpio.OUTPUT}) : null,
    rb: Gpio ? new Gpio(MOTOR_RIGHT_B, {mode: Gpio.OUTPUT}) : null
};

// Функция управления мотором (speed от 0 до 255)
function setMotor(pinFwd, pinBack, speed) {
    if (!Gpio) return;
    
    if (speed > 0) {
        pinFwd.pwmWrite(speed);
        pinBack.pwmWrite(0);
    } else if (speed < 0) {
        pinFwd.pwmWrite(0);
        pinBack.pwmWrite(Math.abs(speed));
    } else {
        pinFwd.pwmWrite(0);
        pinBack.pwmWrite(0);
    }
}

// --- ВЕБ-СЕРВЕР ---

// Раздаем статику (html, css, js, картинки) из текущей папки
app.use(express.static(__dirname));

// Маршрут для видеопотока (MJPEG)
app.get('/video_feed', (req, res) => {
    res.writeHead(200, {
        'Content-Type': 'multipart/x-mixed-replace; boundary=frame',
        'Cache-Control': 'no-cache',
        'Connection': 'close',
        'Pragma': 'no-cache'
    });

    // Запускаем libcamera-vid (стандарт для RPi 5 / Module 3)
    // -t 0: бесконечно, --inline: заголовки в потоке, -n: без превью
    const camera = spawn('libcamera-vid', [
        '-t', '0',
        '--inline',
        '--width', '640',
        '--height', '480',
        '--framerate', '30',
        '--codec', 'mjpeg',
        '-o', '-'
    ]);

    camera.stdout.on('data', (data) => {
        res.write(`--frame\r\nContent-Type: image/jpeg\r\nContent-Length: ${data.length}\r\n\r\n`);
        res.write(data);
        res.write('\r\n');
    });

    camera.stderr.on('data', (data) => {
        // Логи камер можно скрыть, чтобы не мусорить
        // console.error(`Camera error: ${data}`);
    });

    req.on('close', () => {
        camera.kill();
        console.log('Client disconnected from video stream');
    });
});

// --- SOCKET.IO (УПРАВЛЕНИЕ И ТЕЛЕМЕТРИЯ) ---

io.on('connection', (socket) => {
    console.log('User connected via Socket.IO');

    // Обработка управления (WASD)
    socket.on('control_command', (data) => {
        const { key, status } = data;
        const speed = 200; // Скорость (0-255)

        // Логика "Танковое управление" или простое
        // Здесь простая реализация:
        
        let leftSpeed = 0;
        let rightSpeed = 0;

        // Если клавиша нажата
        if (status === 'down') {
            switch(key) {
                case 'w': // Вперед
                    leftSpeed = speed;
                    rightSpeed = speed;
                    break;
                case 's': // Назад
                    leftSpeed = -speed;
                    rightSpeed = -speed;
                    break;
                case 'a': // Разворот влево
                    leftSpeed = -speed;
                    rightSpeed = speed;
                    break;
                case 'd': // Разворот вправо
                    leftSpeed = speed;
                    rightSpeed = -speed;
                    break;
            }
        }
        // Если клавиша отпущена - стоп (в реальности нужна более сложная логика хранения состояния кнопок)
        // Но для MVP "нажал-едет, отпустил-стоит" это сработает, 
        // если в клиенте (JS) мы отправляем 'down' при нажатии и 'up' при отпускании.
        
        // ВНИМАНИЕ: Для полноценного WASD (одновременное нажатие W+D)
        // нужно хранить состояние всех клавиш (pressedKeys = {w: true, a: false...})
        // и вычислять скорость на основе комбинации.
        
        console.log(`Command: ${key} -> ${status}`);
        
        // Применяем к моторам (если статус up - то 0, если down - то скорость)
        // Упрощенная логика для теста:
        if (status === 'up') {
            setMotor(motors.lf, motors.lb, 0);
            setMotor(motors.rf, motors.rb, 0);
        } else {
            setMotor(motors.lf, motors.lb, leftSpeed);
            setMotor(motors.rf, motors.rb, rightSpeed);
        }
    });

    socket.on('disconnect', () => {
        console.log('User disconnected');
        // Остановка робота при потере связи (SAFETY FIRST!)
        setMotor(motors.lf, motors.lb, 0);
        setMotor(motors.rf, motors.rb, 0);
    });
});

// --- ТЕЛЕМЕТРИЯ (ЦИКЛ) ---

function getCpuTemp() {
    try {
        const temp = fs.readFileSync('/sys/class/thermal/thermal_zone0/temp');
        return (parseInt(temp) / 1000).toFixed(1);
    } catch {
        return "N/A";
    }
}

setInterval(() => {
    const telemetry = {
        voltage: (12.0 + Math.random() * 0.5).toFixed(1), // Заглушка, нужен ADC (ADS1115)
        speed: 0.0, // Нужны энкодеры для реальности
        temp: getCpuTemp(),
        signal: -75 // Можно получить через парсинг AT команд модема
    };
    
    io.emit('telemetry_data', telemetry);
}, 1000); // Отправка раз в секунду

// --- ЗАПУСК ---
const PORT = 3000; // Или 5000, как в HTML
http.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
    console.log(`Video stream available at http://localhost:${PORT}/video_feed`);
});