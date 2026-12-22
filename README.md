# AirQuality Station for Homey Pro

Homey Apps SDK v3 app for the **AirQuality Station** (ESP32-C6 + Sensirion SEN55). Homey Pro polls the station on your LAN, shows a native device tile, records Insights history, and offers Flow cards plus a dashboard widget.

Firmware and hardware live in [rockybeachradio/AirQuality-Station](https://github.com/rockybeachradio/AirQuality-Station). Flash the v2 PlatformIO firmware from that repository so the local REST API below is available. App `1.1.0` supports firmware **v2.1.0** features and remains compatible with **v2.0.0** stations.

- App ID: `net.menrath.airquality-station`
- Homey compatibility: `>=12.3.0` (dashboard widgets require 12.3)
- Platform: Homey Pro (`local` only)
- Default hostname: `airquality-station.local` (HTTP port 80)

## What the app does

- Pairs by mDNS (`_http._tcp`) and by probing `airquality-station.local`, or by a manual IP/hostname that is tested with `GET /api/status` before the device is added.
- Publishes all eight SEN55 values plus Wi-Fi RSSI. Every SEN55 capability is stored in Homey Insights.
- Marks the device unavailable on timeout or HTTP errors, then available again after the next successful poll.
- Provides Flow triggers for VOC Index changes, a PM2.5 threshold, air-quality status changes, air-quality threshold alerts, and firmware updates, plus **Refresh E-Paper display** and **Clean SEN55 Fan** actions.
- Shows an **Air Quality Alert** when firmware v2.1.0 reports `alerts.any`, and a **Firmware Update Available** alarm from `ota.update_available`. Older v2.0.0 firmware leaves both alarms off.
- Includes the **Air quality overview** dashboard widget with live values and a 24 h PM2.5 sparkline from `/api/history`.

## Device capabilities

| Capability | Source | Insights |
|---|---|---|
| `measure_temperature` | SEN55 temperature | yes |
| `measure_humidity` | SEN55 humidity | yes |
| `measure_pm25` | SEN55 PM2.5 | yes |
| `measure_pm10` | SEN55 PM10 | yes |
| `measure_pm1` | SEN55 PM1.0 | yes |
| `measure_pm4` | SEN55 PM4.0 | yes |
| `measure_voc_index` | SEN55 VOC Index | yes |
| `measure_nox_index` | SEN55 NOx Index | yes |
| `measure_rssi` | Wi-Fi RSSI | yes |
| `alarm_air_quality` | `alerts.any` (v2.1.0; `false` on v2.0.0) | yes |
| `alarm_firmware_update` | `ota.update_available` (v2.1.0; `false` on v2.0.0) | yes |

Device settings: host/IP, polling interval (default 60 s, min 10, max 3600), temperature offset (`POST /api/settings`), plus read-only firmware version labels. Existing paired devices receive the new capabilities automatically on init.

## Local REST API (firmware v2)

The Homey app talks only to the station on the LAN. No cloud account is required.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/status` | Live SEN55 readings and device info |
| `GET` | `/api/history` | 24 h ring buffer for the sparkline |
| `POST` | `/api/refresh` | Immediate e-paper refresh |
| `POST` | `/api/settings` | Update station settings such as `temp_offset` |
| `POST` | `/api/sen55/clean` | SEN55 10-second fan self-cleaning (firmware v2.1.0+) |

### `GET /api/status` — expected JSON

Firmware v2 currently returns a flat object:

```json
{
  "device": "airquality-station",
  "firmware": "2.0.0-m1",
  "valid": true,
  "pm1": 3.1,
  "pm25": 6.2,
  "pm4": 7.0,
  "pm10": 8.4,
  "humidity": 44.5,
  "temperature": 21.4,
  "voc": 98,
  "nox": 1,
  "temp_offset": 0.0,
  "full_refresh_every": 30,
  "rssi": -61,
  "uptime": 1234,
  "wifi": true,
  "mqtt": false,
  "ap": false,
  "ip": "192.168.1.40",
  "ssid": "HomeWiFi",
  "mac": "AA:BB:CC:DD:EE:FF",
  "history": 120
}
```

Firmware **v2.1.0** adds nested `alerts`, `thresholds`, and `ota` objects:

```json
{
  "alerts": { "any": false, "temp": false, "humidity": false, "voc": false, "nox": false, "pm1": false, "pm25": false, "pm4": false, "pm10": false },
  "thresholds": { "temp_min": 19.0, "temp_max": 22.0, "humidity_min": 40.0, "humidity_max": 60.0, "voc_max": 400.0, "nox_max": 40.0, "pm1_max": 10.0, "pm25_max": 15.0, "pm4_max": 25.0, "pm10_max": 40.0, "hysteresis_pct": 2.0 },
  "ota": { "current_version": "2.1.0", "latest_version": "2.1.0", "update_available": false, "checking": false, "updating": false, "progress": 0, "error": "" }
}
```

If those objects are missing, the app treats `alerts.any` as `false` and leaves OTA metadata empty.

The app is resilient to common aliases and one nested object:

| Canonical field | Accepted keys |
|---|---|
| temperature | `temperature`, `temp` |
| humidity | `humidity`, `rh` |
| PM1.0 | `pm1`, `pm1_0` |
| PM2.5 | `pm25`, `pm2_5` |
| PM4.0 | `pm4`, `pm4_0` |
| PM10 | `pm10` |
| VOC Index | `voc`, `voc_index` |
| NOx Index | `nox`, `nox_index` |
| nested objects | `readings`, `sensors` |

A response is treated as an AirQuality Station when `device` contains `airquality`, or when firmware plus PM2.5 and VOC fields are present.

### `GET /api/history` — expected JSON

```json
{
  "interval_s": 60,
  "samples": [
    {
      "ts": 1734780000,
      "pm1": 3.1,
      "pm25": 6.2,
      "pm4": 7.0,
      "pm10": 8.4,
      "humidity": 44.5,
      "temperature": 21.4,
      "voc": 98,
      "nox": 1
    }
  ]
}
```

The widget also accepts `points`, `history`, or a bare array of samples.

### `POST /api/refresh`

No body required. Success response: `{"ok":true}`.

### `POST /api/settings`

JSON body. The Homey temperature-offset setting sends:

```json
{ "temp_offset": -0.5 }
```

### `POST /api/sen55/clean`

Starts the SEN55 fan self-cleaning cycle (about 10 seconds). Available on firmware v2.1.0 and newer. Success response: `{"ok":true}`.

## Install locally with the Homey CLI

Requirements: Node.js 24+, the Homey CLI, and a Homey Pro on the same account. The station and Homey Pro must share a LAN.

1. Install the CLI and sign in:

```bash
npm install -g homey
homey login
```

2. Select the Homey Pro if the CLI asks for a device:

```bash
homey select
```

3. From this repository, install the app:

```bash
homey app install
```

4. In the Homey app, add a device → **AirQuality Station**. Wait for discovery, or enter `airquality-station.local` / the station IP and tap **Test connection**.

Useful checks:

```bash
node --check app.js
npm test
homey app validate --level publish
```

## Publish a test or store version

1. Confirm publish-level validation passes with zero errors:

```bash
homey app validate --level publish
```

2. Publish to the Homey Developer Dashboard:

```bash
homey app publish
```

3. Open [Homey Developer Tools](https://tools.developer.homey.app), choose the app, and release a **Test** version for selected users. Submit for certification when you want a public store listing.

`homey app publish` asks for a version bump and changelog if needed. Do not publish until `validate --level publish` reports no errors.

## Pairing notes

- Discovery looks at mDNS `_http._tcp` and always probes `airquality-station.local`.
- Manual pairing is required when mDNS is blocked. The pairing view calls `GET /api/status` and only continues after a valid station response.
- After pairing you can change the host in device settings if the IP address changes. Prefer the `.local` hostname when mDNS works.

## Flow cards

**When**

- VOC Index changed
- PM2.5 rises above a threshold
- Air quality status changed (`good`, `moderate`, `poor`, `unhealthy`)
- Air quality threshold alert turned on / off
- Firmware update became available (`latest_version` token)

**Then**

- Refresh E-Paper display (`POST /api/refresh`)
- Clean SEN55 Fan (`POST /api/sen55/clean`, firmware v2.1.0+)

Air-quality status is derived from PM2.5, VOC Index and NOx Index so Flows can react without extra hardware.

## Widget

Add **Air quality overview** to a Homey dashboard and pick the station. The widget shows temperature, humidity, PM2.5, VOC Index, NOx Index and a compact 24 h PM2.5 trend fetched through the app API from `/api/history`.
