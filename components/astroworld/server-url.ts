/**
 * Game server: env override, else the Fly.io deployment in production builds, else local dev.
 * In its own small file so the page can open a connection to it (app/astroworld/astroworld-client.tsx)
 * while the game itself is still downloading.
 */
export const SERVER_URL =
  process.env.NEXT_PUBLIC_HUB_SERVER_URL ??
  (process.env.NODE_ENV === "production" ? "https://astrochimpz-world.fly.dev" : "http://localhost:2567");

/**
 * Keep the way to the game server open while the player is at the start screen.
 *
 * Joining is two requests: the browser's own permission check, sent without
 * cookies, then the join itself, sent with them. Browsers keep separate
 * connections for the two kinds, and each new connection costs three round
 * trips before it carries anything: a second or more each for a player far
 * from the server, all of it spent after they pressed "Fight now". So both
 * connections are opened here, ahead of time, and touched now and then so
 * nothing closes them for being idle. Measured from a connection with a third
 * of a second each way: the join's two requests took 0.8 s instead of 3 to 5.
 * (The game's own socket, opened after them, cannot be prepared this way.)
 * Returns the way to stop.
 */
export function keepServerWarm(): () => void {
  const touch = () => {
    if (document.visibilityState !== "visible") return;
    for (const credentials of ["include", "omit"] as const) {
      void fetch(`${SERVER_URL}/health`, { mode: "no-cors", credentials, cache: "no-store" }).catch(() => {});
    }
  };
  touch();
  const timer = setInterval(touch, 20_000);
  return () => clearInterval(timer);
}
