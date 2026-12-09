# Moving the project to a new PC

Git carries the code. It does not carry secrets, raw art, or work that was never pushed.
Do the steps in order; the old PC stays untouched until the new one runs the game.

## 1. On the old PC, before anything else

1. Push every branch that has commits only on this machine. Check with:
   ```
   git for-each-ref --format="%(refname:short)" refs/heads | % { $n = git rev-list --count $_ --not --remotes; if ($n -ne 0) { "$_ : $n unpushed" } }
   ```
2. Commit or copy any uncommitted files (`git status` in each worktree).
3. Copy these to a USB drive or a private cloud folder. Never send them through git, chat or email:

   | What | Where it is | Why |
   |---|---|---|
   | `.env.local` (website worktree) | `chimp-arena\.env.local` | site keys |
   | `.env.local` (game worktree) | `aw\.env.local` | site keys + `MESHY_API_KEY` |
   | NFT source art | `%USERPROFILE%\astro-resources` (about 3.3 GB) | the reference pictures every landmark is built from |
   | Property and chimp art used by the upload scripts | `chimp-arena\scripts\property-art`, `chimp-arena\scripts\chimp-art` (about 300 MB, ignored by git) | re-uploads and thumbnails |
   | Raw Meshy downloads | `OneDrive\Desktop\MATERIALS` (about 4.7 GB) | syncs by itself once OneDrive is signed in |
   | Claude Code memory and history | `%USERPROFILE%\.claude\projects\c--Users-<you>-chimp-arena` | so sessions keep their notes |

## 2. On the new PC: install

- Git for Windows
- Node.js 24 (the old PC runs v24.20, npm 11)
- VS Code and Claude Code
- Meshy desktop app (optional; the API script does not need it)
- Latest graphics driver, and turn on hardware acceleration in the browser

## 3. Get the code

```
cd %USERPROFILE%
git clone https://github.com/chimps-arena/chimp-arena.git
cd chimp-arena
git worktree add ..\aw feat/astroworld
```

`chimp-arena` is the website; `aw` is the 3D game (branch `feat/astroworld`).

Keep the same folder names. If the Windows user name is the same, the paths are identical
and the Claude memory folder drops in as is. If the user name differs, rename the copied
memory folder to match: `c--Users-<new name>-chimp-arena`.

## 4. Put the private files back

- `.env.local` into `chimp-arena\` and into `aw\`
- `astro-resources` into `%USERPROFILE%\`
- `scripts\property-art` and `scripts\chimp-art` into `chimp-arena\scripts\`
- the Claude folder into `%USERPROFILE%\.claude\projects\`
- sign in to OneDrive and let `Desktop\MATERIALS` sync

## 5. Install and run

In `aw` (and again in `chimp-arena` when working on the website):

```
npm install
npm run server:dev      # game server, port 2567
npx next dev -p 3000    # the site and the game
```

Open http://localhost:3000/astroworld.

## 6. Check it worked

- The game loads and the six Core landmarks show their real models, not grey blocks.
- Graphics menu: set High, then read the frame rate with
  `node scripts/astroworld-snapshot.mjs <url> <outDir> "wait:60000,fps:5000"`.
- `node --env-file=.env.local scripts/meshy-build.mjs` no longer says `MESHY_API_KEY missing`.
- `npx tsc --noEmit -p .` finishes with no errors.

## Tools for building a landmark

- `scripts/meshy-build.mjs`: concept picture, then the 3D model, from a property's NFT art
- `scripts/cut-model-boxes.mjs` with `scripts/cut-boxes/*.json`: removes broken parts of a model
- `scripts/model-tools/`: measuring helpers (`depth.mjs`, `probe-box.js`, `where.ts`,
  `shrink-maps.mjs`, `nan-scan.js`); each file starts with how to use it
- `scripts/astroworld-snapshot.mjs`: screenshots and frame-rate readings
- `docs/property-details/`: the detail checklist for each landmark
