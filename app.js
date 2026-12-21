'use strict';

const Homey = require('homey');

class AirQualityStationApp extends Homey.App {
  async onInit() {
    this.log('AirQuality Station app started');
  }

  getDriverSafe() {
    try {
      return this.homey.drivers.getDriver('airquality-station');
    } catch (err) {
      this.error(err);
      return null;
    }
  }

  findDeviceById(deviceId) {
    const driver = this.getDriverSafe();
    if (!driver || !deviceId) return null;
    return driver.getDevices().find((device) => device.id === deviceId || device.__id === deviceId) || null;
  }

  getFirstDevice() {
    const driver = this.getDriverSafe();
    if (!driver) return null;
    return driver.getDevices()[0] || null;
  }
}

module.exports = AirQualityStationApp;
