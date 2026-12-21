import { useRef, type MutableRefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import { deckY, stationZ } from "./hullGeometry";
import { ipilotPropRate, ipilotSteerTarget, IPILOT_STEER_RATE_RAD_S, slewToward, smoothApproach } from "./kinematics";
import { boatMaterials } from "./materials";

export const IPILOT_S = 0.955;
export const IPILOT_X = -0.16;

const SHAFT_ABOVE = 0.3;
const SHAFT_BELOW = 1.02;
const PIVOT_LIFT = 0.2;

export interface TrollingMotorInput {
  deployed: boolean;
  steering: number;
  propOn: boolean;
  speed: number;
}

function Prop({ spin }: { spin: MutableRefObject<THREE.Group | null> }) {
  const m = boatMaterials();
  return (
    <group ref={spin}>
      <mesh rotation={[Math.PI / 2, 0, 0]} material={m.propBlack}>
        <coneGeometry args={[0.03, 0.06, 14]} />
      </mesh>
      {[0, Math.PI].map((r) => (
        <mesh key={r} rotation={[0, 0, r]} position={[0, 0, 0.005]}>
          <group rotation={[0, 0.5, 0]} position={[0, 0.075, 0]}>
            <mesh material={m.propBlack} scale={[1, 1, 0.12]}>
              <sphereGeometry args={[0.055, 14, 10, 0, Math.PI * 2, 0, Math.PI]} />
            </mesh>
          </group>
        </mesh>
      ))}
    </group>
  );
}

/** White saltwater Minn Kota Riptide i-Pilot on the bow. */
export default function TrollingMotor({ input }: { input: MutableRefObject<TrollingMotorInput> }) {
  const m = boatMaterials();
  const tilt = useRef<THREE.Group>(null);
  const yaw = useRef<THREE.Group>(null);
  const prop = useRef<THREE.Group | null>(null);
  const yawAngle = useRef(0);
  const tiltAngle = useRef(input.current.deployed ? 0 : Math.PI / 2);
  const ledMat = useRef<THREE.MeshBasicMaterial>(null);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    const cur = input.current;
    // Stowed rotates the lower unit forward over the bow, head aft on deck.
    tiltAngle.current = smoothApproach(tiltAngle.current, cur.deployed ? 0 : Math.PI / 2, step, 0.35);
    if (tilt.current) tilt.current.rotation.x = tiltAngle.current;
    const steerTarget = cur.deployed ? ipilotSteerTarget(cur.steering) : 0;
    yawAngle.current = slewToward(yawAngle.current, steerTarget, IPILOT_STEER_RATE_RAD_S, step);
    if (yaw.current) yaw.current.rotation.y = yawAngle.current;
    if (prop.current) prop.current.rotation.z += ipilotPropRate(cur.propOn, cur.speed) * step;
    if (ledMat.current) ledMat.current.color.set(cur.propOn ? "#3ddc97" : "#2a5a7a");
  });

  const deck = deckY(IPILOT_S);
  const z = stationZ(IPILOT_S);
  return (
    <group position={[IPILOT_X, deck, z]}>
      {/* Quick-release mount plate and stow bracket. */}
      <RoundedBox args={[0.3, 0.035, 0.52]} radius={0.012} position={[0, 0.018, 0.2]} material={m.riptideGrey} castShadow />
      {[-0.11, 0.11].map((x) => (
        <mesh key={x} position={[x, 0.08, 0.02]} material={m.riptideWhite} castShadow>
          <boxGeometry args={[0.03, 0.12, 0.2]} />
        </mesh>
      ))}
      <mesh position={[0, 0.06, 0.42]} material={m.rubber}>
        <boxGeometry args={[0.16, 0.06, 0.08]} />
      </mesh>
      <group ref={tilt} position={[0, PIVOT_LIFT, -0.04]}>
        {/* Steering housing collar (does not yaw). */}
        <mesh material={m.riptideWhite} castShadow>
          <cylinderGeometry args={[0.07, 0.075, 0.16, 20]} />
        </mesh>
        <group ref={yaw}>
          <mesh position={[0, (SHAFT_ABOVE - SHAFT_BELOW) / 2, 0]} material={m.shaftComposite} castShadow>
            <cylinderGeometry args={[0.022, 0.022, SHAFT_ABOVE + SHAFT_BELOW, 14]} />
          </mesh>
          {/* Control head with i-Pilot panel on top. */}
          <group position={[0, SHAFT_ABOVE, 0]}>
            <RoundedBox args={[0.2, 0.13, 0.34]} radius={0.045} smoothness={4} material={m.riptideWhite} castShadow />
            <mesh position={[0, 0.067, -0.02]} rotation={[-Math.PI / 2, 0, 0]} material={m.blackPlastic}>
              <planeGeometry args={[0.13, 0.2]} />
            </mesh>
            <mesh position={[0.035, 0.069, -0.08]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.009, 12]} />
              <meshBasicMaterial ref={ledMat} color="#2a5a7a" toneMapped={false} />
            </mesh>
          </group>
          {/* Lower unit: torpedo pod, skeg, two-blade weedless prop at the aft end. */}
          <group position={[0, -SHAFT_BELOW, 0]}>
            <mesh rotation={[Math.PI / 2, 0, 0]} material={m.riptideWhite} castShadow>
              <capsuleGeometry args={[0.07, 0.3, 8, 18]} />
            </mesh>
            <mesh position={[0, -0.1, 0.05]} material={m.riptideWhite}>
              <boxGeometry args={[0.012, 0.13, 0.2]} />
            </mesh>
            <mesh position={[0, 0.03, -0.02]} material={m.riptideGrey}>
              <boxGeometry args={[0.03, 0.06, 0.12]} />
            </mesh>
            <group position={[0, 0, 0.255]}>
              <Prop spin={prop} />
            </group>
          </group>
        </group>
      </group>
    </group>
  );
}
