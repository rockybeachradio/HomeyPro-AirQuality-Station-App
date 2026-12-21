'use strict';

function getDevice(homey, deviceId) {
  const driver = homey.drivers.getDriver('airquality-station');
  return driver.getDevices().find((device) => device.id === deviceId || device.__id === deviceId) || null;
}

module.exports = {
  async getOverview({ homey, query }) {
    const deviceId = query && (query.deviceId || query.deviceid);
    let device = deviceId ? getDevice(homey, deviceId) : null;
    if (!device) {
      device = homey.app.getFirstDevice();
    }
    if (!device) {
      return { ok: false, error: 'no_device' };
    }
    return device.getWidgetPayload();
  },
};
