"use client";

/**
 * VenomButton - a black liquid-metal button. Slime tendrils hunt the cursor and grab it;
 * a click floods the whole viewport with ooze, the next click makes it recede.
 * One file, WebGL2 + React only (react / react-dom 18+), no other packages, no CSS file.
 * Styles are injected once on mount; SSR-safe; static black fallback without WebGL2 or
 * with prefers-reduced-motion; no hunting on touch screens.
 * Props: children (label), onClick, className, style, captureRadius, senseRadius, maxTendrils,
 * holdRadius, flood, onFloodChange, zIndex, debug.
 * Text inversion while flooded: put `relative z-[N] text-white mix-blend-difference` on any text,
 * with N above `zIndex` (default 1) and no ancestor that creates a stacking context.
 */

import { useEffect, useInsertionEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent, ReactNode } from "react";
import type { VenomEngine } from "./venom-engine";
import { createPortal } from "react-dom";

export interface VenomButtonProps {
  /** Button label (the only text; there is no default). Drawn white with `mix-blend-mode: difference`: dark on light backgrounds, white over the slime. */
  href: string;
  children?: ReactNode;
  /** Click handler. Runs on every click, in addition to the flood toggle. */
  onClick?: (e: ReactMouseEvent<HTMLAnchorElement>) => void;
  /** Extra class names for the <button>. Built-in size is 240x64; override it with `style`. */
  className?: string;
  /** Inline styles for the <button>; they win over the built-in ones. */
  style?: CSSProperties;
  /** Distance in px from the button edge at which the slime grabs the cursor. @default 100 */
  captureRadius?: number;
  /** Distance in px from the button edge at which tendrils start hunting the cursor. @default 320 */
  senseRadius?: number;
  /** Maximum number of tendrils alive at once. @default 7 */
  maxTendrils?: number;
  /** Distance in px at which a captured cursor is let go (hysteresis, at least captureRadius + 40). @default 420 */
  holdRadius?: number;
  /** Click floods the viewport with slime and the next click recedes. When false a click only ripples the body. @default true */
  flood?: boolean;
  /** Called when the flood state changes. Not called for the initial "idle". Also called in the static fallback ("flooded" / "idle"). */
  onFloodChange?: (state: "idle" | "flooding" | "flooded" | "receding") => void;
  /** z-index of the fixed full-viewport canvas layer (the label sits at zIndex + 1). Text that should invert over the slime needs a z-index above this. @default 1 */
  zIndex?: number;
  /** Shows the debug overlay (capture / sense circles + live stats) and exposes `window.__venom`. `?debug=1` in the URL does the same. @default false */
  debug?: boolean;
}

const mq = (q: string) => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(q).matches;

const STYLE_ID = "venom-button-styles";
function injectStyles() {
  if (typeof document === "undefined" || document.getElementById(STYLE_ID)) return;
  const el = document.createElement("style");
  el.id = STYLE_ID;
  el.textContent = STYLES;
  document.head.appendChild(el);
}

export function VenomButton({
  href, children, onClick, className, style,
  captureRadius = 100, senseRadius = 320, maxTendrils = 7, holdRadius = 420,
  flood = true, onFloodChange, zIndex = 1, debug = false,
}: VenomButtonProps) {
  const btnRef = useRef<HTMLAnchorElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const engRef = useRef<VenomEngine | null>(null);
  const floodCbRef = useRef(onFloodChange);
  const zRef = useRef(zIndex);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [fallback, setFallback] = useState(true);

  useInsertionEffect(injectStyles, []);
  useEffect(() => { floodCbRef.current = onFloodChange; zRef.current = zIndex; });
  useEffect(() => { setHost(btnRef.current?.closest<HTMLElement>(".page") ?? document.body); }, []);

  useEffect(() => {
    const layer = layerRef.current, btn = btnRef.current;
    if (!host || !layer || !btn) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let active = false;
    let generation = 0;
    let release: (() => void) | undefined;

    const sync = () => {
      const shouldRun = visible && !document.hidden && !motion.matches;
      if (shouldRun === active) return;
      active = shouldRun;
      const token = ++generation;
      if (!active) {
        release?.();
        release = undefined;
        setFallback(true);
        return;
      }
      // The static email link remains usable while the renderer loads.
      void import("./venom-engine").then(({ VenomEngine, mountDebugOverlay }) => {
        if (token !== generation) return;
        const canvas = document.createElement("canvas");
        layer.appendChild(canvas);
        const eng = VenomEngine.create(canvas, btn, {
          captureRadius, senseRadius, maxTendrils,
          holdRadius: Math.max(holdRadius, captureRadius + 40),
          coarse: mq("(pointer: coarse)"), debug,
          onFloodChange: (state) => floodCbRef.current?.(state),
        });
        if (!eng) { canvas.remove(); return; }
        engRef.current = eng;
        setFallback(false);
        const removeDebug = debug ? mountDebugOverlay(btn, eng, captureRadius, senseRadius, zRef.current) : undefined;
        release = () => {
          removeDebug?.();
          eng.destroy();
          canvas.remove();
          engRef.current = null;
        };
      }).catch(() => { if (token === generation) setFallback(true); });
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      sync();
    });
    observer.observe(btn);
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    return () => {
      ++generation;
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
      release?.();
    };
  }, [host, captureRadius, senseRadius, maxTendrils, holdRadius, debug]);

  const handleClick = (e: ReactMouseEvent<HTMLAnchorElement>) => {
    const eng = engRef.current;
    if (eng) eng.click(e.detail ? e.clientX : undefined, e.detail ? e.clientY : undefined, flood);
    else if (flood && veilRef.current) onFloodChange?.(veilRef.current.toggleAttribute("data-on") ? "flooded" : "idle");
    onClick?.(e);
  };
  const handlePointerDown = (e: ReactPointerEvent<HTMLAnchorElement>) => {
    if (e.pointerType === "touch") engRef.current?.splash(e.clientX, e.clientY);
  };

  return (
    <>
      <a
        ref={btnRef}
        href={href}
        className={"venom-btn" + (className ? " " + className : "")}
        data-fallback={fallback ? "" : undefined}
        style={{ "--venom-z": zIndex, ...style } as CSSProperties}
        onClick={handleClick}
        onPointerDown={handlePointerDown}
      >
        <span className="venom-label">{children}</span>
      </a>
      {host && createPortal(
        <div className="venom-layer" ref={layerRef} aria-hidden="true" style={{ zIndex }}>
          {fallback && <div className="venom-veil" ref={veilRef} />}
        </div>,
        host,
      )}
    </>
  );
}

export default VenomButton;

// ================================================================== internals (do not edit below)

const STYLES = `
/* canvas layer: fixed, whole viewport, below the label (z-index is set inline from the zIndex prop) */
.venom-layer { position: fixed; inset: 0; pointer-events: none; }
.venom-layer canvas { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }

/* the real button: transparent, the slime is drawn by the canvas; no z-index, so it creates no stacking context */
.venom-btn {
  position: relative;
  width: 240px; height: 64px; margin: 0; padding: 0;
  border: 0; border-radius: 18px;
  background: transparent; color: #fff;
  font: 600 18px/1 system-ui, -apple-system, 'Segoe UI', sans-serif;
  letter-spacing: 0.08em;
  cursor: pointer; outline: none;
  -webkit-tap-highlight-color: transparent;
}
/* all text sits above the canvas: white + difference = white over the slime, dark over a light page */
.venom-label {
  position: relative; z-index: calc(var(--venom-z, 1) + 1);
  color: #fff; mix-blend-mode: difference;
  pointer-events: none; user-select: none;
}
.venom-btn:focus-visible::after {
  content: ''; position: absolute; inset: -7px; border-radius: 25px;
  border: 2px solid #fff; mix-blend-mode: difference; z-index: calc(var(--venom-z, 1) + 1); pointer-events: none;
}

/* fallback (no WebGL2 / reduced motion): a plain glossy black button */
.venom-btn[data-fallback] {
  background:
    radial-gradient(120% 90% at 22% 8%, rgba(207, 227, 255, 0.30) 0%, rgba(207, 227, 255, 0) 46%),
    linear-gradient(180deg, #14141a 0%, #050507 55%, #0b0b10 100%);
  box-shadow:
    inset 0 1px 1px rgba(207, 227, 255, 0.45),
    inset 0 -2px 4px rgba(0, 0, 0, 0.6),
    0 5px 12px rgba(0, 0, 0, 0.22);
}
.venom-veil { position: absolute; inset: 0; background: #050507; opacity: 0; transition: opacity 0.4s ease; }
.venom-veil[data-on] { opacity: 1; }

/* the system cursor is hidden on html, body and button while the slime cursor is drawn */
html.venom-nocursor,
html.venom-nocursor body,
html.venom-nocursor button,
html.venom-nocursor * { cursor: none !important; }

/* debug overlay */
.venom-debug { position: fixed; inset: 0; pointer-events: none; }
.venom-debug-ring { position: absolute; border: 1px dashed #fff; mix-blend-mode: difference; box-sizing: border-box; }
.venom-debug-text {
  position: absolute; left: 12px; top: 10px; color: #fff; mix-blend-mode: difference;
  font: 12px/1.3 ui-monospace, Menlo, monospace;
}
`;

