import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";

export default function Water() {
  const mesh = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => new THREE.PlaneGeometry(180, 180, 80, 80), []);

  useFrame(({ clock }) => {
    const geom = mesh.current?.geometry as THREE.PlaneGeometry | undefined;
    if (!geom) return;
    const pos = geom.attributes.position;
    const t = clock.elapsedTime;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z =
        Math.sin(x * 0.18 + t * 1.1) * 0.12 +
        Math.cos(y * 0.14 + t * 0.8) * 0.1 +
        Math.sin((x + y) * 0.07 + t * 0.5) * 0.08;
      pos.setZ(i, z);
    }
    pos.needsUpdate = true;
    geom.computeVertexNormals();
  });

  return (
    <mesh ref={mesh} rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.05, 0]} geometry={geometry}>
      <meshStandardMaterial color="#1a6f86" roughness={0.28} metalness={0.15} transparent opacity={0.92} />
    </mesh>
  );
}
