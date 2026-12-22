'use strict';

const Homey = require('homey');
const api = require('../../lib/station-api');
const { normalizeHost, deviceIdFromStatus } = require('../../lib/normalize');

const DEFAULT_HOST = 'airquality-station.local';
const DISCOVERY_ID = 'airquality-http';

class AirQualityStationDriver extends Homey.Driver {
  async onInit() {
    this.pendingPairDevice = null;

    this.homey.flow.getActionCard('refresh_epaper').registerRunListener(async (args) => {
      await args.device.refreshDisplay();
    });

    this.homey.flow.getActionCard('clean_sen55_fan').registerRunListener(async (args) => {
      await args.device.cleanFan();
    });

    this.homey.flow.getDeviceTriggerCard('pm25_threshold').registerRunListener(async (args, state) => {
      const value = Number(state.pm25);
      const threshold = Number(args.threshold);
      return Number.isFinite(value) && Number.isFinite(threshold) && value >= threshold;
    });

    this.homey.flow.getConditionCard('overall_air_quality_status_is').registerRunListener(async (args) => {
      const current = args.device.getOverallAirQualityStatus();
      return current === args.status;
    });

    this.log('AirQuality Station driver ready');
  }

  async onPair(session) {
    this.pendingPairDevice = null;

    session.setHandler('discover', async () => this.discoverStations());

    session.setHandler('test_connection', async (data) => {
      const host = normalizeHost(data && data.host);
      if (!host) {
        throw new Error(this.homey.__('pair.errors.host_required'));
      }
      const status = await api.probe(host, { timeoutMs: 5000 });
      const device = this.toPairDevice(status, host);
      this.pendingPairDevice = device;
      return {
        ok: true,
        device,
        status: {
          temperature: status.temperature,
          humidity: status.humidity,
          pm25: status.pm25,
          voc: status.voc,
          firmware: status.firmware,
          ip: status.ip,
        },
      };
    });

    session.setHandler('select_discovered', async (data) => {
      const host = normalizeHost(data && data.host);
      if (!host) {
        throw new Error(this.homey.__('pair.errors.host_required'));
      }
      const status = await api.probe(host, { timeoutMs: 5000 });
      this.pendingPairDevice = this.toPairDevice(status, host);
      return this.pendingPairDevice;
    });

    session.setHandler('list_devices', async () => {
      if (this.pendingPairDevice) return [this.pendingPairDevice];
      return this.discoverStations();
    });
  }

  toPairDevice(status, host) {
    const id = deviceIdFromStatus(status, host);
    const preferredHost = this.preferredHost(status, host);
    return {
      name: 'AirQuality Station',
      data: { id },
      settings: {
        host: preferredHost,
        poll_interval: 60,
        temp_offset: 0,
        firmware_version: (status.ota && status.ota.current_version) || status.firmware || '—',
        latest_firmware_version: (status.ota && status.ota.latest_version) || '—',
      },
      store: {
        firmware: status.firmware || null,
        firmware_version: (status.ota && status.ota.current_version) || status.firmware || null,
        latest_firmware_version: (status.ota && status.ota.latest_version) || null,
        mac: status.mac || null,
      },
    };
  }

  preferredHost(status, enteredHost) {
    const entered = normalizeHost(enteredHost);
    if (entered.endsWith('.local') || entered === DEFAULT_HOST) return entered;
    if (entered && !/^\d+\.\d+\.\d+\.\d+$/.test(entered.split(':')[0])) {
      return entered;
    }
    if (status && status.ip) return status.ip;
    return entered || DEFAULT_HOST;
  }

  async discoverStations() {
    const candidates = new Map();
    candidates.set(DEFAULT_HOST, { host: DEFAULT_HOST, source: 'mdns-hostname' });

    try {
      const strategy = this.homey.discovery.getStrategy(DISCOVERY_ID);
      const results = strategy.getDiscoveryResults() || {};
      for (const result of Object.values(results)) {
        const hostName = String(result.host || result.name || '').replace(/\.$/, '');
        const address = result.address;
        const haystack = `${hostName} ${result.name || ''} ${result.fullname || ''}`.toLowerCase();
        if (!haystack.includes('airquality')) continue;
        if (hostName) candidates.set(normalizeHost(hostName), { host: normalizeHost(hostName), source: 'mdns' });
        if (address) candidates.set(address, { host: address, source: 'mdns-address' });
      }
    } catch (err) {
      this.error('Discovery strategy unavailable', err);
    }

    const devices = [];
    const seenIds = new Set();
    for (const candidate of candidates.values()) {
      try {
        const status = await api.probe(candidate.host, { timeoutMs: 3500 });
        const pairDevice = this.toPairDevice(status, candidate.host);
        if (seenIds.has(pairDevice.data.id)) continue;
        seenIds.add(pairDevice.data.id);
        devices.push(pairDevice);
      } catch (err) {
        this.log(`Probe failed for ${candidate.host}: ${err.message}`);
      }
    }
    return devices;
  }
}

module.exports = AirQualityStationDriver;
