import { CHARACTERS } from "@chimp-arena/shared";
import { fastImage } from "@/lib/nft-image";
import { supabaseAdmin } from "@/lib/supabase/server";
import renders from "@/components/home/chimp-renders.json";

export type RosterTier = "common" | "rare" | "one_of_one";

/** The game's 3D model of a character, and the picture taken of it. */
export interface ChimpBody {
  /** See-through picture of the model (scripts/make-chimp-renders.mjs). */
  picture: string;
  model: string;
  /** A lighter copy of the model for phones. */
  lite?: string;
  /** The character's own accent colour, for the light under its feet. */
  glow: string;
}

export interface RosterChimp {
  id: string;
  name: string;
  tier: RosterTier;
  /** The NFT art. */
  image: string;
  /** Missing for the two pets, which have no model yet. */
  body?: ChimpBody;
}

const RENDERS: Record<string, { model: string; lite?: string }> = renders;
const plain = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, "");

/** By name, because the site's roster and the game's list number their rows differently. */
const BODY_BY_NAME = new Map<string, ChimpBody>();
for (const c of CHARACTERS) {
  const files = RENDERS[c.id];
  if (files) BODY_BY_NAME.set(plain(c.name), { picture: `/chimps/${c.id}.webp`, glow: c.glow, ...files });
}

/** The 3D body of a character, if it has one. */
export function chimpBody(name: string): ChimpBody | undefined {
  return BODY_BY_NAME.get(plain(name));
}

/**
 * The five One of Ones are bonus draws, not mintable styles, so they are
 * not in chimp_style_variants. Their art is in public/nft-thumbs.
 */
const ONE_OF_ONES: RosterChimp[] = [
  { id: "1of1-kill-boy-tommy", name: "Kill Boy Tommy", tier: "one_of_one", image: "/nft-thumbs/6G2rCTRKFj8NNLSV5oGXKwUQqRoS6RbpNBh9rXRHH5XP.webp" },
  { id: "1of1-cleopatra", name: "Cleopatra", tier: "one_of_one", image: "/nft-thumbs/5MAFxTDSu9FzSB9kqLx9djNxAq7QPd5oxMBTGcEHH4PC.webp" },
  { id: "1of1-napoleon", name: "Napoleon", tier: "one_of_one", image: "/nft-thumbs/3gTvsoKcwXC2Hxqh6n1seMeAN9WVtRPZ82igbUpwgUs7.webp" },
  { id: "1of1-dex", name: "Dex", tier: "one_of_one", image: "/nft-thumbs/6T95Lk9uSDeocxtG4KHKhGeWWWKdyybqKAyPjswcWNvh.webp" },
  { id: "1of1-lex", name: "Lex", tier: "one_of_one", image: "/nft-thumbs/F3KGRDDixwq1CJFu5nCqLpy4mGLRVNWvSfKnQxTtfLn6.webp" },
];

/**
 * Every live Astrochimp for the homepage roster: the mintable styles from
 * the database (the retired astronaut suits are left out) plus the One of
 * Ones. If the database can't be reached the homepage still renders - the
 * roster section just hides.
 */
export async function loadRoster(): Promise<RosterChimp[]> {
  try {
    const { data, error } = await supabaseAdmin()
      .from("chimp_style_variants")
      .select("id, tier, name, image_url")
      .eq("retired", false)
      .not("image_url", "is", null)
      .order("name");
    if (error || !data?.length) return [];
    const minted: RosterChimp[] = data.map((s) => ({
      id: String(s.id),
      name: String(s.name),
      // the database calls the Common tier "standard"
      tier: s.tier === "rare" ? "rare" : "common",
      image: fastImage(String(s.image_url)),
    }));
    const all = [...minted.filter((c) => c.tier === "rare"), ...ONE_OF_ONES, ...minted.filter((c) => c.tier === "common")];
    return all.map((c) => ({ ...c, body: chimpBody(c.name) }));
  } catch {
    return [];
  }
}
