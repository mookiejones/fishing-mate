# Minn Kota i-Pilot (legacy Bluetooth) — Full Protocol Specification

Source: legacy Android app **Minn Kota i-Pilot** `com.joi.iPilot` v2.83 (2017–2023 Bluetooth-Classic i-Pilot motors), cross-checked against a real capture from a Riptide / iPilot16 controller, firmware 1.35.

Confidence labels: `[app]` (stated directly by app code), `[capture]` (confirmed against motor data), `[inferred]` (deduced from capture behavior), `[unknown]` (decoded/transmitted, meaning not established).

This document is the protocol source of truth for Fishing Mate. Firmware-update frames are documented here for completeness and **must never be emitted by the controller**.

## 1. Transport

- Radio: Bluetooth **Classic** (not BLE)
- Profile: Serial Port Profile, UUID `00001101-0000-1000-8000-00805F9B34FB` [app]
- Socket: unencrypted RFCOMM (`createInsecureRfcommSocketToServiceRecord`) [app]
- Device selection: already-bonded device whose name starts with `iPilot` or `i-Pilot`; `iPilotLink` / `i-Pilot Link` skipped [app]
- Byte order: all multi-byte integers little-endian; no frame checksums.

macOS talks to a paired serial device (`/dev/cu.*iPilot*` or `/dev/cu.*i-Pilot*`). Linux/Jetson opens an `AF_BLUETOOTH` RFCOMM socket. Pair the motor before any live session. Use a placeholder such as `AA:BB:CC:DD:EE:FF` in docs and examples; pass a real address only on the command line.

## 2. Frame format

`0x50 | type (1B) | len_lo (1B) | len_hi (1B) | payload[len]`

The reader reads 4-byte headers, verifies byte 0 == `0x50`, and concatenates payloads of consecutive frames until frame type `0x02` (end-of-message).

Frame types:

- `0x01` (app → motor, len 8): Command / request frame
- `0x02` (motor → app, len 1): End-of-message / ack; payload = echoed seq `00`–`03`, or `04` after handshake challenge [capture]
- `0x03` (motor → app, len 20): Status record; a status reply is two `0x03` records (record 1 then record 2) followed by `0x02` [capture]
- `0x04` (both, len 0 / 128 / 20): Session handshake
- `0x05` (motor → app, len 16): Version/info record, reply to `F3 00`
- `0x06` (app → motor, len 516): Firmware-update data block (**document only; do not emit**)

## 3. Command frames (`50 01 08 00 <seq> <op> <cmd> 00 00 00 00 00`)

- `seq`: rolling 0..3 incremented mod 4 before every `0x01` frame; echoed in `0x02` ack.
- Bytes 7..11 (`p0..p4`): always `00`. No command takes parameters.
- `op = 0x15` control commands:
  - `0x11`: Steer LEFT press (status steer = 1)
  - `0x22`: Steer RIGHT press (status steer = 2)
  - `0xFE`: Steer HOLD repeat (every ~500 ms on poll tick while steer held)
  - `0xFF`: Steer RELEASE (on release or cancel)
  - `0x33`: Speed UP one step (half-step); in Spot-Lock app swaps icons to arrows (possible jog fwd [inferred, untested])
  - `0x44`: Speed DOWN one step (half-step); see `0x33` note
  - `0x55`: Prop ON/OFF toggle
  - `0x99`: Spot-Lock toggle [app]
  - `0xBB`: AutoPilot toggle (flips status byte 5 bit 2) [capture]
  - `0x69`: High Speed Bypass (HSB) toggle [app]
  - `0xF1`: Idle / status poll (ONLY command that returns two `0x03` status records + `0x02`)
- `op = 0xF3` session/firmware requests:
  - `F3 00`: Session start right after handshake → returns `50 05 10 00 <16B>` + `50 02 01 00 <seq>`
  - `F3 11` / `F3 44`: Firmware transfer start/end (**document only; do not emit**)

The controller never pipelines `0x01` frames: it sends one frame and waits for that frame's `0x02` end-of-message ack (2000 ms header timeout, 500 ms payload timeout).

## 4. Timing & button behavior

- Drain queued commands in order, waiting for `50 02` after each, 5 ms between queued commands.
- After any command except `0x69`, poll immediately; after `0x69` (HSB), delay next poll ≈1 s.
- Poll cadence: every 500 ms (median 503 ms observed); if steering held, send `0xFE` before `0xF1`.
- Timeouts: header 2000 ms, payload 500 ms. Watchdog: >1250 ms without successful poll → link lost. Reconnect wait: ~1.7 s, then reopen SPP + handshake + `F3 00`.
- Speed button hold repeat (if not in Spot-Lock and HSB off): after 1200 ms, resend every 200 ms.

Steering safety: track steer-hold state, send `0xFE` on each ~500 ms poll tick while held, always send `0xFF` on release/cancel/stop/disconnect, and enforce a configurable max steer-hold watchdog timeout.

## 5. Handshake

1. app → motor: `50 04 00 00`
2. motor → app: `50 04 80 00 <128-byte chal>` + `50 02 01 00 04`
3. app → motor: `50 04 14 00 <20-byte resp>`
4. app → motor: `50 01 08 00 <seq> F3 00 00 00 00 00 00`
5. motor → app: `50 05 10 00 <16B>` + `50 02 01 00 <seq>`

Formula (verified 9/9):

```
off  = (chal[0] >> 1) & 0x0F
resp = SHA1(chal[79:120] + T[off:off+32] + chal[3:49]) XOR chal[57:77]
```

48-byte table `T` (hex):

```
2fd3bb8f8f83eb413cca5a55aed4e44bd175760f6990427ab38f3904b41dd790f10ea6aad40243897ed97c208bb17c37
```

## 6. Info record `50 05` (16 bytes, four uint32 LE)

- Offset 0: unknown uint32 (543 observed) [unknown]
- Offset 4: controller firmware × 1000 (1350 → 1.350) [app]
- Offset 8: unknown uint32 (454 observed) [unknown]
- Offset 12: remote firmware × 1000 (2040 → 2.040) [app]

## 7. Status Record 1 (`50 03 14 00`, 20 bytes)

Example: `09 00 00 02 00 40 00 20 00 10 0b 50 00 03 f6 0e 00 00 00 00`

- Byte 0 bits 0–1: record index (`01`), bit 4: alt Spot-Lock flag [app]
- Byte 1 bits 0–1: steering (0=none, 1=left, 2=right) [capture]; bits 4–7: mode nibble (`3` = Spot-Lock active, `0` = normal) [app]
- Byte 2 bits 0–4: speed setting 0..20 in half-steps (displayed = value / 2.0) [app][capture]; bit 6 (`0x40`): prop on [app][capture]
- Byte 3: speed over ground in tenths of mph (`value / 10.0`) [app]
- Byte 5 bit 2 (`0x04`): AutoPilot on [capture]; bit 3 (`0x08`): AutoPilot alt flag [app]
- Byte 7 bit 4 (`0x10`): High Speed Bypass on [app]; bit 5 (`0x20`): Spot-Lock-related flag [inferred]; bit 7 (`0x80`): AutoPilot active while prop off (blink prop) [app][capture]
- Bytes 9–10: 9-bit heading in degrees 0..359: `((b[9] >> 4) & 0x0F) | ((b[10] & 0x1F) << 4)` [inferred, strong]
- Byte 13 bits 0–2: stow state (`1` = stowed, `3` = deployed) [app]
- Bytes 14–15: uint16 LE course over ground (`value / 16.0` degrees) [inferred, strong]
- Bytes 16–17: uint16 LE AutoPilot locked heading in degrees (0 when AP off) [inferred]

Decoded values from the example record:

| Field | Value |
|-------|-------|
| Record index | 1 |
| Steering | none |
| Mode | normal |
| Speed | 0.0 (half-steps 0) |
| Prop | off |
| SOG | 0.2 mph |
| AutoPilot | off |
| High Speed Bypass | off |
| Spot-Lock-related flag | set (`0x20`) |
| Heading | 177° |
| Stow state | 3 (deployed) |
| COG | 239.375° |
| AP locked heading | 0° |

## 8. Status Record 2 (`50 03 14 00`, 20 bytes)

Example: `02 00 00 00 e7 dc 23 6b 00 00 00 00 00 00 09 09 00 00 00 00`

- Byte 0 bits 0–1: record index (`02`) [capture]
- Bytes 4–7: uint32 LE GPS time in Unix epoch seconds (`1797512423` = 2026-12-17 13:00:23 UTC) [capture]
- Bytes 14–15: `09`, `09` (possibly satellites used/in view [guess])
- No lat/lon in either record.

## 9. Controller constraints

These rules apply to any Fishing Mate controller that speaks this protocol:

1. Never leave steering stuck on. Track steer-hold state, send `0xFE` on each ~500 ms poll tick while held, always send `0xFF` on release/cancel/stop/disconnect, and enforce a configurable max steer-hold watchdog timeout.
2. Never pipeline `0x01` frames. Send one frame and wait for its `0x02` end-of-message ack (2000 ms header timeout, 500 ms payload timeout).
3. Watchdog: treat >1250 ms without a successful poll as link lost, clear held steering state, close the socket, wait ~1.7 s, and reconnect (redoing handshake + `F3 00`).
4. Never send firmware update commands (`F3 11`, `0x06`, `F3 44`) from the controller. Those frames are documented above only.
