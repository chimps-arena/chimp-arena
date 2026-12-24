/**
 * How the rifle feels in the hands: recoil that builds through a burst and
 * settles back, and a short camera shake when you fire or get hit.
 *
 * One local player per tab, so this is module state, like the audio and
 * effects buses. Nothing here decides hits: the server does that. This only
 * moves the local player's own view.
 */
import type * as THREE from "three";

/** 0..1: how hot the current burst is. Each shot adds, time takes away. */
let heat = 0;
/** Pitch still to give back as the muzzle settles, radians. */
let owed = 0;
/** Seconds since the last shot. */
let sinceShot = 10;
/** 0..1 camera shake; shown squared, so small hits barely register. */
let trauma = 0;
let shakeT = 0;
/** Which way the sideways drift is pulling in this burst. */
let drift = 1;

const HEAT_PER_SHOT = 0.14;
const HEAT_COOL_PER_S = 1.6;
/** Share of each kick that comes back on its own once you stop firing. */
const RETURN = 0.72;

export const gunFeel = {
  /** The local player fired: returns how far the aim kicks (radians). */
  fire(aiming: boolean, crouch: boolean): { pitch: number; yaw: number } {
    if (sinceShot > 0.4) drift = Math.random() < 0.5 ? -1 : 1;
    sinceShot = 0;
    const steady = (aiming ? 0.55 : 1) * (crouch ? 0.75 : 1);
    // The first rounds of a burst are tight; it climbs as you hold the trigger.
    const pitch = (0.009 + 0.012 * heat) * steady;
    const yaw = ((Math.random() - 0.5) * 0.007 + drift * 0.004 * heat) * steady;
    heat = Math.min(1, heat + HEAT_PER_SHOT);
    owed += pitch * RETURN;
    trauma = Math.min(0.55, trauma + (aiming ? 0.16 : 0.24));
    return { pitch, yaw };
  },

  /** Every frame: returns the pitch to take back off the aim as the rifle settles. */
  settle(dt: number): number {
    sinceShot += dt;
    heat = Math.max(0, heat - HEAT_COOL_PER_S * dt);
    // Hold the climb while the trigger is down; ease back once it's released.
    if (sinceShot < 0.14 || owed <= 0) return 0;
    const back = owed * (1 - Math.exp(-9 * dt));
    owed -= back;
    if (owed < 1e-5) owed = 0;
    return back;
  },

  /** The local player was hit. */
  hurt() {
    trauma = Math.min(1, trauma + 0.6);
  },

  /** Respawn, zone change: start clean. */
  reset() {
    heat = owed = trauma = 0;
    sinceShot = 10;
  },

  /** Call right after the camera has been aimed for this frame. */
  shake(camera: THREE.Camera, dt: number) {
    if (trauma <= 0) return;
    trauma = Math.max(0, trauma - 2.6 * dt);
    shakeT += dt;
    const k = trauma * trauma;
    // Three out-of-step sines read as noise at this size and cost nothing.
    camera.rotateZ(Math.sin(shakeT * 83) * 0.011 * k);
    camera.rotateX(Math.sin(shakeT * 67 + 1.3) * 0.008 * k);
    camera.rotateY(Math.sin(shakeT * 59 + 2.1) * 0.006 * k);
  },
};
