'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeStatus,
  normalizeHistory,
  looksLikeStation,
  classifyAirQuality,
  normalizeHost,
  computeDewPoint,
  computeAbsHumidity,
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
    assert.equal(status.alerts.any, false);
    assert.equal(status.alerts.present, false);
    assert.equal(status.alerts.pm25, false);
    assert.equal(status.thresholds, null);
    assert.equal(status.ota, null);
    assert.equal(status.info_alerts.any, false);
    assert.equal(status.info_alerts.present, false);
    assert.equal(status.overall_status, 'ok');
    assert.equal(status.dew_point, computeDewPoint(21.4, 44.5));
    assert.equal(status.abs_humidity, computeAbsHumidity(21.4, 44.5));
  });

  it('parses firmware v2.1.0 alerts, thresholds and ota fields', () => {
    const status = normalizeStatus({
      device: 'airquality-station',
      firmware: '2.1.0',
      valid: true,
      pm1: 3.1,
      pm25: 18.4,
      pm4: 7.0,
      pm10: 8.4,
      humidity: 44.5,
      temperature: 21.4,
      voc: 98,
      nox: 1,
      rssi: -61,
      alerts: {
        any: true,
        temp: false,
        humidity: false,
        voc: false,
        nox: false,
        pm1: false,
        pm25: true,
        pm4: false,
        pm10: false,
      },
      thresholds: {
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
      },
      ota: {
        current_version: '2.1.0',
        latest_version: '2.2.0',
        update_available: true,
        checking: false,
        updating: false,
        progress: 0,
        error: '',
      },
    });

    assert.equal(status.firmware, '2.1.0');
    assert.equal(status.alerts.present, true);
    assert.equal(status.alerts.any, true);
    assert.equal(status.alerts.pm25, true);
    assert.equal(status.alerts.temp, false);
    assert.equal(status.thresholds.pm25_max, 15);
    assert.equal(status.thresholds.hysteresis_pct, 2);
    assert.equal(status.ota.current_version, '2.1.0');
    assert.equal(status.ota.latest_version, '2.2.0');
    assert.equal(status.ota.update_available, true);
    assert.equal(status.ota.checking, false);
    assert.equal(status.ota.progress, 0);
  });

  it('defaults missing v2.0.0 alert flags and keeps ota absent', () => {
    const status = normalizeStatus({
      device: 'airquality-station',
      firmware: '2.0.0',
      pm25: 6.2,
      voc: 98,
    });

    assert.equal(status.alerts.any, false);
    assert.equal(status.ota, null);
    assert.equal(status.thresholds, null);
    assert.equal(status.info_alerts.any, false);
    assert.equal(status.overall_status, 'ok');
    assert.equal(status.dew_point, null);
    assert.equal(status.abs_humidity, null);
  });

  it('derives alerts.any from individual flags when the aggregate is omitted', () => {
    const status = normalizeStatus({
      firmware: '2.1.0',
      pm25: 20,
      voc: 90,
      alerts: { voc: true },
    });
    assert.equal(status.alerts.any, true);
    assert.equal(status.alerts.voc, true);
    assert.equal(status.alerts.pm25, false);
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

  it('derives info alerts and overall status from firmware v2.2 Info thresholds', () => {
    const status = normalizeStatus({
      device: 'airquality-station',
      firmware: '2.2.1',
      valid: true,
      temperature: 21.4,
      humidity: 44.5,
      voc: 180,
      nox: 1,
      pm1: 3.1,
      pm25: 6.2,
      pm4: 7.0,
      pm10: 8.4,
      alerts: {
        any: false,
        temp: false,
        humidity: false,
        voc: false,
        nox: false,
        pm1: false,
        pm25: false,
        pm4: false,
        pm10: false,
      },
      thresholds: {
        temp_min: 16.0,
        temp_max: 26.0,
        humidity_min: 30.0,
        humidity_max: 65.0,
        voc_max: 250.0,
        nox_max: 50.0,
        pm1_max: 25.0,
        pm25_max: 35.0,
        pm4_max: 50.0,
        pm10_max: 75.0,
        temp_info_min: 18.0,
        temp_info_max: 24.0,
        humidity_info_min: 35.0,
        humidity_info_max: 60.0,
        voc_info_max: 150.0,
        nox_info_max: 20.0,
        pm1_info_max: 10.0,
        pm25_info_max: 15.0,
        pm4_info_max: 25.0,
        pm10_info_max: 45.0,
        hysteresis_pct: 2.0,
      },
    });

    assert.equal(status.thresholds.voc_info_max, 150);
    assert.equal(status.info_alerts.present, true);
    assert.equal(status.info_alerts.voc, true);
    assert.equal(status.info_alerts.pm25, false);
    assert.equal(status.info_alerts.any, true);
    assert.equal(status.alerts.any, false);
    assert.equal(status.overall_status, 'info');
    assert.equal(status.dew_point, computeDewPoint(21.4, 44.5));
  });

  it('parses firmware v2.3.0 dew point, absolute humidity, info alerts and overall status', () => {
    const status = normalizeStatus({
      device: 'airquality-station',
      firmware: '2.3.0',
      valid: true,
      temperature: 21.4,
      humidity: 44.5,
      dew_point: 8.8,
      abs_humidity: 8.41,
      voc: 98,
      nox: 1,
      pm1: 3.1,
      pm25: 18.4,
      pm4: 7.0,
      pm10: 8.4,
      overall_status: 'warn',
      alerts: {
        any: true,
        temp: false,
        humidity: false,
        voc: false,
        nox: false,
        pm1: false,
        pm25: true,
        pm4: false,
        pm10: false,
      },
      info_alerts: {
        any: true,
        temp: false,
        humidity: false,
        voc: false,
        nox: false,
        pm1: false,
        pm25: true,
        pm4: false,
        pm10: false,
      },
      thresholds: {
        pm25_max: 15.0,
        pm25_info_max: 15.0,
      },
    });

    assert.equal(status.dew_point, 8.8);
    assert.equal(status.abs_humidity, 8.41);
    assert.equal(status.info_alerts.present, true);
    assert.equal(status.info_alerts.pm25, true);
    assert.equal(status.overall_status, 'warn');
  });

  it('prefers Warn over Info when deriving overall status', () => {
    const status = normalizeStatus({
      firmware: '2.2.0',
      temperature: 21.0,
      humidity: 45.0,
      voc: 180,
      pm25: 40,
      alerts: { any: true, pm25: true },
      thresholds: { voc_info_max: 150, pm25_info_max: 15, pm25_max: 35 },
    });
    assert.equal(status.info_alerts.voc, true);
    assert.equal(status.info_alerts.pm25, true);
    assert.equal(status.overall_status, 'warn');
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

  it('computes dew point and absolute humidity from temperature and humidity', () => {
    assert.equal(computeDewPoint(20, 50), 9.3);
    assert.equal(computeAbsHumidity(20, 50), 8.64);
    assert.equal(computeDewPoint(null, 50), null);
    assert.equal(computeAbsHumidity(20, null), null);
  });
});
