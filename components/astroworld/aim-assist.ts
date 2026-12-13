/**
 * Aim assist for touch players.
 *
 * A thumb on glass is far less precise than a mouse, so every phone shooter
 * helps a little. Two gentle things, only while the touch controls are in use:
 *
 *  - Slow-down: when the crosshair is close to another player, the view turns
 *    slower, so it is easier to stop on them instead of sweeping past.
 *  - Pull: when FIRE is pressed with the crosshair almost on a player, the shot
 *    is aimed at their chest instead of exactly where the crosshair points.
 *
 * It never turns the camera for you and never shoots for you. The server still
 * decides every hit from the shot it is sent (walls and range apply as always),
 * and mouse players get none of this.
 *
 * The numbers are angles in radians between the crosshair and the target
 * (0.045 is about 2.5 degrees). Set `on` to false to switch it all off.
 */
import * as THREE from "three";

export const AIM_ASSIST = {
  on: true,
  /** Inside this angle the view turns slower. */
  slowCone: 0.09,
  /** How much slower (multiplier on the turn speed). */
  slow: 0.55,
  /** Inside this angle a shot is pulled onto the target. */
  pullCone: 0.045,
};

export interface AssistTarget {
  /** Angle between the crosshair and the target, in radians. */
  angle: number;
  /** The point shots are pulled to (the chest). */
  point: THREE.Vector3;
}

const toTarget = new THREE.Vector3();

/**
 * The target nearest the crosshair, or null if none is in front of the camera
 * and in range. `minDist` skips anything between the camera and the player's
 * own body (third-person camera sits behind you).
 */
export function nearestToCrosshair(
  camPos: THREE.Vector3,
  camDir: THREE.Vector3,
  targets: Iterable<{ x: number; y: number; z: number }>,
  minDist: number,
  maxDist: number,
): AssistTarget | null {
  let best: AssistTarget | null = null;
  for (const t of targets) {
    toTarget.set(t.x - camPos.x, t.y - camPos.y, t.z - camPos.z);
    const dist = toTarget.length();
    if (dist < minDist || dist > maxDist) continue;
    const cos = toTarget.dot(camDir) / dist;
    if (cos <= 0) continue;
    const angle = Math.acos(Math.min(1, cos));
    if (!best || angle < best.angle) best = { angle, point: new THREE.Vector3(t.x, t.y, t.z) };
  }
  return best;
}
