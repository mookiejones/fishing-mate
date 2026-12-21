import { memo, useMemo } from "react";
import { RoundedBox } from "@react-three/drei";
import { textDecal } from "../textures";
import { HALF_LOA, sheerY } from "./hullGeometry";
import { boatMaterials } from "./materials";

function CowlDecal({ side }: { side: 1 | -1 }) {
  const brand = useMemo(() => textDecal("SUZUKI", { color: "#e9edf0", width: 512, height: 128 }), []);
  const hp = useMemo(() => textDecal("140", { color: "#e0262f", width: 256, height: 128 }), []);
  const rot: [number, number, number] = [0, side * (Math.PI / 2), 0];
  return (
    <group position={[side * 0.278, 0, 0]} rotation={rot}>
      <mesh position={[0, 0.06, 0]}>
        <planeGeometry args={[0.42, 0.105]} />
        <meshBasicMaterial map={brand} transparent toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh position={[0.15, -0.06, 0]}>
        <planeGeometry args={[0.16, 0.08]} />
        <meshBasicMaterial map={hp} transparent toneMapped={false} depthWrite={false} />
      </mesh>
      <mesh position={[0, -0.13, -0.001]}>
        <planeGeometry args={[0.6, 0.012]} />
        <meshBasicMaterial color="#c21d26" toneMapped={false} />
      </mesh>
    </group>
  );
}

/** Suzuki DF140-class outboard centred on the transom, in the running (down) trim. */
function Outboard() {
  const m = boatMaterials();
  const top = sheerY(0);
  return (
    <group position={[0, top, HALF_LOA]}>
      {/* Transom clamp bracket / engine bracket plate. */}
      <mesh position={[0, -0.16, 0.05]} material={m.suzukiLower} castShadow>
        <boxGeometry args={[0.34, 0.38, 0.1]} />
      </mesh>
      <mesh position={[0, -0.02, 0.12]} rotation={[0, 0, Math.PI / 2]} material={m.stainless}>
        <cylinderGeometry args={[0.025, 0.025, 0.4, 12]} />
      </mesh>
      {/* Powerhead cowling. */}
      <group position={[0, 0.42, 0.36]}>
        <RoundedBox args={[0.55, 0.58, 0.76]} radius={0.16} smoothness={5} material={m.suzukiCowl} castShadow />
        <RoundedBox args={[0.5, 0.12, 0.42]} radius={0.05} position={[0, 0.27, -0.02]} material={m.suzukiCowl} />
        <mesh position={[0, 0.2, 0.37]} rotation={[-0.3, 0, 0]} material={m.suzukiLower}>
          <boxGeometry args={[0.3, 0.06, 0.02]} />
        </mesh>
        <CowlDecal side={1} />
        <CowlDecal side={-1} />
      </group>
      {/* Lower cowl / apron. */}
      <RoundedBox args={[0.5, 0.16, 0.66]} radius={0.05} position={[0, 0.07, 0.36]} material={m.suzukiLower} castShadow />
      {/* Midsection (driveshaft housing). */}
      <RoundedBox args={[0.2, 0.62, 0.34]} radius={0.06} position={[0, -0.32, 0.36]} material={m.suzukiLower} castShadow />
      {/* Anti-ventilation plate. */}
      <mesh position={[0, -0.62, 0.38]} material={m.suzukiLower}>
        <boxGeometry args={[0.36, 0.018, 0.46]} />
      </mesh>
      {/* Gearcase torpedo and skeg. */}
      <mesh position={[0, -0.76, 0.36]} rotation={[Math.PI / 2, 0, 0]} material={m.suzukiLower} castShadow>
        <capsuleGeometry args={[0.065, 0.34, 8, 16]} />
      </mesh>
      <mesh position={[0, -0.7, 0.36]} material={m.suzukiLower}>
        <boxGeometry args={[0.05, 0.14, 0.3]} />
      </mesh>
      <mesh position={[0, -0.9, 0.42]} material={m.suzukiLower}>
        <boxGeometry args={[0.016, 0.16, 0.2]} />
      </mesh>
      {/* Three-blade stainless prop (static: the outboard is not telemetered). */}
      <group position={[0, -0.76, 0.6]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={m.stainlessProp}>
          <cylinderGeometry args={[0.035, 0.045, 0.1, 16]} />
        </mesh>
        {[0, 1, 2].map((i) => (
          <group key={i} rotation={[0, 0, (i * Math.PI * 2) / 3]}>
            <mesh position={[0, 0.1, 0]} rotation={[0, 0.55, 0]} scale={[1, 1, 0.08]} material={m.stainlessProp}>
              <sphereGeometry args={[0.085, 16, 10]} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
}

export default memo(Outboard);
