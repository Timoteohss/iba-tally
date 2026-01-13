# IBA Tally - Sistema de Controle de Tally para Broadcast

Sistema de controle de tally em tempo real para integração com o switcher de vídeo Sony MCX-500 e dispositivos ESP32. Desenvolvido para ambientes de broadcast ao vivo, permitindo que operadores de câmera visualizem o status de LIVE/PREVIEW diretamente em seus monitores.

![Node.js](https://img.shields.io/badge/Node.js-18+-green)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue)
![React](https://img.shields.io/badge/React-18-61dafb)
![Socket.IO](https://img.shields.io/badge/Socket.IO-4.7-black)

## Visão Geral

```
┌─────────────────┐     ┌─────────────────┐     ┌─────────────────┐
│   Sony MCX-500  │────▶│   Servidor      │────▶│   ESP32 Tally   │
│   (Switcher)    │     │   Node.js       │     │   (Câmera 1-4)  │
└─────────────────┘     └────────┬────────┘     └─────────────────┘
                                 │
                                 ▼
                        ┌─────────────────┐
                        │   Interface Web │
                        │   (Dashboard)   │
                        └─────────────────┘
```

### Como Funciona

1. **MCX-500** → O servidor conecta via WebSocket ao switcher e monitora qual câmera está LIVE (Program) e qual está em PREVIEW (Staging)
2. **Servidor** → Recebe as mudanças de estado e distribui para todos os dispositivos ESP32 conectados
3. **ESP32** → Cada dispositivo é associado a um número de câmera e exibe a cor correspondente:
   - 🔴 **VERMELHO** = Câmera está LIVE (no ar)
   - 🟢 **VERDE** = Câmera está em PREVIEW (próxima)
   - ⚫ **APAGADO** = Câmera em standby

## Tecnologias

| Componente | Tecnologia |
|------------|------------|
| Backend | Node.js, TypeScript, Express, Socket.IO |
| Frontend | React, TypeScript, Vite |
| Hardware | ESP32 (Arduino/PlatformIO) |
| Comunicação | WebSocket (tempo real) |
| Switcher | Sony MCX-500 |

## Estrutura do Projeto

```
iba-tally/
├── packages/
│   ├── shared/          # Tipos e constantes compartilhados
│   ├── server/          # Servidor backend
│   └── client/          # Interface web (React)
├── esp32-client/        # Código do ESP32 (PlatformIO)
└── package.json         # Configuração do monorepo
```

---

## Instalação

### Pré-requisitos

- Node.js 18 ou superior
- npm 9 ou superior
- PlatformIO (para programar o ESP32)

### 1. Clonar o Repositório

```bash
git clone https://github.com/Timoteohss/iba-tally.git
cd iba-tally
```

### 2. Instalar Dependências

```bash
npm install
```

### 3. Compilar o Pacote Compartilhado

```bash
npm run build:shared
```

### 4. Configurar Variáveis de Ambiente

#### Servidor (`packages/server/.env`)

```bash
# Configuração do Servidor
PORT=3000
HOST=0.0.0.0

# CORS (para produção)
NODE_ENV=production
CLIENT_URL=https://seu-dominio.com

# Integração MCX-500
MCX500_ENABLED=true
MCX500_HOST=192.168.18.93
MCX500_PORT=80
MCX500_PASSWORD=sua_senha_mcx500
```

#### Cliente (`packages/client/.env`)

```bash
# URL do Servidor
VITE_SERVER_URL=http://localhost:3000
```

### 5. Iniciar em Desenvolvimento

```bash
npm run dev
```

Isso iniciará:
- **Backend**: `http://localhost:3000`
- **Frontend**: `http://localhost:5173`

---

## Configuração do ESP32

### 1. Abrir no PlatformIO

Abra a pasta `esp32-client/` no VS Code com a extensão PlatformIO instalada.

### 2. Configurar WiFi e Servidor

Edite o arquivo `esp32-client/src/main.cpp`:

```cpp
// ========== CONFIGURAÇÕES ==========
const char* WIFI_SSID = "SuaRedeWiFi";
const char* WIFI_PASSWORD = "SuaSenhaWiFi";
const char* SERVER_HOST = "192.168.1.100";  // IP do servidor
const int SERVER_PORT = 3000;
const char* DEVICE_NAME = "ESP32-Camera-1";

// Número da câmera para tally (1-4)
const int cameraNumber = 1;
```

### 3. Configurar Pinos dos LEDs

```cpp
// Pinos dos LEDs de Tally
const int LED_LIVE = 2;      // LED vermelho (LIVE)
const int LED_PREVIEW = 4;   // LED verde (PREVIEW)
```

### 4. Fazer Upload

Conecte o ESP32 via USB e clique em **Upload** no PlatformIO.

---

## Interface Web

A interface web exibe:

- **Status do Servidor**: Conexão com o backend
- **Status do MCX-500**: Conexão com o switcher
- **Câmera LIVE/PREVIEW**: Indicadores visuais do MCX-500
- **Lista de Dispositivos**: Todos os ESP32 conectados com:
  - Status de conexão (online/offline)
  - Heartbeat (última comunicação)
  - Estado do tally (LIVE/PREVIEW/STANDBY)
  - Número da câmera (editável)

### Captura de Tela

```
┌────────────────────────────────────────────────────────┐
│  TALLY CONTROL                    [●] SERVER  [●] MCX │
│  MCX-500 Integration              [PGM 2] [PVW 3]     │
├────────────────────────────────────────────────────────┤
│                                                        │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐ │
│  │    LIVE      │  │   PREVIEW    │  │   STANDBY    │ │
│  │  Camera 1    │  │  Camera 2    │  │  Camera 3    │ │
│  │  ● ONLINE    │  │  ● ONLINE    │  │  ○ OFFLINE   │ │
│  │  CAM: [1]    │  │  CAM: [2]    │  │  CAM: [3]    │ │
│  └──────────────┘  └──────────────┘  └──────────────┘ │
│                                                        │
├────────────────────────────────────────────────────────┤
│  3 devices │ 2 online                                  │
└────────────────────────────────────────────────────────┘
```

---

## API REST

O servidor também expõe endpoints REST para integração:

| Método | Endpoint | Descrição |
|--------|----------|-----------|
| GET | `/health` | Status do servidor |
| GET | `/api/devices` | Lista todos os dispositivos |
| GET | `/api/devices/:id` | Detalhes de um dispositivo |
| PUT | `/api/devices/:id/camera` | Define número da câmera |
| GET | `/api/mcx500/state` | Estado atual do MCX-500 |
| POST | `/api/mcx500/control` | Controlar MCX-500 |
| POST | `/api/tally` | Atualizar tally manualmente |

### Exemplos

```bash
# Ver estado do MCX-500
curl http://localhost:3000/api/mcx500/state

# Definir câmera de um dispositivo
curl -X PUT http://localhost:3000/api/devices/ESP32-001/camera \
  -H "Content-Type: application/json" \
  -d '{"cameraNumber": 2}'

# Atualizar tally manualmente (sem MCX-500)
curl -X POST http://localhost:3000/api/tally \
  -H "Content-Type: application/json" \
  -d '{"live": 1, "staging": 2}'
```

---

## Eventos WebSocket

### Namespace ESP32 (`/esp32`)

| Evento | Direção | Descrição |
|--------|---------|-----------|
| `esp32:register` | ESP32 → Server | Registrar dispositivo |
| `esp32:heartbeat` | ESP32 → Server | Manter conexão ativa |
| `esp32:state_update` | ESP32 → Server | Atualizar estado |
| `server:command` | Server → ESP32 | Comando para o dispositivo |
| `server:ack` | Server → ESP32 | Confirmação |

### Namespace Cliente (`/client`)

| Evento | Direção | Descrição |
|--------|---------|-----------|
| `server:device_list` | Server → Client | Lista de dispositivos |
| `server:device_update` | Server → Client | Atualização de dispositivo |
| `mcx500:connection` | Server → Client | Status do MCX-500 |
| `mcx500:camera_state` | Server → Client | Câmera LIVE/PREVIEW |

---

## Testar Sem Hardware

Você pode simular um ESP32 usando o console do navegador:

1. Abra a interface web (`http://localhost:5173`)
2. Abra o DevTools (F12) → Console
3. Cole e execute:

```javascript
const script = document.createElement('script');
script.src = 'https://cdn.socket.io/4.7.2/socket.io.min.js';
script.onload = () => {
  const socket = io('http://localhost:3000/esp32');

  socket.on('connect', () => {
    console.log('Conectado! Registrando dispositivo...');
    socket.emit('esp32:register', {
      deviceId: 'teste-001',
      deviceName: 'ESP32 Teste',
      initialState: { tallyState: 'none' },
      cameraNumber: 1
    });
  });

  socket.on('server:command', (data) => {
    console.log('Comando recebido:', data);
  });

  setInterval(() => {
    socket.emit('esp32:heartbeat', { deviceId: 'teste-001' });
  }, 10000);
};
document.head.appendChild(script);
```

---

## Deploy em Produção

### 1. Compilar

```bash
npm run build
```

### 2. Iniciar

```bash
npm run start
```

### 3. Usando PM2 (Recomendado)

```bash
# Instalar PM2
npm install -g pm2

# Iniciar servidor
pm2 start packages/server/dist/index.js --name "tally-server"

# Salvar configuração
pm2 save
pm2 startup
```

### 4. Servir Frontend

O frontend compilado estará em `packages/client/dist/`. Sirva com nginx ou outro servidor web.

Exemplo de configuração nginx:

```nginx
server {
    listen 80;
    server_name tally.seudominio.com;

    # Frontend
    location / {
        root /var/www/tally/packages/client/dist;
        try_files $uri $uri/ /index.html;
    }

    # Proxy para API e WebSocket
    location /socket.io/ {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
    }

    location /api/ {
        proxy_pass http://localhost:3000;
    }
}
```

---

## Solução de Problemas

### MCX-500 não conecta

1. Verifique se o MCX-500 está na mesma rede
2. Confirme o IP: `ping 192.168.18.93`
3. Verifique a senha no `.env`
4. Acesse a interface web do MCX-500 para confirmar que está funcionando

### ESP32 não aparece na interface

1. Verifique os logs do servidor para erros de conexão
2. Confirme que o ESP32 está conectado ao WiFi
3. Verifique se o IP do servidor está correto no código do ESP32
4. Monitore a porta serial do ESP32 para ver logs

### Heartbeat timeout

O servidor marca dispositivos como offline após 30 segundos sem heartbeat. Verifique:
- Conexão WiFi do ESP32
- Intervalo de heartbeat (deve ser < 30s)

---

## Licença

MIT

---

## Contribuição

Contribuições são bem-vindas! Abra uma issue ou pull request.

---

Desenvolvido com ❤️ para a comunidade de broadcast
