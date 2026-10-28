import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import type { WorldProperty } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET -> { properties: WorldProperty[] }
 *
 * Every property that has a plot in the 3D world (migration 0032), sold or
 * not - unlike /api/land, which is only the live storefront. A property
 * without a plot yet just isn't standing anywhere, so it's left out.
 */
export async function GET() {
  const db = supabaseAdmin();
  const { data, error } = await db
    .from("properties")
    .select("id, name, zone, type, price_chimp, asset_address, metadata_uri, owner_wallet, plot_x, plot_z, plot_rotation")
    .not("plot_x", "is", null)
    .not("plot_z", "is", null);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  const rows = data ?? [];
  const ownerWallets = [...new Set(rows.filter((p) => p.asset_address && p.owner_wallet).map((p) => p.owner_wallet as string))];

  const handles = new Map<string, string>();
  if (ownerWallets.length) {
    const { data: owners, error: ownersErr } = await db.from("players").select("wallet, handle").in("wallet", ownerWallets);
    // A failed handle lookup only costs the owner's name on the sign - the
    // buildings themselves are still correct - so it doesn't fail the request.
    if (ownersErr) console.error("world properties: owner handle lookup failed", ownersErr);
    for (const o of owners ?? []) if (o.handle) handles.set(o.wallet, o.handle);
  }

  const properties: WorldProperty[] = rows.map((p) => ({
    id: p.id,
    name: p.name,
    zone: p.zone,
    type: p.type,
    priceChimp: p.price_chimp,
    status: p.asset_address ? "sold" : p.metadata_uri ? "for_sale" : "coming_soon",
    ownerHandle: p.asset_address && p.owner_wallet ? (handles.get(p.owner_wallet) ?? null) : null,
    plotX: p.plot_x as number,
    plotZ: p.plot_z as number,
    plotRotation: p.plot_rotation ?? 0,
  }));

  return NextResponse.json({ properties }, { headers: { "cache-control": "no-store" } });
}
