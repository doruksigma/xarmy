"use client";

import { useEffect, useRef } from "react";

type Props = {
  className: string;
  title: string;
  describedBy: string;
};

const MOVEMENT_CODES = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "KeyQ",
  "KeyE",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Space",
  "ShiftLeft",
  "ShiftRight",
]);

function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || typeof el.closest !== "function") return false;
  const tag = el.tagName;
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag === "INPUT") {
    const type = (el as HTMLInputElement).type?.toLowerCase();
    return !["button", "submit", "reset", "checkbox", "radio", "range"].includes(type);
  }
  return !!el.closest('[contenteditable]:not([contenteditable="false"])');
}

function isMovementEvent(e: KeyboardEvent): boolean {
  if (MOVEMENT_CODES.has(e.code)) return true;
  if (/^[wasdqe]$/i.test(e.key) || e.key === " " || e.key === "Shift") return true;
  return e.key.startsWith("Arrow");
}

export default function BallfrontFrame({ className, title, describedBy }: Props) {
  const frameRef = useRef<HTMLIFrameElement>(null);

  const focusFrame = (force = false) => {
    const frame = frameRef.current;
    if (!frame) return;
    const active = document.activeElement;
    if (!force && active && active !== document.body && active !== document.documentElement && active !== frame) {
      return;
    }
    try {
      frame.focus({ preventScroll: true });
      frame.contentWindow?.focus();
    } catch {
      /* ignore focus errors */
    }
  };

  useEffect(() => {
    const timer = window.setTimeout(() => focusFrame(false), 350);

    const forward = (phase: "down" | "up") => (e: KeyboardEvent) => {
      const frame = frameRef.current;
      if (!frame?.contentWindow) return;
      if (document.activeElement === frame) return;
      if (phase === "down") {
        if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing || isEditable(e.target)) return;
      }
      if (!isMovementEvent(e)) return;
      if (phase === "down") {
        e.preventDefault();
        focusFrame(true);
      }
      frame.contentWindow.postMessage(
        {
          type: "ballfront:key",
          phase,
          code: e.code,
          key: e.key,
          keyCode: e.keyCode,
          repeat: e.repeat,
          timeStamp: e.timeStamp,
        },
        window.location.origin,
      );
    };

    const onDown = forward("down");
    const onUp = forward("up");
    window.addEventListener("keydown", onDown, true);
    window.addEventListener("keyup", onUp, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onDown, true);
      window.removeEventListener("keyup", onUp, true);
    };
  }, []);

  return (
    <iframe
      ref={frameRef}
      className={className}
      title={title}
      src="/ballfront/index.html"
      aria-describedby={describedBy}
      allow="autoplay; clipboard-write; fullscreen"
      allowFullScreen
      tabIndex={0}
      onLoad={() => focusFrame(false)}
    />
  );
}
