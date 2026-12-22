# Changelog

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
