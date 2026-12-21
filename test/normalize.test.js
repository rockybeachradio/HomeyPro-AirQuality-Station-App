'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeStatus,
  normalizeHistory,
  looksLikeStation,
  classifyAirQuality,
  normalizeHost,
} = require('../lib/normalize');

describe('normalizeStatus', () => {
  it('parses the firmware v2 status schema', () => {
    const status = normalizeStatus({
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
      ip: '192.168.1.40',
      mac: 'AA:BB:CC:DD:EE:FF',
    });

    assert.equal(status.temperature, 21.4);
    assert.equal(status.humidity, 44.5);
    assert.equal(status.pm1, 3.1);
    assert.equal(status.pm25, 6.2);
    assert.equal(status.pm4, 7);
    assert.equal(status.pm10, 8.4);
    assert.equal(status.voc, 98);
    assert.equal(status.nox, 1);
    assert.equal(status.rssi, -61);
    assert.equal(status.mac, 'aa:bb:cc:dd:ee:ff');
    assert.equal(looksLikeStation(status.raw), true);
  });

  it('accepts alias and nested field names', () => {
    const status = normalizeStatus({
      readings: {
        temp: '22.1',
        rh: 41,
        pm1_0: 2.2,
        pm2_5: 5.5,
        pm4_0: 6.1,
        pm10: 7.7,
        voc_index: 110,
        nox_index: 2,
      },
      wifi_rssi: -70,
    });

    assert.equal(status.temperature, 22.1);
    assert.equal(status.humidity, 41);
    assert.equal(status.pm1, 2.2);
    assert.equal(status.pm25, 5.5);
    assert.equal(status.pm4, 6.1);
    assert.equal(status.voc, 110);
    assert.equal(status.nox, 2);
    assert.equal(status.rssi, -70);
  });

  it('treats nan values as missing', () => {
    const status = normalizeStatus({ temperature: 'nan', pm25: 4 });
    assert.equal(status.temperature, null);
    assert.equal(status.pm25, 4);
  });
});

describe('normalizeHistory', () => {
  it('parses the firmware history ring buffer', () => {
    const history = normalizeHistory({
      interval_s: 60,
      samples: [
        { ts: 1, pm25: 5.1, voc: 90, temperature: 21.0 },
        { ts: 2, pm2_5: 5.4, voc_index: 91, temp: 21.1 },
      ],
    });
    assert.equal(history.interval_s, 60);
    assert.equal(history.samples.length, 2);
    assert.equal(history.samples[1].pm25, 5.4);
    assert.equal(history.samples[1].voc, 91);
  });
});

describe('helpers', () => {
  it('normalizes hosts and classifies air quality', () => {
    assert.equal(normalizeHost('http://airquality-station.local/'), 'airquality-station.local');
    assert.equal(classifyAirQuality({ pm25: 6, voc: 90, nox: 1 }), 'good');
    assert.equal(classifyAirQuality({ pm25: 40, voc: 90, nox: 1 }), 'poor');
  });
});
