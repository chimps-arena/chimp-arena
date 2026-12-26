# Brand assets

Drop the source files here with these exact names — the app references them.

| File | What | Source |
| --- | --- | --- |
| `chimp-logo.png` | The circular CHIMP badge (astronaut chimp, amber ring). 1024×1024, **transparent background preferred** (the version with a black square limits reuse). | founders, 2026-09 |
| `chimp-logo-512.png` | 512×512 down-scale — token / DEX / CoinGecko listing icon. Generate with `scripts/process-art.mjs`. | derived |

Used by: `app/logo` and the NFT metadata routes (`app/nft`). It is the token's badge, not the site's mark: no page of the site shows it as decoration.

The site's own mark is the crown (`CrownMark` in `components/glyphs.tsx`, drawn in code until the official logo file arrives). The daily "Welcome back" popup, the browser tab icon, the picture a shared link shows and a player's share card (`lib/pilot-card-image.tsx`) use it too; `scripts/make-share-art.mjs` draws the icon, the picture and the card's art.
