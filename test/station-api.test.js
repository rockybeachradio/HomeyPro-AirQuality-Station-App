'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const api = require('../lib/station-api');

function sendJson(res, statusCode, body) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function startMock({ firmware = '2.0.0-m1', v21 = false, v22 = false, v23 = false } = {}) {
  const server = http.createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/api/status') {
      const payload = {
        device: 'airquality-station',
        firmware,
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
      };
      if (v21 || v22 || v23) {
        payload.alerts = {
          any: true,
          temp: false,
          humidity: false,
          voc: false,
          nox: false,
          pm1: false,
          pm25: true,
          pm4: false,
          pm10: false,
        };
        payload.thresholds = {
          temp_min: 19.0,
          temp_max: 22.0,
          humidity_min: 40.0,
          humidity_max: 60.0,
          voc_max: 400.0,
          nox_max: 40.0,
          pm1_max: 10.0,
          pm25_max: 15.0,
          pm4_max: 25.0,
          pm10_max: 40.0,
          hysteresis_pct: 2.0,
        };
        if (v22 || v23) {
          payload.thresholds.temp_info_min = 18.0;
          payload.thresholds.temp_info_max = 24.0;
          payload.thresholds.humidity_info_min = 35.0;
          payload.thresholds.humidity_info_max = 60.0;
          payload.thresholds.voc_info_max = 150.0;
          payload.thresholds.nox_info_max = 20.0;
          payload.thresholds.pm1_info_max = 10.0;
          payload.thresholds.pm25_info_max = 15.0;
          payload.thresholds.pm4_info_max = 25.0;
          payload.thresholds.pm10_info_max = 45.0;
        }
        if (v23) {
          payload.dew_point = 8.8;
          payload.abs_humidity = 8.41;
          payload.overall_status = 'warn';
          payload.info_alerts = {
            any: true,
            temp: false,
            humidity: false,
            voc: false,
            nox: false,
            pm1: false,
            pm25: true,
            pm4: false,
            pm10: false,
          };
        }
        payload.ota = {
          current_version: firmware,
          latest_version: '2.2.0',
          update_available: true,
          checking: false,
          updating: false,
          progress: 0,
          error: '',
        };
      }
      sendJson(res, 200, payload);
      return;
    }
    if (req.method === 'GET' && req.url === '/api/history') {
      sendJson(res, 200, {
        interval_s: 60,
        samples: [{ ts: 1, pm25: 6.2, voc: 98, temperature: 21.4 }],
      });
      return;
    }
    if (req.method === 'POST' && req.url === '/api/refresh') {
      sendJson(res, 200, { ok: true });
      return;
    }
    if (req.method === 'POST' && req.url === '/api/sen55/clean') {
      if (!v21 && !v22 && !v23) {
        res.writeHead(404);
        res.end('nope');
        return;
      }
      sendJson(res, 200, { ok: true, cleaning: true });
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
  let mockV21;
  let mockV22;
  let mockV23;

  before(async () => {
    mock = await startMock();
    mockV21 = await startMock({ firmware: '2.1.0', v21: true });
    mockV22 = await startMock({ firmware: '2.2.1', v22: true });
    mockV23 = await startMock({ firmware: '2.3.0', v23: true });
  });

  after(() => {
    mock.server.close();
    mockV21.server.close();
    mockV22.server.close();
    mockV23.server.close();
  });

  it('probes status, history and refresh', async () => {
    const status = await api.probe(mock.host);
    assert.equal(status.pm25, 6.2);
    assert.equal(status.recognized, true);
    assert.equal(status.alerts.any, false);
    assert.equal(status.ota, null);

    const history = await api.getHistory(mock.host);
    assert.equal(history.samples[0].pm25, 6.2);

    const refresh = await api.refreshDisplay(mock.host);
    assert.equal(refresh.ok, true);
  });

  it('parses v2.1.0 status alerts and ota metadata', async () => {
    const status = await api.getStatus(mockV21.host);
    assert.equal(status.firmware, '2.1.0');
    assert.equal(status.alerts.any, true);
    assert.equal(status.alerts.pm25, true);
    assert.equal(status.ota.current_version, '2.1.0');
    assert.equal(status.ota.latest_version, '2.2.0');
    assert.equal(status.ota.update_available, true);
    assert.equal(status.thresholds.voc_max, 400);
    assert.equal(status.info_alerts.any, false);
    assert.equal(status.overall_status, 'warn');
    assert.equal(typeof status.dew_point, 'number');
    assert.equal(typeof status.abs_humidity, 'number');
  });

  it('derives v2.2.x info alerts from Info thresholds', async () => {
    const status = await api.getStatus(mockV22.host);
    assert.equal(status.firmware, '2.2.1');
    assert.equal(status.thresholds.pm25_info_max, 15);
    assert.equal(status.info_alerts.pm25, true);
    assert.equal(status.info_alerts.any, true);
    assert.equal(status.overall_status, 'warn');
  });

  it('parses firmware v2.3.0 climate and overall status fields', async () => {
    const status = await api.getStatus(mockV23.host);
    assert.equal(status.firmware, '2.3.0');
    assert.equal(status.dew_point, 8.8);
    assert.equal(status.abs_humidity, 8.41);
    assert.equal(status.info_alerts.pm25, true);
    assert.equal(status.overall_status, 'warn');
  });

  it('starts SEN55 fan cleaning on firmware v2.1.0', async () => {
    const result = await api.cleanFan(mockV21.host);
    assert.equal(result.ok, true);
    assert.equal(result.cleaning, true);
  });

  it('reports fan cleaning as unsupported on firmware v2.0.0', async () => {
    await assert.rejects(() => api.cleanFan(mock.host), (err) => {
      assert.equal(err.code, 'CLEAN_UNSUPPORTED');
      assert.equal(err.statusCode, 404);
      return true;
    });
  });
});
