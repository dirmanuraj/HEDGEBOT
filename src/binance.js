'use strict';
const crypto = require('crypto');
const axios  = require('axios');

const LIVE_BASE = 'https://fapi.binance.com';
const TEST_BASE = 'https://testnet.binancefuture.com';

class BinanceClient {
  constructor(apiKey, apiSecret, testnet = true) {
    this.apiKey    = apiKey;
    this.apiSecret = apiSecret;
    this.base      = testnet ? TEST_BASE : LIVE_BASE;
    this.http      = axios.create({ baseURL: this.base, timeout: 10_000 });
    this.http.interceptors.request.use(cfg => {
      cfg.headers['X-MBX-APIKEY'] = this.apiKey;
      return cfg;
    });
  }

  _sign(params) {
    const query = new URLSearchParams(params).toString();
    const sig   = crypto.createHmac('sha256', this.apiSecret).update(query).digest('hex');
    return `${query}&signature=${sig}`;
  }

  async _get(path, params = {}) {
    params.timestamp = Date.now();
    const qs = this._sign(params);
    const r  = await this.http.get(`${path}?${qs}`);
    return r.data;
  }

  async _post(path, params = {}) {
    params.timestamp = Date.now();
    const body = this._sign(params);
    const r    = await this.http.post(path, body, {
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
    });
    return r.data;
  }

  /* ── Public ───────────────────────────────────────── */
  async getMarkPrice(symbol) {
    const r = await this.http.get(`/fapi/v1/premiumIndex?symbol=${symbol}`);
    return parseFloat(r.data.markPrice);
  }

  async getExchangeInfo() {
    const r = await this.http.get('/fapi/v1/exchangeInfo');
    return r.data;
  }

  /* ── Account ─────────────────────────────────────── */
  async getPositions() {
    return this._get('/fapi/v2/positionRisk');
  }

  async getOpenOrders(symbol) {
    return this._get('/fapi/v1/openOrders', { symbol });
  }

  async getBalance() {
    return this._get('/fapi/v2/balance');
  }

  /* ── Orders ──────────────────────────────────────── */
  async placeMarketOrder(symbol, side, quantity) {
    return this._post('/fapi/v1/order', {
      symbol,
      side,
      type: 'MARKET',
      quantity: String(quantity),
    });
  }

  async placeStopMarket(symbol, side, stopPrice) {
    return this._post('/fapi/v1/order', {
      symbol,
      side,
      type:          'STOP_MARKET',
      stopPrice:     String(stopPrice),
      closePosition: 'true',
      reduceOnly:    'true',
      timeInForce:   'GTE_GTC',
    });
  }

  async placeTakeProfitMarket(symbol, side, stopPrice) {
    return this._post('/fapi/v1/order', {
      symbol,
      side,
      type:          'TAKE_PROFIT_MARKET',
      stopPrice:     String(stopPrice),
      closePosition: 'true',
      reduceOnly:    'true',
      timeInForce:   'GTE_GTC',
    });
  }

  async cancelOrder(symbol, orderId) {
    return this._post('/fapi/v1/order', { symbol, orderId });
  }

  async closePosition(symbol, side, quantity) {
    const closeSide = side === 'LONG' ? 'SELL' : 'BUY';
    return this._post('/fapi/v1/order', {
      symbol,
      side:       closeSide,
      type:       'MARKET',
      quantity:   String(Math.abs(quantity)),
      reduceOnly: 'true',
    });
  }

  /* ── Helpers ─────────────────────────────────────── */
  getStepSize(exchangeInfo, symbol) {
    const info = exchangeInfo.symbols.find(s => s.symbol === symbol);
    if (!info) return null;
    const f = info.filters.find(f => f.filterType === 'LOT_SIZE');
    return f ? parseFloat(f.stepSize) : null;
  }

  roundQty(qty, stepSize) {
    if (!stepSize) return qty;
    const precision = Math.round(-Math.log10(stepSize));
    return parseFloat(qty.toFixed(precision));
  }

  roundPrice(price, tickSize) {
    if (!tickSize) return parseFloat(price.toFixed(2));
    const precision = Math.round(-Math.log10(tickSize));
    return parseFloat(price.toFixed(precision));
  }

  getTickSize(exchangeInfo, symbol) {
    const info = exchangeInfo.symbols.find(s => s.symbol === symbol);
    if (!info) return null;
    const f = info.filters.find(f => f.filterType === 'PRICE_FILTER');
    return f ? parseFloat(f.tickSize) : null;
  }
}

module.exports = BinanceClient;
