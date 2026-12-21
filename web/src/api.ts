import type { DaemonState, InspectorEvent, LocalConfig } from "./types";
import { getTransport } from "./transport";

async function withTransport<T>(fn: (transport: Awaited<ReturnType<typeof getTransport>>) => Promise<T>): Promise<T> {
  return fn(await getTransport());
}

export const api = {
  state: () => withTransport((transport) => transport.state()),
  arm: () => withTransport((transport) => transport.arm()),
  disarm: () => withTransport((transport) => transport.disarm()),
  estop: () => withTransport((transport) => transport.estop()),
  clearEstop: () => withTransport((transport) => transport.clearEstop()),
  steer: (direction: string) => withTransport((transport) => transport.steer(direction)),
  heartbeat: () => withTransport((transport) => transport.heartbeat()),
  release: () => withTransport((transport) => transport.release()),
  motor: (name: string) => withTransport((transport) => transport.motor(name)),
  powerPole: (payload: { action?: string; angle_deg?: number }) =>
    withTransport((transport) => transport.powerPole(payload)),
  override: (enabled: boolean) => withTransport((transport) => transport.override(enabled)),
  environment: (payload: Record<string, number>) => withTransport((transport) => transport.environment(payload)),
  remoteOverride: () => withTransport((transport) => transport.remoteOverride()),
  linkLoss: (lost: boolean) => withTransport((transport) => transport.linkLoss(lost)),
  getConfig: () => withTransport((transport) => transport.getConfig()),
  putConfig: (payload: Partial<LocalConfig>) => withTransport((transport) => transport.putConfig(payload)),
  recorder: (enabled: boolean) => withTransport((transport) => transport.recorder(enabled)),
  inspector: () => withTransport((transport) => transport.inspector()),
  previewUrl: async (query: Record<string, string | number>) =>
    (await getTransport()).previewUrl(query),
};

export type { DaemonState, InspectorEvent, LocalConfig };
