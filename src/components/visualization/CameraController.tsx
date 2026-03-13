import { useRef, useEffect, useCallback } from "react";
import { useThree, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import type { OrbitControls as OrbitControlsImpl } from "three-stdlib";

type CameraState = "idle" | "flying" | "user_control";

const FLY_DURATION = 2.0; // seconds
const IDLE_ORBIT_SPEED = 0.003; // radians per second (very slow)
const INACTIVITY_BEFORE_ORBIT_MS = 10000; // ms before auto-rotation starts
const WASD_SPEED = 6.5; // world units / second

// Pre-allocated vectors to avoid GC pressure in useFrame
const _offset = new THREE.Vector3();
const _yAxis = new THREE.Vector3(0, 1, 0);
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();

interface CameraControllerProps {
  flyTarget: [number, number, number] | null;
  nodeCount: number;
}

export default function CameraController({
  flyTarget,
  nodeCount,
}: CameraControllerProps) {
  const controlsRef = useRef<OrbitControlsImpl>(null);
  const stateRef = useRef<CameraState>("user_control");
  const flyProgressRef = useRef(0);
  const flyStartPos = useRef(new THREE.Vector3());
  const flyEndPos = useRef(new THREE.Vector3());
  const flyStartTarget = useRef(new THREE.Vector3());
  const flyEndTarget = useRef(new THREE.Vector3());
  const lastUserActivityRef = useRef(Date.now());
  const prevNodeCountRef = useRef(0);
  const pressedKeysRef = useRef<Set<string>>(new Set());
  const { camera } = useThree();

  const startFlyTo = useCallback(
    (target: [number, number, number]) => {
      stateRef.current = "flying";
      flyProgressRef.current = 0;

      flyStartPos.current.copy(camera.position);
      flyStartTarget.current.copy(
        controlsRef.current?.target ?? new THREE.Vector3()
      );

      // Position camera to look at target from above and slightly back
      flyEndTarget.current.set(target[0], target[1], target[2]);
      flyEndPos.current.set(
        target[0] + 3,
        target[1] + 8,
        target[2] + 12
      );
    },
    [camera]
  );

  // Trigger fly-to when new nodes appear (but don't interrupt user control)
  useEffect(() => {
    if (flyTarget && nodeCount > prevNodeCountRef.current) {
      if (stateRef.current !== "user_control") {
        startFlyTo(flyTarget);
      }
    }
    prevNodeCountRef.current = nodeCount;
  }, [flyTarget, nodeCount, startFlyTo]);

  const onUserStart = useCallback(() => {
    stateRef.current = "user_control";
    lastUserActivityRef.current = Date.now();
  }, []);

  const onUserEnd = useCallback(() => {
    stateRef.current = "user_control";
    lastUserActivityRef.current = Date.now();
  }, []);

  useEffect(() => {
    const isTypingTarget = (target: EventTarget | null) => {
      const el = target as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName?.toLowerCase();
      return (
        tag === "input" ||
        tag === "textarea" ||
        el.isContentEditable
      );
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (isTypingTarget(event.target)) return;
      const key = event.key.toLowerCase();
      if (["w", "a", "s", "d"].includes(key)) {
        pressedKeysRef.current.add(key);
        stateRef.current = "user_control";
        lastUserActivityRef.current = Date.now();
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const key = event.key.toLowerCase();
      if (["w", "a", "s", "d"].includes(key)) {
        pressedKeysRef.current.delete(key);
        if (pressedKeysRef.current.size === 0) {
          stateRef.current = "user_control";
          lastUserActivityRef.current = Date.now();
        }
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  useFrame((_, delta) => {
    if (!controlsRef.current) return;
    const controls = controlsRef.current;
    const keys = pressedKeysRef.current;

    if (keys.size > 0) {
      lastUserActivityRef.current = Date.now();
      _move.set(0, 0, 0);
      camera.getWorldDirection(_forward);
      _forward.y = 0;
      if (_forward.lengthSq() > 0) _forward.normalize();
      _right.crossVectors(_forward, _yAxis).normalize();

      if (keys.has("w")) _move.add(_forward);
      if (keys.has("s")) _move.sub(_forward);
      if (keys.has("d")) _move.add(_right);
      if (keys.has("a")) _move.sub(_right);

      if (_move.lengthSq() > 0) {
        _move.normalize().multiplyScalar(WASD_SPEED * delta);
        camera.position.add(_move);
        controls.target.add(_move);
        controls.update();
      }
      return;
    }

    if (stateRef.current === "flying") {
      flyProgressRef.current += delta / FLY_DURATION;
      const t = Math.min(1, flyProgressRef.current);
      // Smooth ease-in-out
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

      camera.position.lerpVectors(flyStartPos.current, flyEndPos.current, ease);
      controls.target.lerpVectors(
        flyStartTarget.current,
        flyEndTarget.current,
        ease
      );
      controls.update();

      if (t >= 1) {
        stateRef.current = "user_control";
        lastUserActivityRef.current = Date.now();
      }
    } else {
      const isInactive =
        Date.now() - lastUserActivityRef.current >= INACTIVITY_BEFORE_ORBIT_MS;
      if (!isInactive) return;
      stateRef.current = "idle";
      // Very slow auto-orbit after inactivity (no allocations — uses pre-allocated vectors)
      _offset.copy(camera.position).sub(controls.target);
      const angle = IDLE_ORBIT_SPEED * delta;
      _offset.applyAxisAngle(_yAxis, angle);
      camera.position.copy(controls.target).add(_offset);
      controls.update();
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      enableDamping
      dampingFactor={0.05}
      minDistance={3}
      maxDistance={50}
      onStart={onUserStart}
      onEnd={onUserEnd}
    />
  );
}
