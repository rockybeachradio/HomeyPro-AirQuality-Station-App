'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const api = require('../lib/station-api');

function startMock() {
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/status') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        device: 'airquality-station',
        firmware: '2.0.0-m1',
        valid: true,
        pm1: 3.1,
        pm25: 6.2,
        pm4: 7.0,
        pm10: 8.4,
        humidity: 44.5,
        temperature: 21.4,
        voc: 98,
        nox: 1,
        rssi: -61,
        ip: '127.0.0.1',
        mac: 'AA:BB:CC:DD:EE:FF',
      }));
      return;
    }
    if (req.method === 'GET' && req.url === '/api/history') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        interval_s: 60,
        samples: [{ ts: 1, pm25: 6.2, voc: 98, temperature: 21.4 }],
      }));
      return;
    }
    if (req.method === 'POST' && req.url === '/api/refresh') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    res.writeHead(404);
    res.end('nope');
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, host: `127.0.0.1:${port}` });
    });
  });
}

describe('station-api', () => {
  let mock;

  before(async () => {
    mock = await startMock();
  });

  after(() => {
    mock.server.close();
  });

  it('probes status, history and refresh', async () => {
    const status = await api.probe(mock.host);
    assert.equal(status.pm25, 6.2);
    assert.equal(status.recognized, true);

    const history = await api.getHistory(mock.host);
    assert.equal(history.samples[0].pm25, 6.2);

    const refresh = await api.refreshDisplay(mock.host);
    assert.equal(refresh.ok, true);
  });
});
