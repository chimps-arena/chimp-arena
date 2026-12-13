/**
 * Server-only half of lib/referral.ts: record who brought a brand-new
 * player in. Never throws and never blocks sign-in - a lost referral is
 * better than a failed login.
 */
import type { supabaseAdmin } from "@/lib/supabase/server";
import { isRefCode, REF_COOKIE } from "@/lib/referral";
import { DEFAULT_HANDLE } from "@/lib/game/config";

type Db = ReturnType<typeof supabaseAdmin>;

function refCodeFrom(req: Request): string | null {
  const cookie = req.headers.get("cookie") ?? "";
  const hit = cookie
    .split(/;\s*/)
    .find((c) => c.startsWith(`${REF_COOKIE}=`))
    ?.slice(REF_COOKIE.length + 1);
  return isRefCode(hit) ? hit : null;
}

/** Call only right after creating `wallet`'s player row. */
export async function recordReferral(db: Db, req: Request, wallet: string): Promise<void> {
  try {
    const code = refCodeFrom(req);
    if (!code) return;
    const { data: referrer } = await db.from("players").select("wallet").eq("ref_code", code).maybeSingle();
    if (!referrer || referrer.wallet === wallet) return;
    await db
      .from("referrals")
      .upsert(
        { referred_wallet: wallet, referrer_wallet: referrer.wallet, ref_code: code },
        { onConflict: "referred_wallet", ignoreDuplicates: true },
      );
  } catch (e) {
    console.error("recordReferral failed", e);
  }
}

/**
 * Who gets credit for this buyer's purchase (the affiliate program, devlog
 * #21). Normally the referral recorded when the buyer's account was
 * created. But the Mint and Market pages only need a connected wallet, not
 * a site sign-in, so a buyer can arrive through a share link and buy
 * without ever having an account - for a wallet the site has never seen,
 * the link cookie in their browser decides instead.
 *
 * A wallet that already has an account and no referral came on its own:
 * a link clicked later never claims it (same first-touch rule as sign-up).
 * Returns the referrer's wallet, or null. Throws on a database error so the
 * caller can fall back to "nobody".
 */
export async function referrerForBuyer(db: Db, req: Request | null, buyer: string): Promise<string | null> {
  const { data: referral, error } = await db
    .from("referrals")
    .select("referrer_wallet")
    .eq("referred_wallet", buyer)
    .maybeSingle();
  if (error) throw new Error(error.message);
  if (referral) return referral.referrer_wallet === buyer ? null : referral.referrer_wallet;

  const code = req ? refCodeFrom(req) : null;
  if (!code) return null;
  const { data: account, error: accountErr } = await db.from("players").select("wallet").eq("wallet", buyer).maybeSingle();
  if (accountErr) throw new Error(accountErr.message);
  if (account) return null;
  const { data: referrer } = await db.from("players").select("wallet").eq("ref_code", code).maybeSingle();
  return referrer && referrer.wallet !== buyer ? referrer.wallet : null;
}

/**
 * Call once a purchase is verified on-chain, BEFORE recording the sale: if
 * this buyer has no account yet and someone gets credit for them, create
 * the account and the referral, so the sale shows up in that affiliate's
 * numbers (which only count purchases made after the referral). `referrer`
 * is the affiliate already chosen when the purchase was prepared, if any;
 * otherwise the buyer's link cookie decides. Never throws.
 */
export async function recordBuyerReferral(
  db: Db,
  req: Request | null,
  buyer: string,
  referrer: string | null,
): Promise<void> {
  try {
    const credited = referrer ?? (await referrerForBuyer(db, req, buyer));
    if (!credited || credited === buyer) return;
    const { data: source } = await db.from("players").select("wallet, ref_code").eq("wallet", credited).maybeSingle();
    if (!source?.ref_code) return;
    // Only a wallet the site has never seen: ignoreDuplicates returns the
    // row only when it was just created.
    const { data: created } = await db
      .from("players")
      .upsert(
        { wallet: buyer, handle: DEFAULT_HANDLE(buyer), last_seen: new Date().toISOString() },
        { onConflict: "wallet", ignoreDuplicates: true },
      )
      .select("wallet");
    if (!created?.length) return;
    await db
      .from("referrals")
      .upsert(
        { referred_wallet: buyer, referrer_wallet: source.wallet, ref_code: source.ref_code },
        { onConflict: "referred_wallet", ignoreDuplicates: true },
      );
  } catch (e) {
    console.error("recordBuyerReferral failed", e);
  }
}

/**
 * A guest who connects a wallet becomes a different account, with a
 * different share code - so everyone who joined through the links they
 * posted as a guest would stay credited to an account that can never be
 * paid. Call at wallet sign-in when the same browser was signed in as
 * `guest`: the guest's referrals move to the wallet account, and a
 * brand-new wallet account also takes over the guest's share code, so
 * those old links keep crediting the wallet from then on. (An existing
 * wallet account keeps its own code; only the referrals move.)
 *
 * The caller has proven both identities: the wallet by signature, the
 * guest by its httpOnly session cookie. Never throws.
 */
export async function adoptGuestReferrals(db: Db, guest: string, wallet: string, newAccount: boolean): Promise<void> {
  if (!guest.startsWith("guest_") || guest === wallet) return;
  try {
    // The wallet may itself have arrived through the guest's own link:
    // that would become a self-referral, so it is dropped, not moved.
    await db.from("referrals").delete().eq("referrer_wallet", guest).eq("referred_wallet", wallet);
    await db.from("referrals").update({ referrer_wallet: wallet }).eq("referrer_wallet", guest);

    if (!newAccount) return;
    const [{ data: g }, { data: w }] = await Promise.all([
      db.from("players").select("ref_code").eq("wallet", guest).maybeSingle(),
      db.from("players").select("ref_code").eq("wallet", wallet).maybeSingle(),
    ]);
    if (!g?.ref_code || !w?.ref_code || !isRefCode(g.ref_code) || !isRefCode(w.ref_code)) return;
    // ref_code is unique, so swap through a spare value: guest -> spare,
    // wallet -> guest's old code, guest -> wallet's old (never shared) code.
    const spare = [...crypto.getRandomValues(new Uint8Array(5))].map((b) => b.toString(16).padStart(2, "0")).join("");
    const step1 = await db.from("players").update({ ref_code: spare }).eq("wallet", guest);
    if (step1.error) return;
    const step2 = await db.from("players").update({ ref_code: g.ref_code }).eq("wallet", wallet);
    if (step2.error) {
      await db.from("players").update({ ref_code: g.ref_code }).eq("wallet", guest);
      return;
    }
    await db.from("players").update({ ref_code: w.ref_code }).eq("wallet", guest);
  } catch (e) {
    console.error("adoptGuestReferrals failed", e);
  }
}
