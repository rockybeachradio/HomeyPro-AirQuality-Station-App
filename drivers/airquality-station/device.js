'use strict';

const Homey = require('homey');
const api = require('../../lib/station-api');
const { classifyAirQuality, normalizeHost } = require('../../lib/normalize');

const CAPABILITY_MAP = {
  measure_temperature: 'temperature',
  measure_humidity: 'humidity',
  measure_pm25: 'pm25',
  measure_pm10: 'pm10',
  measure_pm1: 'pm1',
  measure_pm4: 'pm4',
  measure_voc_index: 'voc',
  measure_nox_index: 'nox',
  measure_rssi: 'rssi',
};

class AirQualityStationDevice extends Homey.Device {
  async onInit() {
    this.polling = false;
    this.pollTimer = null;
    this.lastStatus = null;
    this.lastAirQuality = null;
    this.lastPm25 = null;

    this.pm25Trigger = this.homey.flow.getDeviceTriggerCard('pm25_threshold');
    this.airQualityTrigger = this.homey.flow.getDeviceTriggerCard('air_quality_status_changed');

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
    for (const capability of Object.keys(CAPABILITY_MAP)) {
      if (!this.hasCapability(capability)) {
        try {
          await this.addCapability(capability);
        } catch (err) {
          this.error(`Unable to add capability ${capability}`, err);
        }
      }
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

    if (status.firmware) {
      await this.setStoreValue('firmware', status.firmware).catch(() => {});
    }
    if (status.mac) {
      await this.setStoreValue('mac', status.mac).catch(() => {});
    }

    await this.emitFlowEvents(status);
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
  }

  async refreshDisplay() {
    await api.refreshDisplay(this.getHost(), { timeoutMs: 8000 });
    return true;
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
            pm25: status.pm25,
            pm10: status.pm10,
            pm1: status.pm1,
            pm4: status.pm4,
            voc: status.voc,
            nox: status.nox,
            rssi: status.rssi,
            firmware: status.firmware,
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
