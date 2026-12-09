// Prints where a property's lot sits in the world (position and rotation), for placing NPCs and props.
// Usage: npx tsx scripts/model-tools/where.ts <world.json> <property-id>
// world.json is a saved copy of the game server's property list: { "properties": [...] }.
import { readFileSync } from "node:fs";
import { layoutProperties } from "../../shared/src/world-layout";
const d = JSON.parse(readFileSync(process.argv[2], "utf8"));
const m = layoutProperties(d.properties);
console.log(d.properties.length, JSON.stringify(m.get(process.argv[3] ?? "belt-fb")));
