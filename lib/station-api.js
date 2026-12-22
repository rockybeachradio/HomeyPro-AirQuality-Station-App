'use strict';

const http = require('http');
const { URL } = require('url');
const {
  normalizeHost,
  normalizeStatus,
  normalizeHistory,
  looksLikeStation,
} = require('./normalize');

const DEFAULT_TIMEOUT_MS = 8000;

function buildUrl(host, pathname) {
  const cleaned = normalizeHost(host);
  if (!cleaned) {
    throw new Error('Missing AirQuality Station host');
  }
  const withPort = cleaned.includes(':') ? cleaned : `${cleaned}:80`;
  return new URL(`http://${withPort}${pathname}`);
}

function requestJson(host, { method = 'GET', path = '/', body = null, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const url = buildUrl(host, path);
  const payload = body == null ? null : Buffer.from(JSON.stringify(body));

  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || 80,
        path: url.pathname + url.search,
        method,
        headers: {
          Accept: 'application/json',
          ...(payload
            ? {
                'Content-Type': 'application/json',
                'Content-Length': payload.length,
              }
            : {}),
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode < 200 || res.statusCode >= 300) {
            const err = new Error(`HTTP ${res.statusCode} from ${url.href}`);
            err.statusCode = res.statusCode;
            err.body = text;
            reject(err);
            return;
          }
          if (!text) {
            resolve({});
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch (err) {
            reject(new Error(`Invalid JSON from ${url.href}: ${err.message}`));
          }
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Timeout after ${timeoutMs} ms contacting ${url.hostname}`));
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function getStatus(host, options) {
  const json = await requestJson(host, { ...options, method: 'GET', path: '/api/status' });
  const status = normalizeStatus(json);
  status.host = normalizeHost(host);
  status.recognized = looksLikeStation(json);
  return status;
}

async function getHistory(host, options) {
  const json = await requestJson(host, { ...options, method: 'GET', path: '/api/history' });
  return normalizeHistory(json);
}

async function refreshDisplay(host, options) {
  return requestJson(host, { ...options, method: 'POST', path: '/api/refresh', body: {} });
}

async function updateSettings(host, settings, options) {
  return requestJson(host, { ...options, method: 'POST', path: '/api/settings', body: settings || {} });
}

async function cleanFan(host, options = {}) {
  const timeoutMs = options.timeoutMs || 20000;
  try {
    return await requestJson(host, { ...options, method: 'POST', path: '/api/sen55/clean', body: {}, timeoutMs });
  } catch (err) {
    if (err && err.statusCode === 404) {
      const unsupported = new Error('SEN55 fan cleaning requires firmware v2.1.0 or newer');
      unsupported.statusCode = 404;
      unsupported.code = 'CLEAN_UNSUPPORTED';
      throw unsupported;
    }
    throw err;
  }
}

async function probe(host, options) {
  const status = await getStatus(host, options);
  if (!status.recognized) {
    const err = new Error('Host responded, but it is not an AirQuality Station');
    err.status = status;
    throw err;
  }
  return status;
}

module.exports = {
  DEFAULT_TIMEOUT_MS,
  buildUrl,
  requestJson,
  getStatus,
  getHistory,
  refreshDisplay,
  updateSettings,
  cleanFan,
  probe,
};
