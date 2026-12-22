'use strict';

const Homey = require('homey');
const api = require('../../lib/station-api');
const {
  classifyAirQuality,
  normalizeHost,
  triggeredMetrics,
  metricReading,
} = require('../../lib/normalize');

const CAPABILITY_MAP = {
  measure_temperature: 'temperature',
  measure_humidity: 'humidity',
  measure_dew_point: 'dew_point',
  measure_abs_humidity: 'abs_humidity',
  measure_pm25: 'pm25',
  measure_pm10: 'pm10',
  measure_pm1: 'pm1',
  measure_pm4: 'pm4',
  measure_voc_index: 'voc',
  measure_nox_index: 'nox',
  measure_rssi: 'rssi',
};

const ALARM_CAPABILITIES = ['alarm_air_quality', 'alarm_air_quality_info', 'alarm_firmware_update'];
const STATUS_CAPABILITIES = ['overall_air_quality_status'];

class AirQualityStationDevice extends Homey.Device {
  async onInit() {
    this.polling = false;
    this.pollTimer = null;
    this.lastStatus = null;
    this.lastAirQuality = null;
    this.lastPm25 = null;
    this.lastFirmwareUpdateAvailable = this.getCapabilityValue('alarm_firmware_update') === true;
    this.lastInfoAlert = this.getCapabilityValue('alarm_air_quality_info') === true;
    this.lastOverallStatus = this.getCapabilityValue('overall_air_quality_status') || null;

    this.pm25Trigger = this.homey.flow.getDeviceTriggerCard('pm25_threshold');
    this.airQualityTrigger = this.homey.flow.getDeviceTriggerCard('air_quality_status_changed');
    this.firmwareUpdateTrigger = this.homey.flow.getDeviceTriggerCard('firmware_update_available');
    this.infoThresholdTrigger = this.homey.flow.getDeviceTriggerCard('info_threshold_exceeded');
    this.overallStatusTrigger = this.homey.flow.getDeviceTriggerCard('overall_status_changed');

    await this.ensureCapabilities();
    this.startPolling();
    this.poll().catch((err) => this.error(err));
    this.log(`AirQuality Station device init (${this.getHost()})`);
  }

  async onAdded() {
    this.log('AirQuality Station added');
  }

  async onSettings({ newSettings, changedKeys }) {
    if (changedKeys.includes('host')) {
      const host = normalizeHost(newSettings.host);
      if (!host) {
        throw new Error(this.homey.__('settings.host_invalid'));
      }
      newSettings.host = host;
      await api.probe(host, { timeoutMs: 5000 });
    }

    if (changedKeys.includes('poll_interval')) {
      const interval = Number(newSettings.poll_interval);
      if (!Number.isFinite(interval) || interval < 10 || interval > 3600) {
        throw new Error(this.homey.__('settings.poll_invalid'));
      }
    }

    if (changedKeys.includes('temp_offset')) {
      const offset = Number(newSettings.temp_offset);
      if (!Number.isFinite(offset) || offset < -10 || offset > 10) {
        throw new Error(this.homey.__('settings.offset_invalid'));
      }
      await api.updateSettings(normalizeHost(newSettings.host || this.getHost()), { temp_offset: offset });
    }

    this.homey.setTimeout(() => {
      this.startPolling();
      this.poll().catch((err) => this.error(err));
    }, 250);
  }

  async onRenamed(name) {
    this.log(`Renamed to ${name}`);
  }

  async onDeleted() {
    this.stopPolling();
    this.log('AirQuality Station deleted');
  }

  onUninit() {
    this.stopPolling();
  }

  getHost() {
    return normalizeHost(this.getSetting('host') || this.getStoreValue('host') || 'airquality-station.local');
  }

  getPollIntervalMs() {
    const seconds = Number(this.getSetting('poll_interval'));
    const clamped = Number.isFinite(seconds) ? Math.min(3600, Math.max(10, seconds)) : 60;
    return clamped * 1000;
  }

  async ensureCapabilities() {
    const capabilities = [...Object.keys(CAPABILITY_MAP), ...ALARM_CAPABILITIES, ...STATUS_CAPABILITIES];
    for (const capability of capabilities) {
      if (!this.hasCapability(capability)) {
        try {
          await this.addCapability(capability);
        } catch (err) {
          this.error(`Unable to add capability ${capability}`, err);
        }
      }
    }

    for (const capability of ALARM_CAPABILITIES) {
      if (this.hasCapability(capability) && this.getCapabilityValue(capability) == null) {
        await this.setCapabilityValue(capability, false).catch((err) => this.error(err));
      }
    }

    if (this.hasCapability('overall_air_quality_status') && this.getCapabilityValue('overall_air_quality_status') == null) {
      await this.setCapabilityValue('overall_air_quality_status', 'ok').catch((err) => this.error(err));
    }
  }

  startPolling() {
    this.stopPolling();
    this.pollTimer = this.homey.setInterval(() => {
      this.poll().catch((err) => this.error(err));
    }, this.getPollIntervalMs());
  }

  stopPolling() {
    if (this.pollTimer) {
      this.homey.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  async poll() {
    if (this.polling) return this.lastStatus;
    this.polling = true;
    try {
      const status = await api.getStatus(this.getHost(), { timeoutMs: 8000 });
      this.lastStatus = status;
      await this.applyStatus(status);
      if (!this.getAvailable()) {
        await this.setAvailable();
      }
      return status;
    } catch (err) {
      this.error(`Poll failed for ${this.getHost()}: ${err.message}`);
      try {
        await this.setUnavailable(this.homey.__('device.unavailable'));
      } catch (unavailableErr) {
        this.error(unavailableErr);
      }
      return null;
    } finally {
      this.polling = false;
    }
  }

  async setCapabilityIfChanged(capability, value) {
    if (!this.hasCapability(capability)) return;
    const current = this.getCapabilityValue(capability);
    if (current !== value) {
      await this.setCapabilityValue(capability, value);
    }
  }

  async applyStatus(status) {
    if (status.valid === false) {
      this.log('Station reported invalid SEN55 readings; keeping last values');
    }

    for (const [capability, key] of Object.entries(CAPABILITY_MAP)) {
      if (!this.hasCapability(capability)) continue;
      const value = status[key];
      if (value === null || value === undefined) continue;
      const current = this.getCapabilityValue(capability);
      if (current !== value) {
        await this.setCapabilityValue(capability, value);
      }
    }

    const airQualityAlert = Boolean(status.alerts && status.alerts.any);
    await this.setCapabilityIfChanged('alarm_air_quality', airQualityAlert);

    const infoAlert = Boolean(status.info_alerts && status.info_alerts.any);
    await this.setCapabilityIfChanged('alarm_air_quality_info', infoAlert);

    const overallStatus = status.overall_status || 'ok';
    await this.setCapabilityIfChanged('overall_air_quality_status', overallStatus);

    const updateAvailable = Boolean(status.ota && status.ota.update_available);
    await this.setCapabilityIfChanged('alarm_firmware_update', updateAvailable);

    if (status.firmware) {
      await this.setStoreValue('firmware', status.firmware).catch(() => {});
    }
    if (status.mac) {
      await this.setStoreValue('mac', status.mac).catch(() => {});
    }

    await this.updateFirmwareMetadata(status);
    await this.emitFlowEvents(status);
  }

  async updateFirmwareMetadata(status) {
    const ota = status.ota;
    const firmwareVersion = (ota && ota.current_version) || status.firmware || null;
    const latestFirmwareVersion = (ota && ota.latest_version) || null;
    const settingsPatch = {};

    if (firmwareVersion) {
      await this.setStoreValue('firmware_version', firmwareVersion).catch(() => {});
      if (this.getSetting('firmware_version') !== firmwareVersion) {
        settingsPatch.firmware_version = firmwareVersion;
      }
    }

    if (ota) {
      const latestValue = latestFirmwareVersion || this.homey.__('settings.firmware_unknown');
      await this.setStoreValue('latest_firmware_version', latestFirmwareVersion).catch(() => {});
      if (this.getSetting('latest_firmware_version') !== latestValue) {
        settingsPatch.latest_firmware_version = latestValue;
      }
    }

    if (Object.keys(settingsPatch).length) {
      await this.setSettings(settingsPatch).catch((err) => this.error(err));
    }
  }

  async emitFlowEvents(status) {
    if (status.pm25 !== null && status.pm25 !== undefined) {
      const previous = this.lastPm25;
      this.lastPm25 = status.pm25;
      if (previous === null || status.pm25 !== previous) {
        await this.pm25Trigger.trigger(this, { pm25: status.pm25 }, { pm25: status.pm25 }).catch((err) => this.error(err));
      }
    }

    const airQuality = classifyAirQuality(status);
    if (this.lastAirQuality && this.lastAirQuality !== airQuality) {
      await this.airQualityTrigger
        .trigger(this, { status: airQuality, previous: this.lastAirQuality }, { status: airQuality })
        .catch((err) => this.error(err));
    }
    this.lastAirQuality = airQuality;

    const updateAvailable = Boolean(status.ota && status.ota.update_available);
    if (updateAvailable && this.lastFirmwareUpdateAvailable !== true) {
      const tokens = {
        latest_version: (status.ota && status.ota.latest_version) || '',
        current_version: (status.ota && status.ota.current_version) || status.firmware || '',
      };
      await this.firmwareUpdateTrigger.trigger(this, tokens, tokens).catch((err) => this.error(err));
    }
    this.lastFirmwareUpdateAvailable = updateAvailable;

    const infoAlert = Boolean(status.info_alerts && status.info_alerts.any);
    if (infoAlert && this.lastInfoAlert !== true) {
      const metrics = triggeredMetrics(status.info_alerts);
      const metric = metrics.join(',');
      const value = metrics.length ? metricReading(status, metrics[0]) : null;
      const tokens = {
        metric,
        value: value === null || value === undefined ? 0 : value,
      };
      await this.infoThresholdTrigger.trigger(this, tokens, tokens).catch((err) => this.error(err));
    }
    this.lastInfoAlert = infoAlert;

    const overallStatus = status.overall_status || 'ok';
    if (this.lastOverallStatus && this.lastOverallStatus !== overallStatus) {
      await this.overallStatusTrigger
        .trigger(this, { status: overallStatus }, { status: overallStatus })
        .catch((err) => this.error(err));
    }
    this.lastOverallStatus = overallStatus;
  }

  getOverallAirQualityStatus() {
    if (this.lastStatus && this.lastStatus.overall_status) return this.lastStatus.overall_status;
    return this.getCapabilityValue('overall_air_quality_status') || 'ok';
  }

  async refreshDisplay() {
    await api.refreshDisplay(this.getHost(), { timeoutMs: 8000 });
    return true;
  }

  async cleanFan() {
    try {
      await api.cleanFan(this.getHost(), { timeoutMs: 20000 });
      return true;
    } catch (err) {
      if (err && err.code === 'CLEAN_UNSUPPORTED') {
        throw new Error(this.homey.__('device.clean_unsupported'));
      }
      throw err;
    }
  }

  async getWidgetPayload() {
    let status = this.lastStatus;
    if (!status) {
      status = await this.poll();
    }

    let history = { interval_s: 60, samples: [] };
    try {
      history = await api.getHistory(this.getHost(), { timeoutMs: 8000 });
    } catch (err) {
      this.error(`History fetch failed: ${err.message}`);
    }

    const airQuality = status ? classifyAirQuality(status) : this.lastAirQuality;
    return {
      ok: Boolean(status),
      available: this.getAvailable(),
      name: this.getName(),
      host: this.getHost(),
      airQuality,
      status: status
        ? {
            temperature: status.temperature,
            humidity: status.humidity,
            dew_point: status.dew_point,
            abs_humidity: status.abs_humidity,
            pm25: status.pm25,
            pm10: status.pm10,
            pm1: status.pm1,
            pm4: status.pm4,
            voc: status.voc,
            nox: status.nox,
            rssi: status.rssi,
            firmware: status.firmware,
            alerts: status.alerts,
            info_alerts: status.info_alerts,
            overall_status: status.overall_status,
            ota: status.ota,
          }
        : {
            temperature: this.getCapabilityValue('measure_temperature'),
            humidity: this.getCapabilityValue('measure_humidity'),
            pm25: this.getCapabilityValue('measure_pm25'),
            voc: this.getCapabilityValue('measure_voc_index'),
            nox: this.getCapabilityValue('measure_nox_index'),
          },
      history: (history.samples || []).map((sample) => ({
        ts: sample.ts,
        pm25: sample.pm25,
        voc: sample.voc,
        temperature: sample.temperature,
      })),
    };
  }
}

module.exports = AirQualityStationDevice;
