# Binance Hedge Bot

Auto-hedging bot for Binance Futures. When you open a trade, it instantly places the opposite position of the same size, then sets Stop-Loss and Take-Profit on both legs automatically.

---

## How it works

1. You open a LONG → bot places a SHORT of the same size (and vice versa)
2. Both legs get a Stop-Loss at **50%** of position value (configurable)
3. Both legs get an auto Take-Profit at **40%** (configurable). Your manual target is **50%**
4. You can close either leg manually from the dashboard at any time
5. The live dashboard updates in real time via WebSocket

---

## Quick Start

### 1. Install Node.js
```
https://nodejs.org  (v18 or higher)
```

### 2. Install dependencies
```bash
npm install
```

### 3. Configure credentials
```bash
cp .env.example .env
nano .env        # or open in any text editor
```

Fill in:
```
BINANCE_API_KEY=your_key
BINANCE_API_SECRET=your_secret
TESTNET=true        # ← start here, then switch to false for live
```

### 4. Binance API key requirements
- Go to https://www.binance.com → Account → API Management
- Create a new key
- Enable **Futures** trading permission
- Restrict to your server's IP (recommended)
- Do NOT enable withdrawal permission

### 5. Run the bot
```bash
npm start
```

Open your browser: **http://localhost:3000**

---

## Configuration (in .env)

| Variable | Default | Description |
|---|---|---|
| `BINANCE_API_KEY` | — | Your Binance API key |
| `BINANCE_API_SECRET` | — | Your Binance secret |
| `TESTNET` | `true` | `true` = testnet, `false` = live trading |
| `STOP_LOSS_PCT` | `50` | Stop-loss % of position value per leg |
| `TAKE_PROFIT_PCT` | `40` | Auto take-profit % (manual target is 50%) |
| `POLL_INTERVAL_SEC` | `5` | How often to check for new positions |
| `DASHBOARD_PORT` | `3000` | Web dashboard port |
| `LOG_LEVEL` | `info` | `debug` / `info` / `error` |

---

## Run 24/7 with PM2

```bash
npm install -g pm2
pm2 start src/bot.js --name hedge-bot
pm2 save
pm2 startup        # auto-start on reboot
```

Check status:
```bash
pm2 logs hedge-bot
pm2 status
```

---

## Run on a VPS (recommended)

```bash
# Ubuntu/Debian
sudo apt update && sudo apt install nodejs npm git -y
git clone <your-repo> hedge-bot
cd hedge-bot
npm install
cp .env.example .env && nano .env
npm install -g pm2
pm2 start src/bot.js --name hedge-bot
pm2 save && pm2 startup
```

To expose the dashboard publicly (with nginx proxy):
```nginx
server {
    listen 80;
    server_name yourdomain.com;
    location / { proxy_pass http://localhost:3000; proxy_http_version 1.1; proxy_set_header Upgrade $http_upgrade; proxy_set_header Connection "upgrade"; }
}
```

---

## File structure

```
hedge-bot/
├── src/
│   ├── bot.js        ← entry point (run this)
│   ├── engine.js     ← hedge logic (detect → place → SL/TP)
│   ├── binance.js    ← Binance API client
│   ├── server.js     ← Express + WebSocket dashboard server
│   └── logger.js     ← console + file logging
├── public/
│   └── index.html    ← live dashboard
├── logs/
│   └── bot.log       ← persistent log file
├── .env.example      ← copy to .env and fill in
└── package.json
```

---

## Safety notes

- **Always test on testnet first** (TESTNET=true)
- The bot places orders via Binance's REST API — execution depends on market conditions
- Stop-loss is STOP_MARKET (guaranteed fill, not limit)
- Take-profit is TAKE_PROFIT_MARKET
- Logs are written to `logs/bot.log` — rotate with logrotate in production
- Keep your `.env` file private — never commit it to git (it's in .gitignore)

---

## Disclaimer

This software is for educational purposes. Trading futures involves significant risk of loss. Use at your own risk.
