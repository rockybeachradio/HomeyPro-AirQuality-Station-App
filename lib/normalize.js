'use strict';

const STATUS_ALIASES = {
  temperature: ['temperature', 'temp', 't'],
  humidity: ['humidity', 'rh', 'hum'],
  pm1: ['pm1', 'pm1_0', 'pm1.0', 'pm01'],
  pm25: ['pm25', 'pm2_5', 'pm2.5', 'pm2p5'],
  pm4: ['pm4', 'pm4_0', 'pm4.0'],
  pm10: ['pm10', 'pm10_0', 'pm10.0'],
  voc: ['voc', 'voc_index', 'vocIndex', 'voc_idx'],
  nox: ['nox', 'nox_index', 'noxIndex', 'nox_idx'],
  dew_point: ['dew_point', 'dewpoint', 'dewPoint', 'dew_point_c'],
  abs_humidity: ['abs_humidity', 'absolute_humidity', 'absHumidity', 'absoluteHumidity'],
  overall_status: ['overall_status', 'overallStatus', 'air_quality_status'],
  rssi: ['rssi', 'wifi_rssi', 'wifiRssi'],
  ip: ['ip', 'address', 'ip_address'],
  mac: ['mac', 'mac_address', 'macAddress'],
  firmware: ['firmware', 'fw', 'version', 'firmware_version'],
  device: ['device', 'hostname', 'name', 'id'],
  uptime: ['uptime', 'uptime_s', 'uptimeSeconds'],
  valid: ['valid', 'ok', 'sensor_valid'],
  ssid: ['ssid', 'wifi_ssid'],
};

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function toNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'boolean') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (!trimmed || trimmed === 'nan' || trimmed === 'null' || trimmed === 'undefined') return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function toBoolean(value, fallback = false) {
  if (value === true || value === 1 || value === '1') return true;
  if (value === false || value === 0 || value === '0') return false;
  if (typeof value === 'string') {
    const trimmed = value.trim().toLowerCase();
    if (trimmed === 'true' || trimmed === 'yes' || trimmed === 'on') return true;
    if (trimmed === 'false' || trimmed === 'no' || trimmed === 'off') return false;
  }
  return fallback;
}

function toText(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text ? text : null;
}

function firstDefined(source, keys) {
  if (!isPlainObject(source)) return undefined;
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== null && source[key] !== '') {
      return source[key];
    }
  }
  return undefined;
}

function collectSources(payload) {
  const sources = [];
  if (!isPlainObject(payload)) return sources;
  sources.push(payload);
  for (const key of ['readings', 'sensors', 'data', 'status', 'sen55', 'values']) {
    if (isPlainObject(payload[key])) sources.push(payload[key]);
  }
  return sources;
}

function pickAliased(payload, canonical) {
  const keys = STATUS_ALIASES[canonical] || [canonical];
  for (const source of collectSources(payload)) {
    const value = firstDefined(source, keys);
    if (value !== undefined) return value;
  }
  return undefined;
}

function normalizeMac(value) {
  if (typeof value !== 'string') return null;
  const hex = value.replace(/[^0-9a-fA-F]/g, '').toLowerCase();
  if (hex.length !== 12) return value.trim().toLowerCase() || null;
  return hex.match(/.{2}/g).join(':');
}

function normalizeHost(input) {
  if (typeof input !== 'string') return '';
  let host = input.trim();
  host = host.replace(/^https?:\/\//i, '');
  host = host.replace(/\/.*$/, '');
  host = host.replace(/\.$/, '');
  return host;
}

function looksLikeStation(payload) {
  if (!isPlainObject(payload)) return false;
  const device = String(pickAliased(payload, 'device') || '').toLowerCase();
  if (device.includes('airquality')) return true;
  const firmware = pickAliased(payload, 'firmware');
  const hasPm = toNumber(pickAliased(payload, 'pm25')) !== null || pickAliased(payload, 'pm25') !== undefined;
  const hasVoc = pickAliased(payload, 'voc') !== undefined;
  return Boolean(firmware) && hasPm && hasVoc;
}

const ALERT_KEYS = ['temp', 'humidity', 'voc', 'nox', 'pm1', 'pm25', 'pm4', 'pm10'];

const THRESHOLD_KEYS = [
  'temp_min',
  'temp_max',
  'humidity_min',
  'humidity_max',
  'voc_max',
  'nox_max',
  'pm1_max',
  'pm25_max',
  'pm4_max',
  'pm10_max',
  'temp_info_min',
  'temp_info_max',
  'humidity_info_min',
  'humidity_info_max',
  'voc_info_max',
  'nox_info_max',
  'pm1_info_max',
  'pm25_info_max',
  'pm4_info_max',
  'pm10_info_max',
  'hysteresis_pct',
];

const INFO_THRESHOLD_KEYS = [
  'temp_info_min',
  'temp_info_max',
  'humidity_info_min',
  'humidity_info_max',
  'voc_info_max',
  'nox_info_max',
  'pm1_info_max',
  'pm25_info_max',
  'pm4_info_max',
  'pm10_info_max',
];

const OVERALL_STATUS_VALUES = ['ok', 'info', 'warn'];

const METRIC_VALUE_KEYS = {
  temp: 'temperature',
  humidity: 'humidity',
  voc: 'voc',
  nox: 'nox',
  pm1: 'pm1',
  pm25: 'pm25',
  pm4: 'pm4',
  pm10: 'pm10',
};

function nestedObject(payload, key) {
  if (!isPlainObject(payload)) return null;
  if (isPlainObject(payload[key])) return payload[key];
  for (const source of collectSources(payload)) {
    if (source !== payload && isPlainObject(source[key])) return source[key];
  }
  return null;
}

function emptyAlerts() {
  const alerts = { any: false, present: false };
  for (const key of ALERT_KEYS) alerts[key] = false;
  return alerts;
}

function normalizeAlertFlags(source) {
  const alerts = emptyAlerts();
  if (!source) return alerts;

  alerts.present = true;
  for (const key of ALERT_KEYS) {
    alerts[key] = toBoolean(source[key], false);
  }
  if (source.any !== undefined && source.any !== null && source.any !== '') {
    alerts.any = toBoolean(source.any, false);
  } else {
    alerts.any = ALERT_KEYS.some((key) => alerts[key]);
  }
  return alerts;
}

function normalizeAlerts(payload) {
  return normalizeAlertFlags(nestedObject(payload, 'alerts'));
}

function hasInfoThresholds(thresholds) {
  if (!isPlainObject(thresholds)) return false;
  return INFO_THRESHOLD_KEYS.some((key) => thresholds[key] !== null && thresholds[key] !== undefined);
}

function exceedsMax(value, max) {
  return value !== null && value !== undefined && max !== null && max !== undefined && value > max;
}

function outsideRange(value, min, max) {
  if (value === null || value === undefined) return false;
  if (min !== null && min !== undefined && value < min) return true;
  if (max !== null && max !== undefined && value > max) return true;
  return false;
}

function deriveInfoAlerts(readings, thresholds, warnAlerts) {
  const alerts = emptyAlerts();
  if (!hasInfoThresholds(thresholds)) return alerts;

  alerts.present = true;
  alerts.temp = outsideRange(readings.temperature, thresholds.temp_info_min, thresholds.temp_info_max);
  alerts.humidity = outsideRange(readings.humidity, thresholds.humidity_info_min, thresholds.humidity_info_max);
  alerts.voc = exceedsMax(readings.voc, thresholds.voc_info_max);
  alerts.nox = exceedsMax(readings.nox, thresholds.nox_info_max);
  alerts.pm1 = exceedsMax(readings.pm1, thresholds.pm1_info_max);
  alerts.pm25 = exceedsMax(readings.pm25, thresholds.pm25_info_max);
  alerts.pm4 = exceedsMax(readings.pm4, thresholds.pm4_info_max);
  alerts.pm10 = exceedsMax(readings.pm10, thresholds.pm10_info_max);

  if (warnAlerts) {
    for (const key of ALERT_KEYS) {
      if (warnAlerts[key]) alerts[key] = true;
    }
  }

  alerts.any = ALERT_KEYS.some((key) => alerts[key]);
  return alerts;
}

function normalizeInfoAlerts(payload, readings, thresholds, warnAlerts) {
  const source = nestedObject(payload, 'info_alerts');
  if (source) return normalizeAlertFlags(source);
  return deriveInfoAlerts(readings, thresholds, warnAlerts);
}

function normalizeOverallStatus(payload, warnAlerts, infoAlerts) {
  const raw = toText(pickAliased(payload, 'overall_status'));
  if (raw) {
    const normalized = raw.toLowerCase();
    if (normalized === 'warning') return 'warn';
    if (OVERALL_STATUS_VALUES.includes(normalized)) return normalized;
  }
  if (warnAlerts && warnAlerts.any) return 'warn';
  if (infoAlerts && infoAlerts.any) return 'info';
  return 'ok';
}

function roundTo(value, decimals) {
  if (value === null || value === undefined || !Number.isFinite(value)) return null;
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function computeDewPoint(temperature, humidity) {
  if (temperature === null || temperature === undefined) return null;
  if (humidity === null || humidity === undefined || humidity <= 0) return null;
  const rh = Math.min(100, Math.max(0.1, humidity));
  const a = 17.62;
  const b = 243.12;
  const gamma = Math.log(rh / 100) + (a * temperature) / (b + temperature);
  return roundTo((b * gamma) / (a - gamma), 1);
}

function computeAbsHumidity(temperature, humidity) {
  if (temperature === null || temperature === undefined) return null;
  if (humidity === null || humidity === undefined) return null;
  const rh = Math.min(100, Math.max(0, humidity));
  const saturationHpa = 6.112 * Math.exp((17.67 * temperature) / (temperature + 243.5));
  const vaporHpa = saturationHpa * (rh / 100);
  return roundTo((216.7 * vaporHpa) / (temperature + 273.15), 2);
}

function triggeredMetrics(alerts) {
  if (!alerts) return [];
  return ALERT_KEYS.filter((key) => alerts[key]);
}

function metricReading(status, metric) {
  const key = METRIC_VALUE_KEYS[metric];
  if (!key || !status) return null;
  const value = status[key];
  return value === null || value === undefined ? null : value;
}

function normalizeThresholds(payload) {
  const source = nestedObject(payload, 'thresholds');
  if (!source) return null;
  const thresholds = {};
  for (const key of THRESHOLD_KEYS) {
    thresholds[key] = toNumber(source[key]);
  }
  return thresholds;
}

function normalizeOta(payload) {
  const source = nestedObject(payload, 'ota');
  if (!source) return null;
  return {
    current_version: toText(source.current_version),
    latest_version: toText(source.latest_version),
    update_available: toBoolean(source.update_available, false),
    checking: toBoolean(source.checking, false),
    updating: toBoolean(source.updating, false),
    progress: toNumber(source.progress) ?? 0,
    error: toText(source.error) || '',
  };
}

function normalizeStatus(payload) {
  if (!isPlainObject(payload)) {
    throw new Error('Status response is not a JSON object');
  }

  const validRaw = pickAliased(payload, 'valid');
  const valid = validRaw === undefined ? true : !(validRaw === false || validRaw === 'false' || validRaw === 0);
  const ota = normalizeOta(payload);
  const firmware = toText(pickAliased(payload, 'firmware')) || (ota && ota.current_version) || null;
  const temperature = toNumber(pickAliased(payload, 'temperature'));
  const humidity = toNumber(pickAliased(payload, 'humidity'));
  const readings = {
    temperature,
    humidity,
    pm1: toNumber(pickAliased(payload, 'pm1')),
    pm25: toNumber(pickAliased(payload, 'pm25')),
    pm4: toNumber(pickAliased(payload, 'pm4')),
    pm10: toNumber(pickAliased(payload, 'pm10')),
    voc: toNumber(pickAliased(payload, 'voc')),
    nox: toNumber(pickAliased(payload, 'nox')),
  };
  const alerts = normalizeAlerts(payload);
  const thresholds = normalizeThresholds(payload);
  const infoAlerts = normalizeInfoAlerts(payload, readings, thresholds, alerts);
  const reportedDewPoint = toNumber(pickAliased(payload, 'dew_point'));
  const reportedAbsHumidity = toNumber(pickAliased(payload, 'abs_humidity'));

  return {
    device: pickAliased(payload, 'device') || 'airquality-station',
    firmware,
    valid,
    temperature,
    humidity,
    dew_point: reportedDewPoint !== null ? reportedDewPoint : computeDewPoint(temperature, humidity),
    abs_humidity: reportedAbsHumidity !== null ? reportedAbsHumidity : computeAbsHumidity(temperature, humidity),
    pm1: readings.pm1,
    pm25: readings.pm25,
    pm4: readings.pm4,
    pm10: readings.pm10,
    voc: readings.voc,
    nox: readings.nox,
    rssi: toNumber(pickAliased(payload, 'rssi')),
    ip: pickAliased(payload, 'ip') || null,
    mac: normalizeMac(pickAliased(payload, 'mac')),
    ssid: pickAliased(payload, 'ssid') || null,
    uptime: toNumber(pickAliased(payload, 'uptime')),
    alerts,
    info_alerts: infoAlerts,
    overall_status: normalizeOverallStatus(payload, alerts, infoAlerts),
    thresholds,
    ota,
    raw: payload,
  };
}

function normalizeHistoryPoint(point) {
  if (!isPlainObject(point)) return null;
  const status = normalizeStatus(point);
  return {
    ts: toNumber(firstDefined(point, ['ts', 't', 'time', 'timestamp', 'unix'])) ,
    temperature: status.temperature,
    humidity: status.humidity,
    pm1: status.pm1,
    pm25: status.pm25,
    pm4: status.pm4,
    pm10: status.pm10,
    voc: status.voc,
    nox: status.nox,
  };
}

function extractHistoryPoints(payload) {
  if (Array.isArray(payload)) return payload;
  if (!isPlainObject(payload)) return [];
  for (const key of ['samples', 'points', 'history', 'data', 'items', 'values']) {
    if (Array.isArray(payload[key])) return payload[key];
  }
  return [];
}

function normalizeHistory(payload) {
  const points = extractHistoryPoints(payload)
    .map(normalizeHistoryPoint)
    .filter(Boolean);
  const interval = isPlainObject(payload)
    ? toNumber(firstDefined(payload, ['interval_s', 'interval', 'sample_s']))
    : null;
  return {
    interval_s: interval || 60,
    samples: points,
  };
}

function classifyAirQuality({ pm25, voc, nox }) {
  const p = pm25 == null ? 0 : pm25;
  const v = voc == null ? 100 : voc;
  const n = nox == null ? 1 : nox;
  if (p > 55 || v >= 300 || n >= 200) return 'unhealthy';
  if (p > 35 || v >= 250 || n >= 100) return 'poor';
  if (p > 12 || v >= 150 || n >= 50) return 'moderate';
  return 'good';
}

function deviceIdFromStatus(status, fallbackHost) {
  if (status && status.mac) return status.mac;
  if (status && status.device && status.ip) return `${status.device}-${status.ip}`;
  return normalizeHost(fallbackHost) || 'airquality-station';
}

module.exports = {
  STATUS_ALIASES,
  ALERT_KEYS,
  toNumber,
  toBoolean,
  normalizeHost,
  normalizeMac,
  looksLikeStation,
  normalizeAlerts,
  normalizeInfoAlerts,
  normalizeThresholds,
  normalizeOta,
  normalizeStatus,
  normalizeHistory,
  classifyAirQuality,
  computeDewPoint,
  computeAbsHumidity,
  triggeredMetrics,
  metricReading,
  deviceIdFromStatus,
};
