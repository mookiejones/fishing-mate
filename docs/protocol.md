# Minn Kota i-Pilot (legacy Bluetooth) protocol

Protocol reference for the legacy Bluetooth Minn Kota i-Pilot used by Fishing Mate (iPilot16, firmware 1.35).

Reverse-engineered from the Android app **Minn Kota i-Pilot**, package `com.joi.iPilot` v2.83 (versionCode 20803). Handshake logic lives in class `j/m.java`, method `e()`. Status decoding lives in `j/a.java`, method `b()`. No public protocol documentation was used.

This document is the source of truth for SPP UUID, framing, handshake, commands, and status bits.

## Transport

- Android opens **Bluetooth Classic RFCOMM** to the standard Serial Port Profile UUID  
  `00001101-0000-1000-8000-00805F9B34FB`  
  via `createInsecureRfcommSocketToServiceRecord`.
- It selects an already-bonded device whose name starts with `iPilot` or `i-Pilot`, and skips `iPilotLink` / `i-Pilot Link`.
- Android does not use an Apple iAP2/MFi layer.
- **Framing on SPP is the bare Minn Kota frame:**  
  `50 <type> <len_lo> <len_hi> <payload>`  
  Length is little-endian and is always less than 256 in practice.
- The Android reader (`l()`) reads 4-byte headers, requires the first byte to be `0x50`, and concatenates payloads of successive frames until it sees a frame of type `50 02`.
- In an iPhone capture the same frames appear inside iAP2 External Accessory packets, prefixed by a 2-byte EA session id (`00 12` .. `00 1d`). Strip those 2 bytes to recover the SPP byte stream.
- macOS and Linux/Jetson can talk to the motor with a plain RFCOMM/SPP socket (Linux `AF_BLUETOOTH` with SDP channel lookup, or a paired serial device on macOS). Pair the motor first.

## Session handshake

Verified 9/9 against a packet capture of iPilot16 FW 1.35.

1. App → motor: `50 04 00 00`
2. Motor → app: `50 04 80 00 <128-byte challenge>` followed by `50 02 01 00 <xx>`
3. App → motor: `50 04 14 00 <20-byte response>`
4. App → motor: `50 01 08 00 <seq> f3 00 00 00 00 00` (session start; Android `h()`)
5. Motor → app: `50 05 10 00 <16 bytes>` then `50 02 ...`  
   The app reads two little-endian 32-bit ints from that payload, at offsets 4 and 12.

Response (`chal` = the 128 challenge bytes):

```
off  = (chal[0] >> 1) & 0x0f
resp = SHA1( chal[79:120] + T[off:off+32] + chal[3:49] ) XOR chal[57:77]
```

`T` is a 48-byte table embedded in the app (`j/m.java` static `t0`):

```
2f d3 bb 8f 8f 83 eb 41 3c ca 5a 55 ae d4 e4 4b
d1 75 76 0f 69 90 42 7a b3 8f 39 04 b4 1d d7 90
f1 0e a6 aa d4 02 43 89 7e d9 7c 20 8b b1 7c 37
```

## Commands

App → motor:

```
50 01 08 00 <seq> <op> <cmd> 00 00 00 00 00
```

`seq` cycles `0..3`.

| cmd | meaning (from app button → command mapping) |
|-----|-----------------------------------------------|
| `f1` | idle / keepalive + status poll, every ~500 ms |
| `11` | **Steer LEFT** press (SteerLeft button, widget 21) |
| `22` | **Steer RIGHT** press (SteerRight button, widget 19) |
| `fe` | steer hold; Android resends every 500 ms while a steer button is held |
| `ff` | steer release |
| `33` | speed up |
| `44` | speed down |
| `55` | prop on/off toggle |
| `bb` | **AutoPilot toggle** (not Spot-Lock) |
| `99` | **Spot-Lock toggle** |
| `69` | **High Speed Bypass (HSB) toggle** |
| `f3` | op byte (not cmd) for session start, sent as `.. f3 00 ..` |

The motor acks commands with `50 02 01 00 <seq>`.

`bb` is AutoPilot. In the capture, each `bb` flips status byte 5 bit 2 (`0x40` ↔ `0x44`), which the app uses to light the AutoPilot button. Spot-Lock (`99`) was never pressed in that capture.

## Status

Motor → app:

```
50 03 14 00 <20 bytes>     first record
50 03 14 00 <20 bytes>     second record
50 02 ...
```

First record, from the app status decoder (`j/a.java` `b()`):

| Field | Location | Notes |
|-------|----------|--------|
| Steering | byte 1 bits 0–1 | `0` none, `1` left / steer A, `2` right / steer B. In the capture, `0x11` always decoded as `1` (26×) and `0x22` always as `2` (27×). |
| Mode nibble | byte 1 bits 4–7 | Value `3` = Spot-Lock active (app lights the Spot-Lock button when mode == 3). |
| Speed setting | byte 2 bits 0–5 | Observed `0..10` in the capture. |
| Prop on | byte 2 bit 6 | |
| AutoPilot on | byte 5 bit 2 | Flipped by `bb` in the capture. |
| HSB on | byte 7 bit 4 | |

Other bits exist in the decoder and are unused for basic control.
