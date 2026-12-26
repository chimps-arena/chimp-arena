import { getPilotCard } from "@/lib/pilot-card";
import { pilotCardImage } from "@/lib/pilot-card-image";

export const runtime = "nodejs";

/**
 * GET /api/card/<code>?m=<missionSlug> -> 1200x630 PNG
 *
 * A player's share card (devlog #30): the link preview on X and Telegram
 * for /p/<code>, and the "Save image" download. Every number comes from
 * lib/pilot-card (our DB), never from the URL. lib/pilot-card-image draws it.
 */
export async function GET(req: Request, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const card = await getPilotCard(code, new URL(req.url).searchParams.get("m"));
  if (!card) return new Response("not found", { status: 404 });
  return pilotCardImage(card);
}
