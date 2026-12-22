# Changelog

## 1.2.0 — Firmware v2.2.x / v2.3.0 support

- Adds Dew Point, Absolute Humidity, Overall Air Quality Status, and Info Threshold Exceeded capabilities.
- Uses firmware v2.3.0 `dew_point`, `abs_humidity`, `overall_status`, and `info_alerts` when present.
- Computes dew point and absolute humidity from temperature and humidity on older firmware.
- Derives Info alerts from v2.2.x `thresholds.*_info_*` fields, and overall status from Warn/Info alerts.
- Adds Flow trigger **Info threshold exceeded** with `metric` and `value` tokens, separate from the existing Warn alarm.
- Adds Flow trigger **Overall air quality status changed** with a `status` token (`ok` / `info` / `warn`) and a matching condition card.
- Existing paired devices receive the new capabilities automatically on init.
- Remains compatible with firmware v2.1.x and v2.2.x stations and with existing Flow cards.

## 1.1.0 — Firmware v2.1.0 support

- Adds custom alarm capability `alarm_air_quality` from `status.alerts.any` (defaults to `false` on v2.0.0).
- Adds custom alarm capability `alarm_firmware_update` from `status.ota.update_available`.
- Stores and displays `firmware_version` and `latest_firmware_version` when the station reports OTA metadata.
- Adds Flow triggers for air-quality alerts and a firmware-update trigger with a `latest_version` token.
- Adds Flow action **Clean SEN55 Fan** (`POST /api/sen55/clean`).
- Existing paired devices receive the new capabilities automatically on init.
- Remains compatible with firmware v2.0.0 stations that do not expose `alerts`, `thresholds`, `ota`, or fan cleaning.

## 1.0.0 — Initial release

- Local SEN55 readings, Insights history, Flow cards, and a dashboard widget.
