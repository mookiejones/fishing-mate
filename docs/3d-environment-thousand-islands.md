# 3D environment: Thousand Islands

This note describes the Fishing Mate 3D simulator environment for Charles’s **1994 ActionCraft 1890 Flatsmaster**, staged on the **Thousand Islands** reach of the Saint Lawrence River. The live scene lives in `web/src/scene/` and is driven by the daemon physics snapshot. When refining this environment inside Cursor, prefer **Claude Sonnet** and **Claude Opus** (see [`AGENTS.md`](../AGENTS.md)).

The current Mac `sim` scene is a working boat-and-water stage: animated water, sky, the flats boat, heading/COG vectors, Spot-Lock ring, bow motor, and port-stern Power-Pole. The Thousand Islands dressing below is the agreed environment target for that same scene.

## Why Thousand Islands

The boat is a shallow-draft flats hull (~18'9" LOA, ~7' beam) with a bow i-Pilot, a poling platform, and a port-stern Power-Pole. Thousand Islands water matches that use:

- Narrow rock channels and shoals instead of open Gulf water
- Granite islands, pine, and mixed hardwood shoreline
- Docks, crib piers, and channel markers
- Current in the river and wind across open pools
- Short sight lines where a poling-platform camera and a long-range bow camera both matter

The simulator origin stays a generic local tangent plane. Do not bake personal GPS tracks, dock coordinates, or Bluetooth addresses into the scene or the repo.

## Coordinate frame

The physics engine uses a 2D-on-water frame that the Three.js scene maps as:

| Physics | Scene |
|---------|--------|
| `x_m` east | `+X` |
| `y_m` north | `-Z` |
| heading `0°` north, clockwise | yaw `-heading` |
| water plane | `Y = 0` |

Boat pose, heading, COG, SOG, Spot-Lock target, motor steer/prop, and Power-Pole angle all come from `/api/state` and the Helm WebSocket. The 3D view is a visualization of that state.

## Current scene (`sim`)

Implemented now:

- `@react-three/fiber` canvas with drei `Sky` and `OrbitControls`
- Animated water plane (vertex waves)
- Stylized ActionCraft hull, console, poling platform, outboard
- Bow trolling motor: rotating head, stowed/deployed shaft, prop spin
- Port-stern Power-Pole off the engine bracket, `0°–90°`
- Heading vector (gold) and COG vector (cyan)
- Spot-Lock target ring when Spot-Lock is active
- Environment sliders for wind, current, and Power-Pole angle

Not yet dressed: islands, shoreline, markers, docks, or river current visualization beyond the boat’s drift.

## Target Thousand Islands dressing

Add these layers without changing the physics contract:

1. **Water** — keep the animated plane; tint toward Saint Lawrence green-blue. Optional flow streaks aligned with `environment.current_to_deg`.
2. **Shoals** — pale shallows near island edges so the flats hull’s draft reads clearly.
3. **Islands** — low granite domes with a few pine silhouettes. Keep collision out of the 2D physics unless a later change adds shoreline constraints.
4. **Channel furniture** — red/green markers, a crib dock, and a couple of mooring balls. These are Stage 1 vision classes (markers, docks/pilings) and should be recognizable from the poling-platform cameras.
5. **Light** — late-morning sun, light haze. Night mode, if added, uses dim ambient plus 850 nm-style IR camera previews; no white spotlight wash.
6. **Scale** — 1 scene unit = 1 meter. A 50–80 m water tile is enough for Helm practice; island meshes can sit outside the physics origin.

## Boat model requirements

The mesh must stay recognizable as this boat:

- Flats hull, casting deck forward, center console
- Poling platform aft
- Minn Kota on the bow (wireless; no cable run to the console)
- Power-Pole PRO-4120-1 on the **port** stern, off the engine bracket
- Outboard on the centerline stern

Articulation already required by the Helm/sim UI:

- Motor head yaw with steer left/right
- Shaft stow/deploy from i-Pilot stow state
- Prop spin while `prop_on`
- Power-Pole angle from the daemon

## Cameras in the 3D world

The Config roles map onto the real boat and should stay consistent in the sim:

| Role | Mount | Purpose |
|------|--------|---------|
| `port-environment` | Poling platform, port | Power-Pole ROI / angle calibration |
| `bow` | Forward | Long-range / RLC-820A class view |
| `stern` | Aft | Engine and Power-Pole context |
| `poling-platform` | Platform underside / Duo pair | 360° near-field |

Synthetic previews are enough for Mac calibration. Live RTSP stays on the boat profile.

## Performance

- Mac `sim`: prioritize a readable boat and water at 60 fps in the browser.
- Jetson boat profile: the 3D inspector is optional; Helm gauges and cameras matter more.
- Avoid heavy glTF island scans in the first dressing pass. Low-poly meshes and instanced pines are enough.

## Replay

MAC-scrubbed JSONL flight logs should be replayable in this scene: pose, heading, COG, Power-Pole angle, and motor state. Do not write raw Bluetooth captures or personal MACs into replay fixtures.

## Out of scope for the first dressing pass

- Photogrammetry of a specific private dock
- Live NMEA 2000 island charts inside Three.js
- Motor or Power-Pole actuation from the 3D view (Helm and the daemon safety gate remain the control path)
