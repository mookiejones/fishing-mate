# LiTime 36V 50Ah bow battery — Bluetooth LE protocol

How the LiTime Android app reads the bow battery, and how Fishing Mate can read the same data on the Jetson Orin Nano. Written for Charles's **LiTime 36V 50Ah LiFePO4** in the bow.

## Charles's battery

Confirmed by Charles on 2026-12-27:

- **Battery:** LiTime **36V 50Ah** LiFePO4 with a Bluetooth BMS, mounted in the bow. It is a **36V** pack, not 12V.
- **Loads:** the **36V Minn Kota Riptide trolling motor is the only load**. Nothing else is connected to this battery.
- **Never a power source for electronics:** this battery must **never** power the Jetson, cameras, or other electronics. At full charge a 36V (12S) LiFePO4 pack is above the **9–40V** input limit of the 12V→19V converter. The Jetson and cameras stay on the **stern 12V** system.
- **Name in the LiTime app:** `36050BNN100-B02817`. This matches the app's second scan pattern, `[L]-[0-9A-Za-z]{11}-[A-Z][0-9]{5}`, so the battery most likely advertises over BLE as **`L-36050BNN100-B02817`** (*unverified* until a live scan).
- **App reading (screenshot):** **40.2 V**, **0.0 A**, **99%** SOC, **49.5 Ah** capacity. 40.2 V ÷ 12 ≈ 3.35 V per cell, which points to a **12-cell (12S)** pack.
- **Expected reply variant:** most likely the **12-cell, 105-byte V1** status reply (V1 has 16 cell slots, enough for 12 cells) (*unverified*). Expect 12 non-zero cell voltages and the rest of the 16 slots at 0.
- **Still to confirm live:** the advertised name, the reply length, and the cell count. See the [live test checklist](#8-live-test-checklist-charless-battery).

**Status:** reverse-engineered from the app plus cross-checked against open-source projects. **Not yet tested against Charles's battery.** Items marked *unverified* need a live BLE session on the boat or bench.

Sources:

- LiTime Android app `com.litime.ble` **v3.3.0** (versionCode 3030000, the current Google Play release, updated 2026-11-11). The app is Flutter (Dart 3.11.5 AOT), so the BLE logic lives in `libapp.so`. It was recovered with [blutter](https://github.com/worawit/blutter). The APK and decompiled output are **not** in this repo.
- [calledit/LiTime_BMS_bluetooth](https://github.com/calledit/LiTime_BMS_bluetooth) — Web Bluetooth page, "reverse-engineered from the LiTime App" (2024).
- [dmytro-tsepilov/pq_bms_bluetooth](https://github.com/dmytro-tsepilov/pq_bms_bluetooth) — Python/bleak library, tested on PowerQueen 12V 100Ah, community-tested on 25.6V 100Ah and 12V 140Ah.
- [rubenmuehlhans/litime-ble-hacs](https://github.com/rubenmuehlhans/litime-ble-hacs) — Home Assistant integration for LiTime/Redodo/PowerQueen (2026).
- [va13ak/esp_redodo_bms](https://github.com/va13ak/esp_redodo_bms) — ESPHome monitor for Redodo (2026).

The app, the 2024 browser project, and the three later projects all agree on the UUIDs, the `0x13` status query, the frame layout, the checksum, and the V1 field offsets. Confidence in the core read path is **high**. Confidence is lower on the optional password feature, on which temperature slot is which, and on the exact meaning of a few status bits.

## 1. Transport

| Item | Finding | Source |
|---|---|---|
| Radio | **Bluetooth Low Energy** (GATT). The app uses `flutter_blue_plus`. This is separate from the Minn Kota i-Pilot Bluetooth **Classic** SPP link. | App manifest (`BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT`), app code |
| Pairing / bonding | **None.** The app never calls bond/pair APIs. Community tools also connect without pairing. | App code, pq_bms_bluetooth README |
| Scan filter | The app scans with no OS filter and keeps names that match `^LT-` or `[L]-[0-9A-Za-z]{11}-[A-Z][0-9]{5}$`. `L-S…` names are a different ("QingLan") device family, such as shunts. | App `RegExpUtil::isBleName` |
| Advertised service | Community reports service `0xFFE0` in the advertisement. The app does not filter on it. | HACS, calledit |
| Manufacturer data | Company ID `0xB0B4`. When the payload is at least 8 bytes and **byte index 6 == 0x50**, the app treats the battery as having its optional **connection password** turned on. | App `add_ble_device.dart` |
| GATT service | `0000ffe0-0000-1000-8000-00805f9b34fb` | App `BLE::_discoverFeatures`, all community projects |
| Notify characteristic | `0000ffe1-0000-1000-8000-00805f9b34fb` — the app subscribes to notifications here | App |
| Write characteristic | `0000ffe2-0000-1000-8000-00805f9b34fb` — default write target. The app writes **with response** by default. | App `BLE::_write` |
| Alternate write/notify | PowerQueen library writes and subscribes on **FFE1** only. Some modules expose write on FFE1. Try FFE2 first, fall back to FFE1 if FFE2 is missing. | pq_bms_bluetooth, HACS fallback |
| Other GATT family | Devices named `L-S…` use TI service `f000ffc0-0451-4000-b000-000000000000` with `ffc1`/`ffc2`. Not expected on the bow battery. | App |
| Timing in app | Minimum 100 ms between writes. Command response timeout 2 s. The battery details page polls every **5 s**. | App `BLEConfig`, `_pollingBatteryData` |

Only one BLE central can be connected to the BMS at a time. If the phone app is connected, the Jetson cannot connect, and the other way round.

## 2. Authentication / password

- There is no Bluetooth pairing and no key exchange for normal reads.
- Newer firmware supports an optional **connection password** (the app calls it `BleEncryption`). It uses a second frame type that starts with `0xFB` and ends with `0xBB`. Commands `encryption 01..04` verify, set, or clear the password. When a stored password exists, the app sends it. Otherwise it tries a default placeholder password. If the battery reports that a password is required, the app asks the user (6 digits on some models, 4 on others).
- Community projects from 2024–2026 read LiTime/Redodo/PowerQueen batteries with plain `0x13` and no password step. So a battery with the password feature **off** (the default, as far as we know) answers `0x13` directly.
- *Unverified:* whether Charles's battery has the password feature, and whether a password-enabled battery refuses `0x13` until verified. If the advertisement shows manufacturer byte 6 == `0x50`, expect the password flow.

## 3. Frame layout (normal protocol)

Requests and responses share one layout. Multi-byte **length** is big-endian. Multi-byte **data** fields are little-endian.

| Offset | Size | Request | Response |
|---|---|---|---|
| 0 | 1 | Address, `0x00` | Address, `0x00` |
| 1–2 | 2 | Length, big-endian = (bytes from offset 3 through the checksum) = total length − 4 | Same |
| 3 | 1 | `0x01` | Info/direction byte |
| 4 | 1 | Command ID | Command ID echoed |
| 5–6 | 2 | `0x55 0xAA` | Start of payload / protocol bytes |
| 7 | 1 | (payload if any) | **Response status**, must be `0x00` |
| 8 … | n | Payload | Payload |
| last | 1 | Checksum | Checksum |

Length rule, as the app checks it: `total length == length_field + 4`.

Note on the community "marker": the HACS integration treats `byte[2] == 0x65` as the start of a status response. Byte 2 is the low byte of the big-endian length, and for a **105-byte** V1 frame the length is 105 − 4 = 101 = `0x65`. So it works as a start marker for V1 frames only. A 153-byte V2 frame has length 149 = `0x95`. Reassembly should use the length field, not a fixed marker.

### Checksum

The checksum is an 8-bit sum of every byte **except byte 0 (address) and the checksum byte itself**:

```
checksum = sum(frame[1:-1]) & 0xFF
```

Because byte 0 is `0x00` in practice, this equals the sum of all bytes before the checksum, which is how pq_bms_bluetooth checks responses. The app skips byte 0 explicitly (`CInterceptor::_instCheck`, `_sendInstComp`).

Example: status query `00 00 04 01 13 55 AA 17` → 0x00+0x04+0x01+0x13+0x55+0xAA = 0x117 → 0x17.

## 4. Commands

All simple commands are 8 bytes: `00 00 04 01 <cmd> 55 AA <sum>`.

| Cmd | Frame | Meaning | Use in Fishing Mate |
|---|---|---|---|
| `0x13` | `00 00 04 01 13 55 AA 17` | Query battery status (the main data frame) | **Read. Use this.** |
| `0x16` | `00 00 04 01 16 55 AA 1A` | Firmware / hardware version, manufacture date | Read, optional, once |
| `0x43` | `00 00 04 01 43 55 AA 47` | Nominal capacity | Read, optional |
| `0x10` | `00 00 04 01 10 55 AA 14` | Serial number (community says often not implemented) | Read, optional. Do not publish the serial. |
| `0x41` | `00 00 04 01 41 55 AA 45` | Get SOH and SOC (listed by community) | Not needed |
| `0x20` | — | Set BMS clock. The app sends the phone time after connecting on some firmware ("HR"). | Not needed for reads |
| `0x01` / `0x02` | `… 01 … 05` / `… 02 … 06` | Product registration / disconnect registration (community names) | Not needed |
| `0x0C` | `00 00 04 01 0C 55 AA 10` | **Discharge MOSFET ON** | **Write — never send** |
| `0x0D` | `00 00 04 01 0D 55 AA 11` | **Discharge MOSFET OFF** (cuts power from the battery) | **Write — never send** |
| `0x0A` / `0x0B` | `… 0A … 0E` / `… 0B … 0F` | Charge MOSFET on / off (community; not seen in app v3.3.0 senders) | **Write — never send** |
| `0x60` | `00 00 04 01 60 55 AA 64` | **Shutdown** (app control panel) | **Write — never send** |
| `0x17`, `0x18`, `0x19`, `0x1A`, `0x67` | — | Heating mode, forced discharge, parallel settings (app control panel) | **Write — never send** |
| `0x40`, `0x64` | — | Set SOC/SOH, sleep (community list) | **Write — never send** |
| OTA `0x71`, `0x75`–`0x78` | — | Firmware update | **Never send** |

**Safety:** the Fishing Mate reader is **read-only**. Turning the discharge MOSFET off would cut power to whatever the bow battery feeds (the trolling motor). The poller must contain no code path that builds `0x0A`–`0x0D`, `0x60`, or any other write command, and should ideally refuse to send anything except `0x13` (plus optional `0x16`/`0x43`).

## 5. Status response (`0x13`) fields

The app picks the layout by frame length (`C13::resultFormat`): **105 bytes → V1**, **153 bytes → V2**. Any other length is parsed as V1. Charles's 36V 50Ah battery is most likely a 12-cell pack and is expected to answer with the 105-byte V1 frame (*unverified*).

### V1 layout (105-byte frame, 16 cell slots, 5 temperature slots)

| Offset | Type | App field name | Meaning | Scale |
|---|---|---|---|---|
| 8–11 | uint32 LE | `outputVoltage` | Output / terminal voltage (calledit: "measured total voltage") | mV → V ÷ 1000 |
| 12–15 | uint32 LE | `batteryVoltage` | Pack voltage (calledit: "cells added together"). **The app displays this one as the battery voltage.** | mV → V ÷ 1000 |
| 16–47 | 16 × uint16 LE | `battery1Voltage`…`battery16Voltage` | Cell voltages. Unused slots are 0. 12V LiFePO4 = 4 cells; Charles's 36V LiFePO4 is expected to be 12 cells, so slots 13–16 should read 0 (*unverified*). | mV → V ÷ 1000 |
| 48–51 | **int32 LE** | `current` | Pack current. Community: **negative = discharging**, positive = charging. | mA → A ÷ 1000 |
| 52–53 | int16 LE | `temperature1` | Temperature 1 (community: cell temperature) | °C |
| 54–55 | int16 LE | `temperature2` | Temperature 2 (community: MOSFET temperature) | °C |
| 56–61 | 3 × int16 LE | `temperature3`…`temperature5` | More temperature slots | °C |
| 62–63 | uint16 LE | `remainingCapacity` | Remaining capacity | 0.01 Ah → ÷ 100 |
| 64–65 | uint16 LE | `fullChargeCapacity` | Full-charge capacity | 0.01 Ah → ÷ 100 |
| 66–67 | uint16 LE | `biaCapacity` | Nominal/standard capacity (name as in app) | likely 0.01 Ah, *unverified* |
| 68–71 | uint32 LE | `otherInfo` | MOSFET / heating state. Community: bit `0x80` set = discharge disabled by the app switch; `0x02` = heater error; heating status nibble. | bitmask |
| 72–75 | uint32 LE | `alarmStatus` | Alarm bits | bitmask, bit meanings *unverified* |
| 76–79 | uint32 LE | `protectStatus` | Protection bits (table below) | bitmask |
| 80–83 | uint32 LE | `faultStatus` | Fault bits (cell fault, BMS fault) | bitmask, details *unverified* |
| 84–87 | uint32 LE | `balanceStatus` | Cell balancing, one bit per cell | bitmask |
| 88–89 | uint16 LE | `batteryStatus` | `0x0000` idle/discharging, `0x0001` charging, `0x0004` charge disabled / full (community differs on 0 vs 2) | enum |
| 90–91 | uint16 LE | `SOCPercent` | State of charge | % |
| 92–95 | uint32 LE | `SOHPercent` | State of health (community reads 4 bytes; HACS reads 2) | % |
| 96–99 | uint32 LE | `dischargeFrequency` | Discharge cycle count | count |
| 100–103 | uint32 LE | `totalDischargeCapacity` | Lifetime discharged | community says mAh → Ah ÷ 1000, *unverified* |
| 104 | uint8 | — | Checksum | |

Scaling confirmed in the app: voltage (`batteryVoltage`) and current are divided by 1000 for display, and temperatures are shown as °C directly. Capacity ÷ 100 and the current sign come from the community projects and match each other.

### V2 layout (153-byte frame, 32 cell slots, 13 temperature slots)

| Field | V2 offset |
|---|---|
| outputVoltage / batteryVoltage | 8 / 12 |
| cells 1–32 | 16 … 78 |
| current | 80 |
| temperatures 1–13 | 84 … 108 |
| remaining / full / bia capacity | 110 / 112 / 114 |
| otherInfo, alarm, protect, fault, balance | 116, 120, 124, 128, 132 |
| batteryStatus / SOC | 136 / 138 |
| SOH / cycles / total discharge | 140 / 144 / 148 |
| checksum | 152 |

### Protection bits (`protectStatus`, from the app's BMS popup)

| Bit | Mask | App label |
|---|---|---|
| 2 | `0x00000004` | Over Charge Protection |
| 5 | `0x00000020` | Over-discharge Protection |
| 6 | `0x00000040` | Charging Over Current Protection |
| 7 | `0x00000080` | Discharging Over Current Protection |
| 8 or 9 | `0x00000100` / `0x00000200` | High-temp Protection |
| 10 or 11 | `0x00000400` / `0x00000800` | Low-temp Protection |
| 14 | `0x00004000` | Short Circuit Protection |

These match the community tables.

## 6. Cloud

Live battery data comes **straight from the battery over BLE**. The cloud (`api.askstarry.com/lt-app`) is used for accounts, the community feed, product info, OTA files, and **Wi-Fi** models. For Wi-Fi models the app can send commands and read status through `POST /device/control`. A plain Bluetooth bow battery does not need the cloud, and the Jetson reader should not use it.

## 7. Integration (Jetson, read-only)

Implemented as a separate read-only service in `src/fishing_mate/litime/`. It is **not** part of the FastAPI i-Pilot daemon, so a BLE timeout cannot stall steer, the watchdog, or reconnect.

1. **Discover (zero-touch).** On the Jetson the systemd unit runs live and auto-discovers. It scans for names matching `litime.name_pattern` (default names starting with `L-` or `LT-`). One match is used. Several matches prefer `litime.preferred_prefix` (`L-36050BNN100-` for Charles's pack) or else the strongest RSSI. The chosen name and address cache in gitignored `local-config/litime-device.json` and are reused until the device stays unreachable for about 10 minutes. Scans defer while i-Pilot is busy. Docs and logs use `AA:BB:CC:DD:EE:FF`. The CLI scan is optional diagnostics only.
2. **Connect** without pairing. Subscribe to FFE1 notifications. Write to FFE2 (fall back to FFE1).
3. **Read occasionally, then disconnect** (Charles's decision, 2026-12-27). The battery does not need constant monitoring like the trolling motor. Each cycle: **connect, read once** (one `0x13` status query), **disconnect**. Repeat about every **60–120 s** (default **90 s**, configurable, clamped to that range). Do **not** hold a persistent connection, and do not poll every 5 s like the app does. Send one request at a time and wait for the full response. No pipelining. Disconnecting after each read also frees the BMS for the phone app, since only one BLE central can connect at a time.
   - **Yield to the trolling motor.** The poller GETs `http://127.0.0.1:8000/api/ipilot/activity` with a short timeout. It skips or defers a battery read while steer is held, the motor reports steering, a control command is queued or in flight, or the i-Pilot is reconnecting. Regular 0.5 s status polls are **not** treated as busy. The battery reader never takes an i-Pilot lock and **never delays or blocks i-Pilot commands**.
   - **Read-only allowlist.** The public API can build only `0x13`, `0x16`, `0x43`, `0x10`, and `0x41`. MOSFET, shutdown, heating, OTA, and password writes raise `ReadOnlyError` and cannot be sent. The optional connection password is detected from the advertisement (`0xB0B4`, byte 6 == `0x50`) or a `0xFB` reply and reported; it is never written.
4. **Reassemble** notifications into a buffer. A frame is complete when `len == length_field + 4`. Drop frames whose status byte != 0 or whose checksum fails. Pick V1/V2 by length.
5. **Publish** Signal K deltas (reuse `daemon/signalk.py` `format_delta`) under `electrical.batteries.bow`:

| Signal K path | From | Conversion |
|---|---|---|
| `electrical.batteries.bow.voltage` | batteryVoltage (12) | mV → V |
| `electrical.batteries.bow.current` | current (48) | mA → A. Signal K battery current is **+ve = charging**, same sign as the BMS if the community sign is right. Verify. |
| `electrical.batteries.bow.capacity.stateOfCharge` | SOC (90) | % → ratio ÷ 100 |
| `electrical.batteries.bow.capacity.stateOfHealth` | SOH (92) | % → ratio ÷ 100 |
| `electrical.batteries.bow.capacity.remaining` | remaining (62) | Signal K unit is **J**: Ah × 3600 × nominal V (38.4 V for the 36V / 12S pack, not 12.8 V) |
| `electrical.batteries.bow.capacity.actual` | full capacity (64) | Ah → J as above |
| `electrical.batteries.bow.temperature` | temperature1 (52) | °C → K (+273.15) |
| `electrical.batteries.bow.temperature.mosfet` *(custom sub-path)* | temperature2 (54) | °C → K |
| `electrical.batteries.bow.capacity.dischargeCycles` *(custom)* | cycles (96) | count |
| `electrical.batteries.bow.cells.<n>.voltage` *(custom)* | cells (16+) | mV → V |
| `electrical.batteries.bow.bms.protection`, `.fault`, `.dischargeEnabled` *(custom)* | 76, 80, 68 | decoded text / bool |

   Signal K capacity is in joules and temperature in kelvin. Remaining/nominal Ah also go on `fishingMate.batteries.bow.capacity.*Ah`. Alarm and protection flags publish as `notifications.electrical.batteries.bow.*`.
6. **Link loss.** If a connect, read, or disconnect fails or times out, mark the battery data stale (`fishingMate.batteries.bow.stale` plus a Signal K notification), disconnect cleanly, and try again on a later cycle with backoff (still only when i-Pilot traffic allows). After further misses the data is marked unavailable. Never send a write command while recovering.
7. **Bluetooth coexistence with the i-Pilot.** The i-Pilot link is Bluetooth Classic SPP and carries safety-critical motor control (steer hold/release watchdog, link-loss reconnect, no pipelining). BLE scanning and connections on the same radio share airtime and the controller. The occasional connect/read/disconnect cycle above keeps battery radio use small. **Separate USB Bluetooth dongle: optional** (Charles's decision, 2026-12-27). **Start on the onboard radio** (`hci0`, shared with the i-Pilot). Config key `litime.adapter` defaults to `hci0`. Add a dongle (for example an **RTL8761B**, Bluetooth 5, with an external antenna, on a short USB extension outside the dry box) **only if testing shows i-Pilot dropouts or weak range to the bow**. If a dongle is added, set `adapter: hci1` and keep `hci0` for the i-Pilot. Either way, avoid continuous scanning and confirm that i-Pilot latency and the watchdog are unaffected before using the reader on the water.
8. **Service and CLI.** systemd unit `fishing-mate-litime.service` is installed and enabled by `scripts/deploy-jetson.sh` / refreshed by update and rollback, and runs live with auto-discovery. After deploy, look at Helm / Signal K / daemon `/api/state` `battery` and `litime` fields. Mock mode needs no radio: `python3 -m fishing_mate.litime read --mock`. The CLI is optional diagnostics and prints decoded fields and frame length, not a raw capture.
9. **Debug.** VS Code configs cover mock scan/read/serve and the LiTime pytest files (`.vscode/launch.json`, `.vscode/tasks.json`).
10. **Tests.** Unit-test the frame builder checksum, reassembly, checksum rejection, V1/V2 parsing, and the write-command allowlist with synthetic frames built in the test. Do not commit captured frames from the real battery.
11. **Config.** `local-config/config.yaml` `litime:` block: `mode` (`mock`|`live`), optional `name`/`address`, `name_pattern`, `preferred_prefix`, `adapter`, `poll_interval_s`. Dev/sim/CI default mock. The Jetson unit sets live mode. Leave name/address empty for auto-discovery.
12. **Helm.** The status strip shows `BATT <SOC>% <voltage>`. Tap the chip for current, power, Ah, cell min/max, temperature, cycles, protection flags, discovery state (`searching` / `found` / `connected` / `stale` / `password-protected`), and data age.

## 8. Live test checklist (Charles's battery)

- [ ] Scan: confirm the advertised name (expected `L-36050BNN100-B02817`, from the app name `36050BNN100-B02817`) and whether `0xFFE0` is advertised (keep the address out of the repo).
- [ ] Check manufacturer data company `0xB0B4`, byte 6: is the password feature on?
- [ ] Connect without pairing; list services; confirm FFE0 / FFE1 / FFE2.
- [ ] Send `0x13`; confirm response length (105 = V1, 153 = V2; expected 105), status byte 0, checksum, and that 12 cell slots are non-zero.
- [ ] Compare voltage, current, SOC, temperatures, and cell voltages with the LiTime app screen.
- [ ] Confirm current sign while charging and while running the trolling motor.
- [ ] Confirm which temperature slot is the cell and which is the MOSFET.
- [ ] Check range from the stern dry box to the bow battery on the onboard radio; add the optional USB dongle only if range is weak or the i-Pilot drops out.
- [ ] With the battery reader running its occasional connect/read/disconnect cycle, check i-Pilot link latency and watchdog behavior, including while steering is held.
