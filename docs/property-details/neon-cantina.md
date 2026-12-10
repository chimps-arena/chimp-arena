# Neon Cantina (core-nc4): details to keep

Source art: `astro-resources/materials/NFT Properties copy/Astroworld Core/Neon Cantina.jpg`
(1792 x 1008). NOT `public/properties/cantina.png`, which is a generic image for the
Cantina type and looks nothing like this property.

The 3D model (Meshy) gives the structure. Every text, logo and name below is added
in the game as an exact, sharp overlay, because Meshy turns lettering into
scrambled shapes and game textures are too small to read.

## Signs and text (exact spelling from the art)

| Where | Text |
| --- | --- |
| Main neon sign, pink | ORBITAL DRIFT |
| Under it, white | CANTINA · FOOD · FUEL · STORIES · ALL CREWS WELCOME |
| Panel top left | Chimp Arena crown logo + "CHIMP ARENA" |
| Right-hand panel, stacked | カンティーナ (pink) · مقهى الفضاء (cyan) · 酒吧 (pink) |
| Drinks board | RIM WHISKEY · ASTRO ALE · ZERO-G STOUT · SPICE RUM · ORBITAL GIN |
| Food board | DOCKBURGER · OKTAIL STEW · SPICE NOODLES · REPLICANT BREW · ASTRO JEAKY (spelled so in the art) |
| Hanging banner, magenta | crown logo, "CHIMP ARENA", "GOOD CREWS BETTER STORIES" |
| Poster, left wall | COLD FUEL (sticker-covered) |
| Two screens behind the bar | Chimp Arena crown logo |

## Named stools (front of the bar, left to right)

Austin · Smile · zee · Omah · davvycole (the art's handwriting could also read
"dawvycole"; the team spells it Davvycole)

Handwritten in black marker on dented silver barrel stools that sit on a short
metal frame with legs. Exactly five stools; no others are named.

## Look and light

- Pink/magenta and cyan neon tubes across the facade; amber pendant lamps under the sign.
- Bar counter edge lit pink; back shelves of bottles lit warm amber.
- Industrial pipes and scaffolding around the facade; metal flight-case crates as tables.

## The Story Room (added in the game, not in the art)

The art shows only the front of the bar. The game adds a back room behind it so
the building can be walked into; nothing from the art was changed or moved.

- Way in: the door in the left wall. Signs: "STORY ROOM" with an arrow under the
  COLD FUEL poster, and over the door.
- Crew wall: all 47 characters framed in roster order (same pictures as the
  bottle labels), plus one empty frame marked "YOU?".
- Three booths under the back windows, a jukebox, the motto "GOOD CREWS BETTER
  STORIES" in neon (the words on the art's banner).
- From behind, the building shows three lit windows and ORBITAL DRIFT in neon,
  in place of the blank wall and duplicate stools the 3D model had there.
- Storyteller inside: Soloman.
- Model cuts: `scripts/cut-boxes/neon-cantina-room.json`. Walls and camera:
  `components/astroworld/interiors.ts`.
