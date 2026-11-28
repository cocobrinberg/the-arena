"use client";

import { useEffect, useRef } from "react";

type Scene3D = { resize(w: number, h: number): void; dispose(): void };

// A canvas that hosts a three.js scene: builds it once, keeps it sized, and
// calls frame() every animation frame with the latest props.
export function ThreeCanvas<S extends Scene3D>({
  make, frame, className = "",
}: { make: (c: HTMLCanvasElement) => S; frame: (s: S) => void; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const frameRef = useRef(frame);
  const makeRef = useRef(make);
  useEffect(() => {
    frameRef.current = frame;
  });
  useEffect(() => {
    const cv = ref.current!;
    const scene = makeRef.current(cv);
    const fit = () => {
      const r = cv.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      scene.resize(Math.max(1, Math.round(r.width * dpr)), Math.max(1, Math.round(r.height * dpr)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(cv);
    let raf = 0;
    const loop = () => {
      frameRef.current(scene);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      scene.dispose();
    };
  }, []);
  return <canvas ref={ref} className={`block w-full h-full ${className}`} />;
}
