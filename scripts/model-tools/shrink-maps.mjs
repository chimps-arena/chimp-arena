// Shrinks a model's normal / roughness / occlusion maps to 1024 px WebP (the colour map is left alone).
// Cuts download size with no visible loss. Usage: node scripts/model-tools/shrink-maps.mjs in.glb out.glb
import { createRequire } from "node:module";
const req = createRequire(import.meta.url);
const sharp = req("sharp");
const { NodeIO } = req("@gltf-transform/core");
const { ALL_EXTENSIONS } = req("@gltf-transform/extensions");
const { MeshoptEncoder, MeshoptDecoder } = req("meshoptimizer");
await MeshoptEncoder.ready; await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ "meshopt.encoder": MeshoptEncoder, "meshopt.decoder": MeshoptDecoder });
const [inp, out] = process.argv.slice(2);
const doc = await io.read(inp);
for (const m of doc.getRoot().listMaterials()) {
  for (const t of [m.getNormalTexture(), m.getMetallicRoughnessTexture(), m.getOcclusionTexture()]) {
    if (!t || t.__done) continue; t.__done = true;
    const img = await sharp(Buffer.from(t.getImage())).resize(1024, 1024).webp({ quality: 85 }).toBuffer();
    t.setImage(new Uint8Array(img)).setMimeType("image/webp");
  }
  console.log("base:", m.getBaseColorTexture()?.getSize(), "normal:", !!m.getNormalTexture(), "mr:", !!m.getMetallicRoughnessTexture());
}
await io.write(out, doc);
