// Saves a finished Meshy result to disk over a connection that may break or go silent.
//
// The bytes go to "<file>.part" as they arrive. After a break the next try asks only for what is
// missing (a Range request), so a 60 MB body is not started over each time. A connection that
// sends nothing for a minute counts as broken. Downloading a result is free, so it may be tried
// as often as it takes; the file gets its real name only when all of it is there.
import { createWriteStream, existsSync, statSync, renameSync, rmSync } from "node:fs";

const QUIET_MS = 60_000;

/** one try: appends to `part` from byte `have` on; returns how many bytes the whole file has */
async function fetchInto(url, part, have, say) {
  const stop = new AbortController();
  let quiet = setTimeout(() => stop.abort(new Error("no data for a minute")), QUIET_MS);
  const awake = () => {
    clearTimeout(quiet);
    quiet = setTimeout(() => stop.abort(new Error("no data for a minute")), QUIET_MS);
  };
  try {
    // "identity": the byte counts below are of the file itself, not of a zipped copy of it
    const res = await fetch(url, { headers: { "accept-encoding": "identity", ...(have ? { range: `bytes=${have}-` } : {}) }, signal: stop.signal });
    if (res.status === 416) return -1; // nothing left to send from there: the part is no good, start over
    if (!res.ok) throw Object.assign(new Error(`download -> ${res.status}`), { fatal: res.status === 403 || res.status === 404 });
    const partial = res.status === 206;
    if (have && !partial) have = 0; // the server sent all of it again
    const total = partial
      ? Number(/\/(\d+)$/.exec(res.headers.get("content-range") ?? "")?.[1] ?? NaN)
      : Number(res.headers.get("content-length") ?? NaN);
    const out = createWriteStream(part, { flags: have ? "a" : "w" });
    let got = have, told = Date.now();
    try {
      for await (const chunk of res.body) {
        awake();
        if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
        got += chunk.length;
        if (say && Date.now() - told > 30_000) {
          told = Date.now();
          say(`  downloading: ${(got / 1e6).toFixed(1)}${total ? ` of ${(total / 1e6).toFixed(1)}` : ""} MB`);
        }
      }
    } finally {
      await new Promise((r) => out.end(r));
    }
    if (total && got < total) throw new Error(`stopped at ${got} of ${total} bytes`);
    return got;
  } finally {
    clearTimeout(quiet);
  }
}

/**
 * Downloads `url` to `file`. Tries up to `tries` times in a row without any new bytes; a try that
 * brought bytes starts the count again. A link that has run out (403/404) is given up at once: ask
 * Meshy for the task again, it hands out a fresh link.
 */
export async function download(url, file, { tries = 8, say = console.log } = {}) {
  const part = `${file}.part`;
  for (let empty = 0; ; ) {
    const have = existsSync(part) ? statSync(part).size : 0;
    try {
      const size = await fetchInto(url, part, have, say);
      if (size < 0) {
        rmSync(part, { force: true });
        continue;
      }
      renameSync(part, file);
      return size;
    } catch (e) {
      const now = existsSync(part) ? statSync(part).size : 0;
      empty = now > have ? 0 : empty + 1;
      if (e.fatal || empty >= tries) throw e;
      say(`  download broke off at ${(now / 1e6).toFixed(1)} MB (${e.cause?.code ?? e.code ?? e.message}), going on from there...`);
      await new Promise((r) => setTimeout(r, 3000 * Math.max(1, empty)));
    }
  }
}
