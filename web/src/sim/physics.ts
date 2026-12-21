/** 2D-on-water physics ported from `src/fishing_mate/daemon/physics.py`. */

export type PowerPoleState = "stowed" | "deploying" | "deployed" | "stowing";

export const BOAT_LENGTH_M = 5.72;
export const BOAT_BEAM_M = 2.13;
export const MASS_KG = 780.0;
export const YAW_INERTIA = 920.0;
export const MAX_THRUST_N = 420.0;
export const LINEAR_DRAG = 180.0;
export const YAW_DRAG = 240.0;
export const STEER_YAW_TORQUE = 380.0;
export const POLE_HOLD_GAIN = 6.5;
export const SPOT_LOCK_GAIN = 1.8;
export const SPOT_LOCK_DAMP = 2.4;

export function wrapDeg(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

export function headingToXy(headingDeg: number): [number, number] {
  const rad = (headingDeg * Math.PI) / 180;
  return [Math.sin(rad), Math.cos(rad)];
}

export function xyToHeading(east: number, north: number): number {
  if (Math.abs(east) < 1e-9 && Math.abs(north) < 1e-9) return 0;
  return wrapDeg((Math.atan2(east, north) * 180) / Math.PI);
}

export function mpsToMph(mps: number): number {
  return mps * 2.2369362920544;
}

export function mphToMps(mph: number): number {
  return mph / 2.2369362920544;
}

export interface Environment {
  wind_speed_mps: number;
  wind_from_deg: number;
  current_speed_mps: number;
  current_to_deg: number;
}

export class PowerPole {
  angle_deg = 0;
  target_deg = 0;
  travel_s = 3;
  stowed_max_deg = 15;
  deployed_min_deg = 70;

  get state(): PowerPoleState {
    if (this.angle_deg <= this.stowed_max_deg && Math.abs(this.target_deg - this.angle_deg) < 0.5) {
      return "stowed";
    }
    if (this.angle_deg >= this.deployed_min_deg && Math.abs(this.target_deg - this.angle_deg) < 0.5) {
      return "deployed";
    }
    if (this.target_deg > this.angle_deg) return "deploying";
    if (this.target_deg < this.angle_deg) return "stowing";
    if (this.angle_deg >= this.deployed_min_deg) return "deployed";
    if (this.angle_deg <= this.stowed_max_deg) return "stowed";
    return this.target_deg >= 45 ? "deploying" : "stowing";
  }

  get deployed(): boolean {
    return this.angle_deg >= this.deployed_min_deg;
  }

  get holding(): boolean {
    return this.angle_deg >= 55;
  }

  setTarget(angleDeg: number): void {
    this.target_deg = Math.max(0, Math.min(90, Number(angleDeg)));
  }

  deploy(): void {
    this.setTarget(90);
  }

  stow(): void {
    this.setTarget(0);
  }

  step(dt: number): void {
    if (dt <= 0) return;
    const rate = 90 / Math.max(this.travel_s, 0.2);
    const delta = this.target_deg - this.angle_deg;
    const step = rate * dt;
    if (Math.abs(delta) <= step) {
      this.angle_deg = this.target_deg;
    } else {
      this.angle_deg += Math.sign(delta) * step;
    }
    this.angle_deg = Math.max(0, Math.min(90, this.angle_deg));
  }
}

export class BoatKinematics {
  x_m = 0;
  y_m = 0;
  heading_deg = 90;
  vel_east_mps = 0;
  vel_north_mps = 0;
  yaw_rate_dps = 0;
  origin_lat = 27.76;
  origin_lon = -82.63;
  depth_m = 1.4;
  spot_lock_target: [number, number] | null = null;

  get sog_mps(): number {
    return Math.hypot(this.vel_east_mps, this.vel_north_mps);
  }

  get sog_mph(): number {
    return mpsToMph(this.sog_mps);
  }

  get cog_deg(): number {
    if (this.sog_mps < 0.05) return this.heading_deg;
    return xyToHeading(this.vel_east_mps, this.vel_north_mps);
  }

  get lat(): number {
    return this.origin_lat + this.y_m / 111_320;
  }

  get lon(): number {
    const cosLat = Math.cos((this.origin_lat * Math.PI) / 180);
    const metersPerDeg = 111_320 * Math.max(cosLat, 0.2);
    return this.origin_lon + this.x_m / metersPerDeg;
  }
}

export interface MotorForces {
  prop_on: boolean;
  speed_half_steps: number;
  steering: number;
  spot_lock: boolean;
  autopilot_on: boolean;
  autopilot_heading_deg: number;
  high_speed_bypass: boolean;
}

export const IDLE_FORCES: MotorForces = {
  prop_on: false,
  speed_half_steps: 0,
  steering: 0,
  spot_lock: false,
  autopilot_on: false,
  autopilot_heading_deg: 0,
  high_speed_bypass: false,
};

export class PhysicsEngine {
  boat = new BoatKinematics();
  environment: Environment = {
    wind_speed_mps: 2,
    wind_from_deg: 70,
    current_speed_mps: 0.25,
    current_to_deg: 190,
  };
  power_pole = new PowerPole();
  time_s = 0;

  reset(): void {
    const originLat = this.boat.origin_lat;
    const originLon = this.boat.origin_lon;
    const depth = this.boat.depth_m;
    this.boat = new BoatKinematics();
    this.boat.origin_lat = originLat;
    this.boat.origin_lon = originLon;
    this.boat.depth_m = depth;
    this.power_pole.angle_deg = 0;
    this.power_pole.target_deg = 0;
    this.time_s = 0;
  }

  step(dt: number, motor: MotorForces): BoatKinematics {
    if (dt <= 0) return this.boat;
    this.power_pole.step(dt);
    const boat = this.boat;

    if (motor.spot_lock && boat.spot_lock_target === null) {
      boat.spot_lock_target = [boat.x_m, boat.y_m];
    }
    if (!motor.spot_lock) {
      boat.spot_lock_target = null;
    }

    const [east, north] = headingToXy(boat.heading_deg);
    let forceE = 0;
    let forceN = 0;
    let torque = 0;

    let thrustScale = motor.speed_half_steps / 20;
    if (motor.high_speed_bypass) {
      thrustScale = Math.min(1, thrustScale + 0.15);
    }
    if (motor.prop_on && thrustScale > 0 && !motor.spot_lock) {
      const thrust = MAX_THRUST_N * thrustScale;
      forceE += thrust * east;
      forceN += thrust * north;
    }

    if (motor.steering === 1) {
      torque -= STEER_YAW_TORQUE * (0.35 + thrustScale);
    } else if (motor.steering === 2) {
      torque += STEER_YAW_TORQUE * (0.35 + thrustScale);
    }

    if (motor.autopilot_on && motor.prop_on && !motor.spot_lock) {
      const err = ((motor.autopilot_heading_deg - boat.heading_deg + 540) % 360) - 180;
      torque += Math.max(-STEER_YAW_TORQUE, Math.min(STEER_YAW_TORQUE, err * 8));
    }

    const windTo = wrapDeg(this.environment.wind_from_deg + 180);
    const [wE, wN] = headingToXy(windTo);
    const windForce = 0.55 * this.environment.wind_speed_mps * BOAT_BEAM_M * 8;
    forceE += windForce * wE;
    forceN += windForce * wN;

    const [cE, cN] = headingToXy(this.environment.current_to_deg);
    boat.vel_east_mps += cE * this.environment.current_speed_mps * 0.15 * dt;
    boat.vel_north_mps += cN * this.environment.current_speed_mps * 0.15 * dt;

    if (motor.spot_lock && boat.spot_lock_target !== null) {
      const [tx, ty] = boat.spot_lock_target;
      forceE += (tx - boat.x_m) * SPOT_LOCK_GAIN * MASS_KG * 0.08;
      forceN += (ty - boat.y_m) * SPOT_LOCK_GAIN * MASS_KG * 0.08;
      forceE -= boat.vel_east_mps * SPOT_LOCK_DAMP * MASS_KG * 0.15;
      forceN -= boat.vel_north_mps * SPOT_LOCK_DAMP * MASS_KG * 0.15;
    }

    if (this.power_pole.holding) {
      const hold = POLE_HOLD_GAIN * (this.power_pole.angle_deg / 90);
      forceE -= boat.vel_east_mps * hold * MASS_KG * 0.2;
      forceN -= boat.vel_north_mps * hold * MASS_KG * 0.2;
      torque -= boat.yaw_rate_dps * hold * 18;
      boat.vel_east_mps *= Math.max(0, 1 - 1.8 * dt);
      boat.vel_north_mps *= Math.max(0, 1 - 1.8 * dt);
    }

    forceE -= boat.vel_east_mps * LINEAR_DRAG;
    forceN -= boat.vel_north_mps * LINEAR_DRAG;
    torque -= boat.yaw_rate_dps * YAW_DRAG * 0.02;

    boat.vel_east_mps += (forceE / MASS_KG) * dt;
    boat.vel_north_mps += (forceN / MASS_KG) * dt;
    boat.yaw_rate_dps += (torque / YAW_INERTIA) * dt * 40;
    boat.yaw_rate_dps = Math.max(-45, Math.min(45, boat.yaw_rate_dps));

    boat.x_m += boat.vel_east_mps * dt;
    boat.y_m += boat.vel_north_mps * dt;
    boat.heading_deg = wrapDeg(boat.heading_deg + boat.yaw_rate_dps * dt);

    boat.depth_m = 1.2 + 0.35 * Math.sin(this.time_s / 18) + 0.08 * Math.sin(boat.x_m / 12);
    this.time_s += dt;
    return boat;
  }

  snapshot(): {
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
  } {
    const boat = this.boat;
    const target =
      boat.spot_lock_target === null
        ? null
        : { x_m: boat.spot_lock_target[0], y_m: boat.spot_lock_target[1] };
    return {
      x_m: boat.x_m,
      y_m: boat.y_m,
      heading_deg: boat.heading_deg,
      cog_deg: boat.cog_deg,
      sog_mps: boat.sog_mps,
      sog_mph: boat.sog_mph,
      depth_m: boat.depth_m,
      lat: boat.lat,
      lon: boat.lon,
      yaw_rate_dps: boat.yaw_rate_dps,
      spot_lock_target: target,
    };
  }
}
