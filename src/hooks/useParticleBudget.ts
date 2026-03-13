"use client";

import { useRef } from "react";
import { useFrame } from "@react-three/fiber";

export interface ParticleBudget {
  /** Max synaptic particles across all connections */
  synaptic: number;
  /** Ambient background particle count */
  ambient: number;
  /** Whether to render dendrites at all */
  dendrites: boolean;
  /** Particles per impulse burst */
  burstSize: number;
  /** Particles per periodic impulse */
  periodicSize: number;
}

const BASE_SYNAPTIC = 12000;
const BASE_AMBIENT = 8000;
const BASE_BURST = 100;
const BASE_PERIODIC = 40;

const FPS_SAMPLES = 60;
const LOW_FPS_THRESHOLD = 50;

export function useParticleBudget(
  nodeCount: number,
  edgeCount: number,
  performanceMode: boolean
): ParticleBudget {
  const fpsBuffer = useRef<number[]>([]);
  const budgetRef = useRef<ParticleBudget>({
    synaptic: performanceMode ? BASE_SYNAPTIC * 0.6 : BASE_SYNAPTIC,
    ambient: performanceMode ? BASE_AMBIENT * 0.6 : BASE_AMBIENT,
    dendrites: !performanceMode,
    burstSize: performanceMode ? BASE_BURST * 0.6 : BASE_BURST,
    periodicSize: performanceMode ? BASE_PERIODIC * 0.6 : BASE_PERIODIC,
  });

  useFrame((_, delta) => {
    if (delta <= 0) return;
    const fps = 1 / delta;
    const buf = fpsBuffer.current;
    buf.push(fps);
    if (buf.length > FPS_SAMPLES) buf.shift();

    // Only adjust every 30 frames
    if (buf.length % 30 !== 0) return;

    const avgFps = buf.reduce((a, b) => a + b, 0) / buf.length;
    const base = performanceMode ? 0.6 : 1.0;

    let scale = base;

    // FPS-based scaling
    if (avgFps < LOW_FPS_THRESHOLD) {
      scale *= 0.7;
    }

    // Node count scaling
    if (nodeCount > 200) {
      scale *= 0.4;
    } else if (nodeCount > 100) {
      scale *= 0.6;
    }

    budgetRef.current = {
      synaptic: Math.round(BASE_SYNAPTIC * scale),
      ambient: Math.round(BASE_AMBIENT * scale),
      dendrites: scale > 0.4,
      burstSize: Math.round(BASE_BURST * scale),
      periodicSize: Math.round(BASE_PERIODIC * scale),
    };
  });

  return budgetRef.current;
}
