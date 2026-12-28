/**
 * In-browser simulator runtime.
 *
 * Ports the FastAPI daemon safety gate, mock i-Pilot, physics loop, Signal K
 * deltas, and inspector bus so GitHub Pages can run Helm / 3D Sim / Config
 * with no backend. Safety semantics match `src/fishing_mate/daemon/runtime.py`.
 */

import type { DaemonState, InspectorEvent, LocalConfig } from "../types.ts";
import {
  loadBrowserConfig,
  mergeConfig,
  saveBrowserConfig,
  validateMac,
} from "./config.ts";
import { Cmd, SimulatedMotor, cmdHex, cmdLabel } from "./motor.ts";
import { IDLE_FORCES, PhysicsEngine, type MotorForces } from "./physics.ts";
import { cameraPreviewDataUrl, cameraPreviewSvg } from "./preview.ts";
import { boatTelemetryDelta } from "./signalk.ts";

export class SafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SafetyError";
  }
}

export interface BrowserSimOptions {
  now?: () => number;
  autoStart?: boolean;
  persistConfig?: boolean;
  config?: LocalConfig;
}

type StateListener = (state: DaemonState) => void;
type InspectorListener = (event: InspectorEvent) => void;

const PHYSICS_HZ = 20;
const PUBLISH_S = 0.2;

function simFreshness(): NonNullable<DaemonState["freshness"]> {
  const live = {
    available: true,
    stale: false,
    live: true,
    source: "sim",
    updated_at: Date.now() / 1000,
    age_s: 0,
  };
  return {
    heading: { ...live },
    sog: { ...live },
    cog: { ...live },
    depth: { ...live },
    position: { ...live },
    power_pole: { ...live },
    wind: { ...live },
    current: { ...live },
  };
}

export class BrowserSim {
  readonly physics = new PhysicsEngine();
  readonly motor = new SimulatedMotor();
  config: LocalConfig;
  armed = false;
  estopLatched = false;
  remoteOverride = false;
  lastReason = "boot-passive";
  softLockOverride = false;
  recorderEnabled = false;
  private steerDir: "left" | "right" | null = null;
  private lastHeartbeat = 0;
  private ownSteerUntil = 0;
  private steerHoldStarted = 0;
  private lastPublish = 0;
  private lastPoll = 0;
  private reconnectAt = 0;
  private started = false;
  private physicsTimer: ReturnType<typeof setInterval> | null = null;
  private safetyTimer: ReturnType<typeof setInterval> | null = null;
  private events: InspectorEvent[] = [];
  private stateListeners: StateListener[] = [];
  private inspectorListeners: InspectorListener[] = [];
  private readonly now: () => number;
  private readonly persistConfig: boolean;
  // Browser-sim BATT models the bow LiTime 36V 50Ah LiFePO4 (12S) that feeds the trolling motor.
  private batteryAh = 49.5;
  private batteryV = 36.0 + (49.5 / 50) * (40.8 - 36.0);
  private batteryCurrentA = 0;
  private batteryCycles = 12;
  private batteryTempC = 24;

  constructor(options: BrowserSimOptions = {}) {
    this.now = options.now ?? (() => (typeof performance !== "undefined" ? performance.now() / 1000 : Date.now() / 1000));
    this.persistConfig = options.persistConfig ?? typeof localStorage !== "undefined";
    this.config = options.config ?? (this.persistConfig ? loadBrowserConfig() : loadBrowserConfig());
    this.applyPoleConfig();
    this.motor.connected = true;
    this.motor.stow_state = 3;
    if (options.autoStart) this.start();
  }

  start(): void {
    if (this.started) return;
    this.armed = false;
    this.estopLatched = false;
    this.remoteOverride = false;
    this.lastReason = "boot-passive";
    this.started = true;
    this.emit("event", { name: "boot", detail: "passive/read-only telemetry" });
    if (typeof window !== "undefined") {
      const dtMs = 1000 / PHYSICS_HZ;
      this.physicsTimer = setInterval(() => this.tick(1 / PHYSICS_HZ), dtMs);
      this.safetyTimer = setInterval(() => this.checkSafety(), 50);
    }
    this.publish();
  }

  stop(): void {
    this.started = false;
    if (this.physicsTimer) clearInterval(this.physicsTimer);
    if (this.safetyTimer) clearInterval(this.safetyTimer);
    this.physicsTimer = null;
    this.safetyTimer = null;
    this.disarm("shutdown");
  }

  subscribeState(listener: StateListener): () => void {
    this.stateListeners.push(listener);
    listener(this.snapshot());
    return () => {
      this.stateListeners = this.stateListeners.filter((item) => item !== listener);
    };
  }

  subscribeInspector(listener: InspectorListener): () => void {
    this.inspectorListeners.push(listener);
    listener({ type: "hello", ts: Date.now() / 1000, events: this.recentEvents() });
    return () => {
      this.inspectorListeners = this.inspectorListeners.filter((item) => item !== listener);
    };
  }

  recentEvents(limit = 80): InspectorEvent[] {
    return this.events.slice(-limit);
  }

  snapshot(): DaemonState {
    const pole = this.physics.power_pole;
    const interlock = pole.deployed;
    const warnings: string[] = [];
    if (!this.armed) warnings.push("Passive mode: tap Arm Control before any motor command.");
    if (this.estopLatched) warnings.push("E-Stop latched. Clear E-Stop, then Arm Control.");
    if (this.remoteOverride) warnings.push("Physical remote activity detected. Control dropped to passive.");
    if (interlock) {
      warnings.push(
        "Power-Pole is down: propulsion interlock active." +
          (this.softLockOverride ? " Soft-lock override is ON." : ""),
      );
    }
    if (!this.motor.connected) warnings.push("i-Pilot link lost; watchdog is reconnecting.");
    const boat = this.physics.snapshot();
    return {
      armed: this.armed,
      mode: this.estopLatched ? "estop" : this.armed ? "armed" : "passive",
      mock: true,
      connected: this.motor.connected,
      estop: this.estopLatched,
      remote_override: this.remoteOverride,
      reason: this.lastReason,
      motor: {
        prop_on: this.motor.prop_on,
        speed: this.motor.speed,
        speed_half_steps: this.motor.speed_half_steps,
        steering: this.motor.steering,
        spot_lock: this.motor.spot_lock,
        autopilot_on: this.motor.autopilot_on,
        high_speed_bypass: this.motor.high_speed_bypass,
        heading_deg: this.motor.heading_deg,
        cog_deg: this.motor.cog_deg,
        sog_mph: this.motor.sog_tenths / 10,
        stow_state: this.motor.stow_state,
        gps_unix_time: this.motor.gps_unix_time,
      },
      boat,
      environment: { ...this.physics.environment },
      power_pole: {
        angle_deg: pole.angle_deg,
        target_deg: pole.target_deg,
        state: pole.state,
        interlock_active: interlock,
        soft_lock_override: this.softLockOverride,
        available: true,
        stale: false,
        live: true,
        source: "sim",
      },
      freshness: simFreshness(),
      warnings,
      signalk: {
        connected: true,
        url: this.config.signalk.url,
        admin_url: this.config.signalk.admin_url,
        last_error: null,
      },
      recorder: { enabled: this.recorderEnabled, path: null },
      steer_hold: this.steerDir,
      battery: this.batterySnapshot(),
      litime: {
        state: "connected",
        name: "L-36050BNN100-B02817",
        address: "AA:BB:CC:DD:EE:FF",
        password_required: false,
        stale: false,
      },
    };
  }

  arm(): DaemonState {
    if (this.estopLatched) throw new SafetyError("E-Stop is latched; clear it before arming");
    if (!this.motor.connected) throw new SafetyError("motor link is not connected");
    this.armed = true;
    this.remoteOverride = false;
    this.lastReason = "armed";
    this.emit("event", { name: "arm" });
    return this.publish();
  }

  disarm(reason = "disarm"): DaemonState {
    this.steerRelease();
    this.stopPropConfirmed();
    this.releaseAndDisarm(reason);
    return this.publish();
  }

  estop(reason = "estop"): DaemonState {
    this.estopLatched = true;
    this.safeIdle();
    this.releaseAndDisarm(reason);
    this.emit("event", { name: "estop", reason });
    return this.publish();
  }

  clearEstop(): DaemonState {
    this.estopLatched = false;
    this.lastReason = "estop-cleared";
    this.emit("event", { name: "estop-cleared" });
    return this.publish();
  }

  simulateRemoteOverride(): DaemonState {
    this.motor.steering = 1;
    this.remoteOverride = true;
    this.releaseAndDisarm("remote-override");
    this.emit("event", { name: "remote-override" });
    return this.publish();
  }

  simulateLinkLoss(lost: boolean): DaemonState {
    this.motor.drop_replies = lost;
    if (lost) {
      this.motor.connected = false;
      this.motor.steering = 0;
      this.releaseAndDisarm("link-loss");
      this.reconnectAt = this.now() + Number(this.config.timeouts.reconnect_wait_s || 1.7);
    } else {
      this.lastReason = "link-restored";
    }
    this.emit("event", { name: "link-loss", lost });
    return this.publish();
  }

  steer(direction: string): DaemonState {
    this.requireArmed();
    this.requireConnected();
    const dir = direction.toLowerCase();
    if (dir === "left" || dir === "l") {
      this.sendControl(Cmd.STEER_LEFT);
      this.steerDir = "left";
    } else if (dir === "right" || dir === "r") {
      this.sendControl(Cmd.STEER_RIGHT);
      this.steerDir = "right";
    } else {
      throw new SafetyError("direction must be left or right");
    }
    const t = this.now();
    this.lastHeartbeat = t;
    this.ownSteerUntil = t + 1;
    this.steerHoldStarted = t;
    return this.publish();
  }

  steerHeartbeat(): DaemonState {
    this.requireArmed();
    if (this.steerDir === null) throw new SafetyError("no steer hold is active");
    const t = this.now();
    this.lastHeartbeat = t;
    this.ownSteerUntil = t + 1;
    this.sendControl(Cmd.STEER_HOLD);
    return this.snapshot();
  }

  steerRelease(): DaemonState {
    this.steerDir = null;
    if (this.motor.connected) {
      try {
        this.sendControl(Cmd.STEER_RELEASE);
      } catch {
        this.motor.steering = 0;
      }
    } else {
      this.motor.steering = 0;
    }
    return this.publish();
  }

  motorCommand(name: string): DaemonState {
    this.requireArmed();
    this.requireConnected();
    const cmd = name.toLowerCase().replace(/_/g, "-");
    if (cmd === "speed-up" || cmd === "speedup" || cmd === "+") this.sendControl(Cmd.SPEED_UP);
    else if (cmd === "speed-down" || cmd === "speeddown" || cmd === "-") this.sendControl(Cmd.SPEED_DOWN);
    else if (cmd === "prop" || cmd === "prop-toggle") {
      this.guardPropEnable();
      this.sendControl(Cmd.PROP_TOGGLE);
    } else if (cmd === "spot-lock" || cmd === "spotlock" || cmd === "spotlock-toggle") {
      this.sendControl(Cmd.SPOT_LOCK_TOGGLE);
    } else if (cmd === "autopilot" || cmd === "autopilot-toggle" || cmd === "heading-lock") {
      this.sendControl(Cmd.AUTOPILOT_TOGGLE);
    } else if (cmd === "hsb" || cmd === "high-speed-bypass") {
      this.sendControl(Cmd.HIGH_SPEED_BYPASS_TOGGLE);
    } else {
      throw new SafetyError(`unknown motor command ${name}`);
    }
    return this.publish();
  }

  setSoftLockOverride(enabled: boolean): DaemonState {
    this.softLockOverride = Boolean(enabled);
    this.emit("event", { name: "soft-lock-override", enabled: this.softLockOverride });
    return this.publish();
  }

  setPowerPole(payload: { action?: string; angle_deg?: number }): DaemonState {
    const pole = this.physics.power_pole;
    if (payload.action === "deploy") pole.deploy();
    else if (payload.action === "stow") pole.stow();
    else if (payload.angle_deg !== undefined) pole.setTarget(payload.angle_deg);
    else throw new SafetyError("provide action or angle_deg");
    return this.publish();
  }

  setEnvironment(patch: Record<string, number>): DaemonState {
    const env = this.physics.environment;
    if (patch.wind_speed_mps !== undefined) env.wind_speed_mps = Math.max(0, patch.wind_speed_mps);
    if (patch.wind_from_deg !== undefined) env.wind_from_deg = ((patch.wind_from_deg % 360) + 360) % 360;
    if (patch.current_speed_mps !== undefined) env.current_speed_mps = Math.max(0, patch.current_speed_mps);
    if (patch.current_to_deg !== undefined) env.current_to_deg = ((patch.current_to_deg % 360) + 360) % 360;
    return this.publish();
  }

  getConfig(): LocalConfig {
    return {
      ...this.config,
      cameras: this.config.cameras.map((camera) => ({ ...camera })),
      configured: this.persistConfig,
      placeholder_mac: "AA:BB:CC:DD:EE:FF",
    };
  }

  updateConfig(patch: Partial<LocalConfig>): LocalConfig {
    if (patch.mac !== undefined) patch = { ...patch, mac: validateMac(patch.mac) };
    this.config = mergeConfig(this.config, patch);
    this.applyPoleConfig();
    if (this.persistConfig) saveBrowserConfig(this.config);
    this.emit("event", { name: "config-saved" });
    return this.getConfig();
  }

  recorderSet(enabled: boolean): { enabled: boolean; path: string | null } {
    this.recorderEnabled = Boolean(enabled);
    this.config.recorder.enabled = this.recorderEnabled;
    if (this.persistConfig) saveBrowserConfig(this.config);
    return { enabled: this.recorderEnabled, path: null };
  }

  previewUrl(query: Record<string, string | number | undefined> = {}): string {
    return cameraPreviewDataUrl(this.config, this.physics.power_pole.angle_deg, {
      pivot_x: num(query.pivot_x),
      pivot_y: num(query.pivot_y),
      roi_x: num(query.roi_x),
      roi_y: num(query.roi_y),
      roi_w: num(query.roi_w),
      roi_h: num(query.roi_h),
    });
  }

  previewSvg(): string {
    return cameraPreviewSvg(this.config, this.physics.power_pole.angle_deg);
  }

  /** Advance physics, polling, reconnect, and publication. Used by tests and the live loop. */
  tick(dt: number): void {
    this.maybeReconnect();
    this.maybePoll();
    const forces = this.motorForces();
    this.physics.step(dt, forces);
    this.syncSimMotor();
    this.drainBattery(dt);
    const t = this.now();
    if (t - this.lastPublish >= PUBLISH_S) {
      this.publish();
      this.lastPublish = t;
    }
  }

  checkSafety(): void {
    const heartbeatS = Number(this.config.timeouts.steer_heartbeat_s || 0.45);
    const maxHoldS = Number(this.config.timeouts.max_steer_hold_s || 8);
    const t = this.now();
    if (this.steerDir !== null && t - this.lastHeartbeat > heartbeatS) {
      this.steerRelease();
      this.emit("event", { name: "steer-deadman" });
    } else if (this.steerDir !== null && t - this.steerHoldStarted > maxHoldS) {
      this.steerRelease();
      this.emit("event", { name: "steer-max-hold" });
    }
    if (this.motor.connected) {
      const own = t < this.ownSteerUntil || this.steerDir !== null;
      if (this.armed && this.motor.steering !== 0 && !own) {
        this.remoteOverride = true;
        this.releaseAndDisarm("remote-override");
        this.publish();
      }
    }
  }

  private applyPoleConfig(): void {
    const pole = this.config.power_pole;
    this.physics.power_pole.stowed_max_deg = Number(pole.stowed_max_deg || 15);
    this.physics.power_pole.deployed_min_deg = Number(pole.deployed_min_deg || 70);
    this.physics.power_pole.travel_s = Number(pole.travel_s || 3);
  }

  private motorForces(): MotorForces {
    if (!this.motor.connected) return { ...IDLE_FORCES };
    return {
      prop_on: this.motor.prop_on,
      speed_half_steps: this.motor.speed_half_steps,
      steering: this.motor.steering,
      spot_lock: this.motor.spot_lock,
      autopilot_on: this.motor.autopilot_on,
      autopilot_heading_deg: this.motor.autopilot_locked_heading_deg,
      high_speed_bypass: this.motor.high_speed_bypass,
    };
  }

  private syncSimMotor(): void {
    const boat = this.physics.boat;
    this.motor.heading_deg = Math.round(boat.heading_deg) % 360;
    this.motor.cog_deg = boat.cog_deg;
    this.motor.sog_tenths = Math.max(0, Math.min(255, Math.round(boat.sog_mph * 10)));
    this.motor.gps_unix_time = Math.floor(Date.now() / 1000);
  }

  private batterySnapshot(): NonNullable<DaemonState["battery"]> {
    const percent = Math.max(0, Math.min(100, (this.batteryAh / 50) * 100));
    const cell = this.batteryV / 12;
    return {
      voltage: this.batteryV,
      percent,
      current: this.batteryCurrentA,
      power_w: this.batteryV * this.batteryCurrentA,
      remaining_ah: this.batteryAh,
      full_ah: 50,
      cell_min_v: cell - 0.008,
      cell_max_v: cell + 0.006,
      temperature_c: this.batteryTempC,
      cycles: this.batteryCycles,
      protection: [],
      alarm: false,
      fault: false,
      discovery_state: "connected",
      charging: this.batteryCurrentA > 0.05,
      discharging: this.batteryCurrentA < -0.05,
      age_s: 0,
      stale: false,
      password_required: false,
    };
  }

  private drainBattery(dt: number): void {
    // 36V trolling motor: idle draw ~0.4 A, thrust scales toward ~45 A at speed 10.
    const thrust = this.motor.prop_on ? 0.4 + 4.5 * this.motor.speed : 0;
    this.batteryCurrentA = thrust === 0 ? 0 : -thrust;
    this.batteryAh = Math.max(0.5, this.batteryAh - (thrust * dt) / 3600);
    const sag = this.motor.prop_on ? 0.012 * this.motor.speed : 0;
    const socV = 36.0 + (this.batteryAh / 50) * (40.8 - 36.0);
    this.batteryV = Math.max(36.4, socV - sag);
    this.batteryTempC = 24 + (this.motor.prop_on ? this.motor.speed * 0.35 : 0);
  }

  private maybePoll(): void {
    const interval = Number(this.config.timeouts.poll_interval_s || 0.5);
    const t = this.now();
    if (!this.motor.connected) return;
    if (t - this.lastPoll < interval) return;
    this.lastPoll = t;
    try {
      this.sendControl(Cmd.STATUS_POLL);
    } catch {
      /* link drop */
    }
  }

  private maybeReconnect(): void {
    if (this.motor.connected || this.motor.drop_replies) return;
    if (this.now() < this.reconnectAt) return;
    this.motor.connected = true;
    this.motor.drop_replies = false;
    this.lastReason = "reconnected";
    this.emit("event", { name: "connection", connected: true, reason: "reconnected" });
  }

  private sendControl(cmd: number): void {
    this.emit("ipilot", {
      direction: "tx",
      decoded: cmdLabel(cmd),
      hex: `50 01 08 00 15 ${cmdHex(cmd)}`,
    });
    this.motor.apply(cmd);
    if (this.motor.drop_replies) {
      this.motor.connected = false;
      this.motor.steering = 0;
      if (this.armed || this.steerDir) this.releaseAndDisarm("link-loss");
      this.emit("event", { name: "connection", connected: false, reason: "link-loss" });
      return;
    }
    this.emit("ipilot", {
      direction: "rx",
      decoded: cmd === Cmd.STATUS_POLL ? "STATUS" : "ACK",
      hex: cmd === Cmd.STATUS_POLL ? "50 03 14 00 …" : "50 02 00 00",
    });
  }

  private requireConnected(): void {
    if (!this.motor.connected) throw new SafetyError("motor is not connected");
  }

  private requireArmed(): void {
    if (this.estopLatched) throw new SafetyError("E-Stop is latched");
    if (!this.armed) throw new SafetyError("control is disarmed; tap Arm Control first");
  }

  private guardPropEnable(): void {
    const turningOn = !this.motor.prop_on;
    if (turningOn && this.physics.power_pole.deployed && !this.softLockOverride) {
      throw new SafetyError("Power-Pole propulsion interlock: stow the pole or enable soft-lock override");
    }
  }

  private safeIdle(): void {
    if (!this.motor.connected) {
      this.motor.steering = 0;
      this.motor.prop_on = false;
      if (this.motor.spot_lock) this.motor.mode = 0;
      this.motor.autopilot_on = false;
      this.motor.high_speed_bypass = false;
      return;
    }
    try {
      this.sendControl(Cmd.STEER_RELEASE);
    } catch {
      this.motor.steering = 0;
    }
    this.stopPropConfirmed();
    try {
      if (this.motor.spot_lock) this.sendControl(Cmd.SPOT_LOCK_TOGGLE);
    } catch {
      this.motor.mode = 0;
    }
    try {
      if (this.motor.autopilot_on) this.sendControl(Cmd.AUTOPILOT_TOGGLE);
    } catch {
      this.motor.autopilot_on = false;
    }
    try {
      if (this.motor.high_speed_bypass) this.sendControl(Cmd.HIGH_SPEED_BYPASS_TOGGLE);
    } catch {
      this.motor.high_speed_bypass = false;
    }
  }

  private stopPropConfirmed(): void {
    if (!this.motor.prop_on) return;
    if (!this.motor.connected) {
      this.motor.prop_on = false;
      return;
    }
    try {
      this.sendControl(Cmd.PROP_TOGGLE);
    } catch {
      this.motor.prop_on = false;
    }
    if (this.motor.prop_on) {
      try {
        this.sendControl(Cmd.PROP_TOGGLE);
      } catch {
        this.motor.prop_on = false;
      }
    }
  }

  private releaseAndDisarm(reason: string): void {
    this.armed = false;
    this.steerDir = null;
    this.lastReason = reason;
    if (this.motor.connected) {
      try {
        this.sendControl(Cmd.STEER_RELEASE);
      } catch {
        this.motor.steering = 0;
      }
    } else {
      this.motor.steering = 0;
    }
    this.emit("event", { name: "disarm", reason });
  }

  private emit(type: string, payload: Record<string, unknown> = {}): InspectorEvent {
    const event: InspectorEvent = { type, ts: Date.now() / 1000, ...payload };
    this.events.push(event);
    if (this.events.length > 400) this.events.splice(0, this.events.length - 400);
    for (const listener of this.inspectorListeners) listener(event);
    return event;
  }

  private publish(): DaemonState {
    const state = this.snapshot();
    const delta = boatTelemetryDelta(state);
    this.emit("signalk", { direction: "tx", delta });
    for (const listener of this.stateListeners) listener(state);
    return state;
  }
}

function num(value: string | number | undefined): number | undefined {
  if (value === undefined) return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

let singleton: BrowserSim | null = null;

export function getBrowserSim(): BrowserSim {
  if (!singleton) {
    singleton = new BrowserSim({ persistConfig: true });
    singleton.start();
  }
  return singleton;
}

export function resetBrowserSimForTests(): void {
  singleton?.stop();
  singleton = null;
}
