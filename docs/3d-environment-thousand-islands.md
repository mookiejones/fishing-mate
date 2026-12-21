# Future roadmap: Thousand Islands 3D environment (Banana River)

**Status: optional / future exploration.** Revisit later. This is not required for the current Mac `sim` stack or the boat Helm.

Charles’s idea is a real-world 3D simulator of the **Thousand Islands mangrove area off Ramp Road in Cocoa Beach, FL**, on the **Banana River**. The boat is the **1994 ActionCraft 1890 Flatsmaster**. The live inspector scene in `web/src/scene/` stays the current working stage; this document captures the later environment pipeline.

When developing or refining the 3D environment and 3D scene inside Cursor, prefer **Claude Sonnet** and **Claude Opus** ([`AGENTS.md`](../AGENTS.md)).

## Why boat video alone is not enough

Miles of open Banana River water defeat a “just replay the camera” simulator:

- **Moving water and ripples** change every frame, so a video plate does not stay registered to the hull.
- **Sun glare** washes out mangrove edges, markers, and the far shoreline.
- **Swaying mangroves** make photogrammetry and simple mosaics unstable.
- **Boat pitch and roll** tilt the horizon and break a fixed camera-to-world assumption.
- **Low water-level camera angles** see trunks, cuts, and docks, and miss island tops, canopy, and the charted shoreline the Simrad uses.

A useful sim needs a GPS-accurate base world, then high-detail local reconstructions on top of it.

## Recommended hybrid 3D pipeline

### 1. GPS-accurate base world

Build the wide-area stage from public geospatial sources so islands, cuts, channels, and depths match the **Simrad GO X SE 9**:

- **NOAA ENC / bathymetry** for channels, spoil areas, and charted depths
- **USGS LiDAR elevation** for mangrove island height and shoreline
- **Aerial / satellite imagery** for land cover and large landmarks

This base world is the navigation skeleton. It does not need photoreal leaves; it needs the same geography the chartplotter shows.

### 2. Photorealistic local spots (3D Gaussian splatting / photogrammetry)

On the water, capture **synchronized camera frames + Signal K GPS / heading / IMU telemetry**. Reconstruct high-detail landmarks and align them onto the base world:

- Ramp Road launch
- Mangrove tunnels and cuts
- Docks
- Channel markers
- Oyster bars

Gaussian splatting or photogrammetry supplies the close-range look that charts and aerials cannot: glare, roots, pilings, and the view from a poling-platform camera.

### 3. Dual-use vision dataset

Reuse those same recorded frames to train or fine-tune the Jetson **YOLO / TensorRT** marine vision model on real local conditions:

- Water glare
- Mangroves
- Crab-trap floats
- Signs
- Fish / surface activity
- Dolphins
- Alligators
- Manatees

One capture pass feeds both the 3D local spots and the vision dataset. Keep the training set aligned with the architecture Stage 2 Florida inshore classes.

## Capture and privacy notes

- Keep **raw personal captures**, camera credentials, and **Bluetooth MAC addresses** out of this public repo.
- Store boat-specific settings only in gitignored `local-config/`.
- Flight logs and training exports that leave the boat must be MAC-scrubbed.
- Do not commit raw Bluetooth captures, personal GPS tracks, or unredacted dock/launch imagery.
- Docs and examples use placeholders such as `AA:BB:CC:DD:EE:FF`.

## Relationship to the current sim

The shipping `sim` profile already provides a stylized Thousand Islands stage in `web/src/scene/`:

- A custom water shader (turquoise-to-emerald shallows, ripples, sun glitter, speed-driven wake).
- Low-poly mangrove islands, USCG dayboards, and crab-trap buoys.
- A detailed 18'11" × 8'0" ActionCraft 1890 Flatsmaster model.
- Heading/COG vectors, Spot-Lock, and the port-stern Power-Pole.

The island and marker layout (`web/src/scene/world/layout.ts`) is dressing, not charted geography. The GPS-accurate Banana River world above is a later data project on top of that scene, not a blocker for Helm, Signal K, or passive-boot safety.

### Power-Pole three-state model

The port-stern PRO-4120-1 is modeled in three states, driven by live Power-Pole angle and state telemetry:

- **Stowed**: fully up, spike standing above the transom.
- **Transitioning**: mid-travel, with smooth interpolation of the dual-arm linkage and spike.
- **Deployed**: fully down, spike in the bottom.

This sits alongside the poling-platform camera angle detection and anytime recalibration described in [`architecture.md`](architecture.md#cameras-and-vision-roadmap). Charles plans to **capture real reference photos of his boat's Power-Pole in each of the three positions on the water**, so the 3D linkage can be refined to match reality. Record that refinement in [`DECISIONS.md`](DECISIONS.md).
