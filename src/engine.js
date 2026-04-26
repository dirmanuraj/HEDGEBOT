'use strict';
const log = require('./logger');

const SL_PCT = parseFloat(process.env.STOP_LOSS_PCT   || '50') / 100;
const TP_PCT = parseFloat(process.env.TAKE_PROFIT_PCT || '40') / 100;

/**
 * HedgeEngine
 * Tracks known positions, detects new ones, fires opposite hedges,
 * and sets SL + TP on both legs.
 */
class HedgeEngine {
  constructor(client, exchangeInfo) {
    this.client       = client;
    this.exchangeInfo = exchangeInfo;

    // key: `${symbol}_${LONG|SHORT}` → position snapshot
    this.tracked  = new Map();
    // key: `${symbol}_${LONG|SHORT}` → true (hedge in progress)
    this.hedging  = new Set();

    this.stats = {
      hedgesPlaced : 0,
      slPlaced     : 0,
      tpPlaced     : 0,
      errors       : 0,
      startedAt    : new Date(),
    };

    // live broadcast listeners (dashboard)
    this._listeners = new Set();
  }

  /* ── Public API ─────────────────────────────────── */

  onUpdate(fn) { this._listeners.add(fn); return () => this._listeners.delete(fn); }

  /**
   * Called every poll cycle by bot.js
   */
  async tick() {
    let raw;
    try {
      raw = await this.client.getPositions();
    } catch (e) {
      log.error('getPositions failed', { msg: e.message });
      this.stats.errors++;
      return;
    }

    const active = raw.filter(p => parseFloat(p.positionAmt) !== 0);
    const seen   = new Set();

    for (const pos of active) {
      const side = parseFloat(pos.positionAmt) > 0 ? 'LONG' : 'SHORT';
      const key  = `${pos.symbol}_${side}`;
      seen.add(key);

      if (!this.tracked.has(key) && !this.hedging.has(key)) {
        this.tracked.set(key, pos);
        this._fireHedge(pos, side).catch(e => {
          log.error('Hedge fire error', { key, msg: e.message });
          this.stats.errors++;
        });
      } else {
        this.tracked.set(key, pos); // refresh snapshot
      }
    }

    // clean up closed positions
    for (const key of this.tracked.keys()) {
      if (!seen.has(key)) {
        this.tracked.delete(key);
        log.info(`Position closed/gone: ${key}`);
      }
    }

    this._broadcast();
  }

  async closeOneLeg(symbol, side) {
    const key = `${symbol}_${side}`;
    const pos = this.tracked.get(key);
    if (!pos) throw new Error(`No tracked position for ${key}`);
    const qty = Math.abs(parseFloat(pos.positionAmt));
    await this.client.closePosition(symbol, side, qty);
    log.info(`Manual close: ${side} ${symbol} qty=${qty}`);
  }

  snapshot() {
    const positions = [];
    for (const [key, pos] of this.tracked) {
      const [symbol, side] = key.split('_');
      positions.push({
        symbol,
        side,
        qty           : Math.abs(parseFloat(pos.positionAmt)),
        entryPrice    : parseFloat(pos.entryPrice),
        markPrice     : parseFloat(pos.markPrice),
        unrealisedPnl : parseFloat(pos.unRealizedProfit),
        leverage      : parseInt(pos.leverage),
        isHedge       : this._isHedgeLeg(symbol, side),
      });
    }
    return {
      positions,
      stats  : { ...this.stats, uptime: this._uptime() },
      config : { SL_PCT: SL_PCT * 100, TP_PCT: TP_PCT * 100 },
    };
  }

  /* ── Private ────────────────────────────────────── */

  async _fireHedge(pos, side) {
    const symbol  = pos.symbol;
    const qty     = Math.abs(parseFloat(pos.positionAmt));
    const entry   = parseFloat(pos.entryPrice);
    const hedge   = side === 'LONG' ? 'SHORT' : 'LONG';
    const ordSide = hedge === 'LONG' ? 'BUY' : 'SELL';

    const stepSize = this.client.getStepSize(this.exchangeInfo, symbol);
    const tickSize = this.client.getTickSize(this.exchangeInfo, symbol);
    const roundedQty = this.client.roundQty(qty, stepSize);

    this.hedging.add(`${symbol}_${hedge}`);
    log.info(`New position detected: ${side} ${symbol} qty=${qty} entry=${entry}`);
    log.info(`Placing hedge: ${hedge} ${symbol} qty=${roundedQty}`);

    try {
      await this.client.placeMarketOrder(symbol, ordSide, roundedQty);
      this.stats.hedgesPlaced++;
      log.info(`Hedge placed: ${hedge} ${symbol}`, { qty: roundedQty });

      const markPrice = await this.client.getMarkPrice(symbol);

      // ── SL on original leg ──────────────────────────────
      await this._placeSL(symbol, side, entry, tickSize);

      // ── SL on hedge leg ────────────────────────────────
      await this._placeSL(symbol, hedge, markPrice, tickSize);

      // ── TP on original leg ─────────────────────────────
      await this._placeTP(symbol, side, entry, tickSize);

      // ── TP on hedge leg ────────────────────────────────
      await this._placeTP(symbol, hedge, markPrice, tickSize);

      this.hedging.delete(`${symbol}_${hedge}`);
    } catch (e) {
      this.hedging.delete(`${symbol}_${hedge}`);
      throw e;
    }
  }

  async _placeSL(symbol, side, refPrice, tickSize) {
    const slSide  = side === 'LONG' ? 'SELL' : 'BUY';
    const slPrice = side === 'LONG'
      ? this.client.roundPrice(refPrice * (1 - SL_PCT), tickSize)
      : this.client.roundPrice(refPrice * (1 + SL_PCT), tickSize);
    try {
      await this.client.placeStopMarket(symbol, slSide, slPrice);
      this.stats.slPlaced++;
      log.info(`SL set: ${side} ${symbol} @ ${slPrice} (${SL_PCT * 100}%)`);
    } catch (e) {
      log.warn(`SL failed for ${side} ${symbol}: ${e.message}`);
    }
  }

  async _placeTP(symbol, side, refPrice, tickSize) {
    const tpSide  = side === 'LONG' ? 'SELL' : 'BUY';
    const tpPrice = side === 'LONG'
      ? this.client.roundPrice(refPrice * (1 + TP_PCT), tickSize)
      : this.client.roundPrice(refPrice * (1 - TP_PCT), tickSize);
    try {
      await this.client.placeTakeProfitMarket(symbol, tpSide, tpPrice);
      this.stats.tpPlaced++;
      log.info(`TP set: ${side} ${symbol} @ ${tpPrice} (${TP_PCT * 100}%)`);
    } catch (e) {
      log.warn(`TP failed for ${side} ${symbol}: ${e.message}`);
    }
  }

  _isHedgeLeg(symbol, side) {
    const otherSide = side === 'LONG' ? 'SHORT' : 'LONG';
    return this.tracked.has(`${symbol}_${otherSide}`);
  }

  _broadcast() {
    const snap = this.snapshot();
    for (const fn of this._listeners) fn(snap);
  }

  _uptime() {
    const ms = Date.now() - this.stats.startedAt.getTime();
    const h  = Math.floor(ms / 3_600_000);
    const m  = Math.floor((ms % 3_600_000) / 60_000);
    const s  = Math.floor((ms % 60_000) / 1_000);
    return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;
  }
}

module.exports = HedgeEngine;
