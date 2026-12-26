# TODO

Done items are written up in API_CHANGES.md (unregistered-device detection is
§14; the minimum-confidence filter is live as `min_confidence` on `/mosquito`).

## Detection-link-down alert (`esp1_link_alive`)

**Problem:** each trap is two boards. The Listener Unit runs mosquito
detection, the Gateway Unit publishes to MQTT. `esp1_link_alive` reports
whether the Gateway can reach the Listener. A device can be online while its
detection is dead, and then "no mosquito events" means *unknown*, not zero
(MQTT_Schema_Reference.pdf).

**Already built:** the flag is stored on every reading, a detector warning
badge shows it (`components/devices/DetectorWarning.tsx`), and the
data-quality page reports it.

**Still to do:**

1. ~~**Alert**~~ — done: `DETECTION_LINK_DOWN` / `DETECTION_LINK_RESTORED`,
   edge-triggered in `handle_sensor_data` against the last *known* non-test
   value (readings without the flag change nothing), gated by the
   `offline_alerts` preference. Migration `e6f7a8b9c0d1`.
2. **Chart shading (optional, decide separately)** — shade windows on
   mosquito-count charts where the flag was `false`, so zeros during an
   outage aren't read as real absence. Needs a per-bucket "link was down"
   aggregate from `sensor_device_readings`.

**Notes:** keep `null` (older firmware, unknown) distinct from `false` (real
link-down report). Test-mode readings must not trigger the alert.
