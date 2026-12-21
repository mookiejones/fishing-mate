export type PowerPoleState = "stowed" | "deploying" | "deployed" | "stowing";

export interface MotorState {
  prop_on: boolean;
  speed: number;
  speed_half_steps: number;
  steering: number;
  spot_lock: boolean;
  autopilot_on: boolean;
  high_speed_bypass: boolean;
  heading_deg: number;
  cog_deg: number;
  sog_mph: number;
  stow_state: number;
  gps_unix_time: number;
}

export interface BoatState {
  x_m: number;
  y_m: number;
  heading_deg: number;
  cog_deg: number;
  sog_mps: number;
  sog_mph: number;
  depth_m: number;
  lat: number;
  lon: number;
  yaw_rate_dps: number;
  spot_lock_target: { x_m: number; y_m: number } | null;
}

export interface DaemonState {
  armed: boolean;
  mode: string;
  mock: boolean;
  connected: boolean;
  estop: boolean;
  remote_override: boolean;
  reason: string;
  motor: MotorState;
  boat: BoatState;
  environment: {
    wind_speed_mps: number;
    wind_from_deg: number;
    current_speed_mps: number;
    current_to_deg: number;
  };
  power_pole: {
    angle_deg: number;
    target_deg: number;
    state: PowerPoleState;
    interlock_active: boolean;
    soft_lock_override: boolean;
  };
  warnings: string[];
  signalk: {
    connected: boolean;
    url: string;
    admin_url?: string;
    last_error?: string | null;
  };
  recorder: { enabled: boolean; path: string | null };
  steer_hold: string | null;
  battery?: { voltage: number; percent: number };
  transport?: "live" | "browser-sim";
}

export interface InspectorEvent {
  type: string;
  ts: number;
  direction?: string;
  decoded?: string;
  hex?: string;
  delta?: unknown;
  name?: string;
  [key: string]: unknown;
}

export interface CameraConfig {
  id: string;
  role: string;
  label: string;
  url: string;
  enabled: boolean;
}

export interface LocalConfig {
  mode: string;
  device: string | null;
  mac: string | null;
  channel: number | null;
  signalk: {
    url: string;
    admin_url: string;
    udp_host: string;
    udp_port: number;
    enabled: boolean;
  };
  timeouts: Record<string, number>;
  cameras: CameraConfig[];
  power_pole: {
    camera_role: string;
    pivot: { x: number; y: number };
    roi: { x: number; y: number; w: number; h: number };
    stowed_max_deg: number;
    deployed_min_deg: number;
    travel_s: number;
  };
  recorder: { enabled: boolean; directory: string };
  configured?: boolean;
  placeholder_mac?: string;
}
