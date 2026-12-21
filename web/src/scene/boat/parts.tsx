import { useMemo } from "react";
import * as THREE from "three";

type Vec3 = [number, number, number];

const UP = new THREE.Vector3(0, 1, 0);

/** Pose a unit-height Y-axis cylinder so it spans points a -> b. */
export function segmentPose(a: THREE.Vector3, b: THREE.Vector3, target: THREE.Object3D) {
  const dir = b.clone().sub(a);
  const len = dir.length();
  target.position.copy(a).addScaledVector(dir, 0.5);
  target.quaternion.setFromUnitVectors(UP, dir.normalize());
  target.scale.set(1, Math.max(len, 1e-4), 1);
}

/** Static tube between two points (legs, braces, rails). */
export function Tube({
  from,
  to,
  radius,
  material,
  segments = 12,
  castShadow = true,
}: {
  from: Vec3;
  to: Vec3;
  radius: number;
  material: THREE.Material;
  segments?: number;
  castShadow?: boolean;
}) {
  const transform = useMemo(() => {
    const obj = new THREE.Object3D();
    segmentPose(new THREE.Vector3(...from), new THREE.Vector3(...to), obj);
    return obj;
  }, [from, to]);
  return (
    <mesh
      position={transform.position}
      quaternion={transform.quaternion}
      scale={transform.scale}
      material={material}
      castShadow={castShadow}
    >
      <cylinderGeometry args={[radius, radius, 1, segments]} />
    </mesh>
  );
}

/** Smooth tube following a polyline (grab rails, cables). */
export function PathTube({
  points,
  radius,
  material,
  closed = false,
  tubularSegments = 64,
}: {
  points: Vec3[];
  radius: number;
  material: THREE.Material;
  closed?: boolean;
  tubularSegments?: number;
}) {
  const geom = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, "centripetal");
    return new THREE.TubeGeometry(curve, tubularSegments, radius, 10, closed);
  }, [points, radius, closed, tubularSegments]);
  return <mesh geometry={geom} material={material} castShadow />;
}
