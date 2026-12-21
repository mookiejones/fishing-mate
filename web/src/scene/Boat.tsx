import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { DaemonState } from "../types";

function headingToRotation(headingDeg: number): number {
  return THREE.MathUtils.degToRad(-headingDeg);
}

export default function Boat({ state }: { state: DaemonState }) {
  const group = useRef<THREE.Group>(null);
  const motorHead = useRef<THREE.Group>(null);
  const prop = useRef<THREE.Mesh>(null);
  const pole = useRef<THREE.Group>(null);
  const hull = useMemo(() => {
    const shape = new THREE.Shape();
    shape.moveTo(0, 2.7);
    shape.quadraticCurveTo(1.05, 2.1, 1.05, 0.4);
    shape.lineTo(0.95, -2.4);
    shape.quadraticCurveTo(0.7, -2.85, 0, -2.9);
    shape.quadraticCurveTo(-0.7, -2.85, -0.95, -2.4);
    shape.lineTo(-1.05, 0.4);
    shape.quadraticCurveTo(-1.05, 2.1, 0, 2.7);
    const geom = new THREE.ExtrudeGeometry(shape, { depth: 0.38, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2 });
    geom.rotateX(-Math.PI / 2);
    geom.translate(0, 0.12, 0);
    return geom;
  }, []);

  useFrame((_, dt) => {
    if (!group.current) return;
    group.current.position.x = state.boat.x_m;
    group.current.position.z = -state.boat.y_m;
    group.current.rotation.y = headingToRotation(state.boat.heading_deg);
    if (motorHead.current) {
      const steer = state.motor.steering === 1 ? 0.45 : state.motor.steering === 2 ? -0.45 : 0;
      motorHead.current.rotation.y = THREE.MathUtils.lerp(motorHead.current.rotation.y, steer, 0.15);
    }
    if (prop.current && state.motor.prop_on) {
      prop.current.rotation.z += dt * (8 + state.motor.speed * 6);
    }
    if (pole.current) {
      pole.current.rotation.x = THREE.MathUtils.degToRad(state.power_pole.angle_deg);
    }
  });

  const deployed = state.motor.stow_state !== 1;

  return (
    <group ref={group}>
      <mesh geometry={hull} castShadow receiveShadow>
        <meshStandardMaterial color="#d9c7a3" roughness={0.55} />
      </mesh>
      <mesh position={[0, 0.42, 0.2]} castShadow>
        <boxGeometry args={[1.5, 0.08, 3.6]} />
        <meshStandardMaterial color="#cbb892" />
      </mesh>
      <mesh position={[0, 0.85, -0.15]} castShadow>
        <boxGeometry args={[0.7, 0.7, 0.55]} />
        <meshStandardMaterial color="#1f3b4d" />
      </mesh>
      <mesh position={[0, 1.28, -0.15]}>
        <boxGeometry args={[0.78, 0.08, 0.62]} />
        <meshStandardMaterial color="#0e2230" />
      </mesh>
      <mesh position={[0, 0.55, -2.15]} castShadow>
        <boxGeometry args={[1.7, 0.08, 1.1]} />
        <meshStandardMaterial color="#b7a27c" />
      </mesh>
      <mesh position={[0, 0.72, 2.55]} rotation={[deployed ? 0.15 : 1.2, 0, 0]}>
        <cylinderGeometry args={[0.045, 0.045, deployed ? 1.35 : 0.7, 10]} />
        <meshStandardMaterial color="#222" />
      </mesh>
      <group ref={motorHead} position={[0, deployed ? 0.18 : 0.85, 2.55]}>
        <mesh>
          <boxGeometry args={[0.28, 0.18, 0.42]} />
          <meshStandardMaterial color="#11181f" />
        </mesh>
        <mesh ref={prop} position={[0, -0.08, 0.28]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.16, 0.16, 0.04, 12]} />
          <meshStandardMaterial color="#8aa0ad" metalness={0.6} roughness={0.3} />
        </mesh>
      </group>
      <mesh position={[0.15, 0.7, -2.55]} castShadow>
        <boxGeometry args={[0.55, 0.7, 0.7]} />
        <meshStandardMaterial color="#2b2f33" />
      </mesh>
      <group position={[-0.95, 0.62, -2.35]}>
        <mesh>
          <boxGeometry args={[0.18, 0.12, 0.28]} />
          <meshStandardMaterial color="#444" />
        </mesh>
        <group ref={pole} position={[0, 0, 0]}>
          <mesh position={[0, -0.7, 0]}>
            <cylinderGeometry args={[0.035, 0.03, 1.5, 10]} />
            <meshStandardMaterial color="#1a1a1a" />
          </mesh>
        </group>
      </group>
      <arrowHelper args={[new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1.6, 0), 2.4, 0xffd166]} />
    </group>
  );
}
