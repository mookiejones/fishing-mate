/** In-memory i-Pilot mock matching `SimulatedMotor` control semantics. */

export const Cmd = {
  STEER_LEFT: 0x11,
  STEER_RIGHT: 0x22,
  STEER_HOLD: 0xfe,
  STEER_RELEASE: 0xff,
  SPEED_UP: 0x33,
  SPEED_DOWN: 0x44,
  PROP_TOGGLE: 0x55,
  SPOT_LOCK_TOGGLE: 0x99,
  AUTOPILOT_TOGGLE: 0xbb,
  HIGH_SPEED_BYPASS_TOGGLE: 0x69,
  STATUS_POLL: 0xf1,
} as const;

export type CmdName = keyof typeof Cmd;

const CMD_LABEL: Record<number, string> = {
  [Cmd.STEER_LEFT]: "STEER_LEFT",
  [Cmd.STEER_RIGHT]: "STEER_RIGHT",
  [Cmd.STEER_HOLD]: "STEER_HOLD",
  [Cmd.STEER_RELEASE]: "STEER_RELEASE",
  [Cmd.SPEED_UP]: "SPEED_UP",
  [Cmd.SPEED_DOWN]: "SPEED_DOWN",
  [Cmd.PROP_TOGGLE]: "PROP_TOGGLE",
  [Cmd.SPOT_LOCK_TOGGLE]: "SPOT_LOCK_TOGGLE",
  [Cmd.AUTOPILOT_TOGGLE]: "AUTOPILOT_TOGGLE",
  [Cmd.HIGH_SPEED_BYPASS_TOGGLE]: "HSB_TOGGLE",
  [Cmd.STATUS_POLL]: "STATUS_POLL",
};

export function cmdHex(cmd: number): string {
  return cmd.toString(16).padStart(2, "0");
}

export function cmdLabel(cmd: number): string {
  return CMD_LABEL[cmd] ?? `CMD_${cmdHex(cmd)}`;
}

export class SimulatedMotor {
  heading_deg = 177;
  cog_deg = 239.375;
  sog_tenths = 2;
  gps_unix_time = 1_797_512_423;
  steering = 0;
  mode = 0;
  speed_half_steps = 0;
  prop_on = false;
  autopilot_on = false;
  high_speed_bypass = false;
  stow_state = 3;
  autopilot_locked_heading_deg = 0;
  connected = true;
  drop_replies = false;
  command_log: number[] = [];
  /** One in-flight control command at a time; mirrors the real controller. */
  private busy = false;

  get speed(): number {
    return this.speed_half_steps / 2;
  }

  get spot_lock(): boolean {
    return this.mode === 3;
  }

  apply(cmd: number): void {
    if (this.busy) {
      throw new Error("i-Pilot frames must not be pipelined");
    }
    this.busy = true;
    try {
      if (!this.connected || this.drop_replies) {
        this.command_log.push(cmd);
        return;
      }
      this.command_log.push(cmd);
      this.applyControl(cmd);
    } finally {
      this.busy = false;
    }
  }

  private applyControl(cmd: number): void {
    if (cmd === Cmd.STEER_LEFT) this.steering = 1;
    else if (cmd === Cmd.STEER_RIGHT) this.steering = 2;
    else if (cmd === Cmd.STEER_HOLD) {
      /* hold keeps the current steer direction */
    } else if (cmd === Cmd.STEER_RELEASE) this.steering = 0;
    else if (cmd === Cmd.SPEED_UP) this.speed_half_steps = Math.min(20, this.speed_half_steps + 1);
    else if (cmd === Cmd.SPEED_DOWN) this.speed_half_steps = Math.max(0, this.speed_half_steps - 1);
    else if (cmd === Cmd.PROP_TOGGLE) this.prop_on = !this.prop_on;
    else if (cmd === Cmd.SPOT_LOCK_TOGGLE) this.mode = this.mode === 3 ? 0 : 3;
    else if (cmd === Cmd.AUTOPILOT_TOGGLE) {
      this.autopilot_on = !this.autopilot_on;
      if (this.autopilot_on) this.autopilot_locked_heading_deg = this.heading_deg;
    } else if (cmd === Cmd.HIGH_SPEED_BYPASS_TOGGLE) this.high_speed_bypass = !this.high_speed_bypass;
  }
}
