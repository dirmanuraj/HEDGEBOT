'use strict';
require('dotenv').config();

const BinanceClient = require('./binance');
const HedgeEngine   = require('./engine');
const { createServer } = require('./server');
const log = require('./logger');

const {
  BINANCE_API_KEY,
  BINANCE_API_SECRET,
  TESTNET         = 'true',
  POLL_INTERVAL_SEC = '5',
  DASHBOARD_PORT  = '3000',
} = process.env;

async function main() {
  if (!BINANCE_API_KEY || !BINANCE_API_SECRET ||
      BINANCE_API_KEY === 'your_api_key_here') {
    log.error('Missing API credentials. Copy .env.example → .env and fill in your keys.');
    process.exit(1);
  }

  const isTestnet = TESTNET === 'true';
  const pollMs    = parseInt(POLL_INTERVAL_SEC) * 1_000;
  const port      = parseInt(DASHBOARD_PORT);

  log.info('═══════════════════════════════════════');
  log.info('  Binance Hedge Bot starting up');
  log.info(`  Mode     : ${isTestnet ? 'TESTNET' : '⚡ LIVE TRADING'}`);
  log.info(`  Poll     : every ${POLL_INTERVAL_SEC}s`);
  log.info(`  SL       : ${process.env.STOP_LOSS_PCT || 50}%`);
  log.info(`  Auto TP  : ${process.env.TAKE_PROFIT_PCT || 40}%`);
  log.info(`  Dashboard: http://localhost:${port}`);
  log.info('═══════════════════════════════════════');

  const client = new BinanceClient(BINANCE_API_KEY, BINANCE_API_SECRET, isTestnet);

  // Verify connectivity + fetch exchange info
  let exchangeInfo;
  try {
    exchangeInfo = await client.getExchangeInfo();
    const balance = await client.getBalance();
    const usdt    = balance.find(b => b.asset === 'USDT');
    log.info('Connected to Binance', {
      symbols : exchangeInfo.symbols.length,
      usdtBal : usdt ? parseFloat(usdt.balance).toFixed(2) : 'N/A',
    });
  } catch (e) {
    log.error('Cannot connect to Binance — check keys / testnet setting', { msg: e.message });
    process.exit(1);
  }

  const engine = new HedgeEngine(client, exchangeInfo);

  // Start dashboard server
  const server = createServer(engine);
  server.listen(port, () => log.info(`Dashboard live → http://localhost:${port}`));

  // Main poll loop
  async function poll() {
    try {
      await engine.tick();
    } catch (e) {
      log.error('Poll tick uncaught', { msg: e.message });
    }
    setTimeout(poll, pollMs);
  }

  // First tick immediately, then loop
  await poll();

  // Graceful shutdown
  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      log.warn(`Received ${sig} — shutting down cleanly`);
      server.close(() => {
        log.info('Dashboard server closed');
        process.exit(0);
      });
    });
  }
}

main().catch(e => {
  console.error('Fatal:', e);
  process.exit(1);
});
