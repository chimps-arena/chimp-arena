import { notFound } from "next/navigation";
import { CharacterPreview } from "../../../components/astroworld/character-preview";

// Dev-only: one character in every move the game plays, side by side, and the pets.
// For checking a model after scripts/meshy-animate.mjs and scripts/optimize-models.mjs.
export default async function CharacterPreviewPage({ searchParams }: { searchParams: Promise<{ id?: string; view?: string; pets?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const { id, view, pets } = await searchParams;
  return (
    <main>
      <CharacterPreview id={id ?? "rare-rambo"} view={view} pets={!!pets} />
    </main>
  );
}
