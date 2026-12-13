"use client";

/**
 * Is the player using a touch screen or a mouse right now?
 *
 * Starts from what the device says about itself (a phone or tablet reports a
 * "coarse" pointer), then follows what the player actually does: the first
 * finger on the glass switches the touch controls on, a real mouse click
 * switches them off. That covers touch-screen laptops and tablets with a mouse.
 */
import { useSyncExternalStore } from "react";

let touch = false;
let started = false;
const subs = new Set<() => void>();

function set(next: boolean) {
  if (touch === next) return;
  touch = next;
  subs.forEach((cb) => cb());
}

function start() {
  if (started || typeof window === "undefined") return;
  started = true;
  touch = window.matchMedia("(pointer: coarse)").matches;
  window.addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType === "touch") set(true);
      else if (e.pointerType === "mouse") set(false);
    },
    { capture: true, passive: true },
  );
}

export const inputMode = {
  get: () => {
    start();
    return touch;
  },
  getServer: () => false,
  subscribe: (cb: () => void) => {
    start();
    subs.add(cb);
    return () => {
      subs.delete(cb);
    };
  },
};

/** True while the player is on touch controls. */
export function useTouchMode(): boolean {
  return useSyncExternalStore(inputMode.subscribe, inputMode.get, inputMode.getServer);
}
