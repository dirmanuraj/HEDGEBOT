'use strict';
const fs   = require('fs');
const path = require('path');

const LEVEL = { debug: 0, info: 1, warn: 2, error: 3 };
const minLevel = LEVEL[process.env.LOG_LEVEL || 'info'] ?? 1;

const logsDir = path.join(__dirname, '../logs');
if (!fs.existsSync(logsDir)) fs.mkdirSync(logsDir, { recursive: true });

const logFile = fs.createWriteStream(
  path.join(logsDir, 'bot.log'),
  { flags: 'a' }
);

const listeners = new Set();

function write(level, msg, data) {
  if (LEVEL[level] < minLevel) return;
  const ts    = new Date().toISOString();
  const line  = `[${ts}] [${level.toUpperCase()}] ${msg}${data ? ' ' + JSON.stringify(data) : ''}`;
  const entry = { ts, level, msg, data };

  console.log(line);
  logFile.write(line + '\n');
  for (const fn of listeners) fn(entry);
}

module.exports = {
  debug : (msg, d) => write('debug', msg, d),
  info  : (msg, d) => write('info',  msg, d),
  warn  : (msg, d) => write('warn',  msg, d),
  error : (msg, d) => write('error', msg, d),
  onLog : (fn)     => { listeners.add(fn); return () => listeners.delete(fn); },
};
