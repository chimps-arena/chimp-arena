import { Connection, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { supabaseAdmin } from "@/lib/supabase/server";
import { chainEndpoint } from "@/lib/chain/connection";
import { ASTRO_CORP_WALLET, CHIMP_DECIMALS, CHIMP_MINT } from "@/lib/chain/mint-config";

/**
 * Astro Corp's $CHIMP income, read from the chain (devlog #20).
 *
 * Every game payment carries a memo tag, so each transfer into Astro Corp's
 * CHIMP account is labelled by what it paid for. Results are cached in
 * chimp_income (migration 0045); each sync lists the account's signatures
 * and only parses the ones not cached yet, so an interrupted first sync
 * just carries on next time.
 */
export const INCOME_SOURCES = {
  mints: "Astrochimp mints",
  properties: "Property sales",
  marketplace: "Resales + fees",
  renames: "Renames",
  permits: "Mining permits",
  tools: "Mining tools",
  other: "Other (not game)",
} as const;
export type IncomeSource = keyof typeof INCOME_SOURCES;

const TAGS: Record<string, IncomeSource> = {
  MINT: "mints",
  CHIMP: "mints", // older mint tag
  LAND: "properties",
  DEED: "properties", // older property tag
  SALE: "marketplace",
  FEE: "marketplace",
  RENAME: "renames",
  PERMIT: "permits",
  TOOL: "tools",
};

export function sourceOfMemo(memo: string | null | undefined): IncomeSource {
  const m = /ASTRO([A-Z]+):/.exec(memo ?? "");
  return (m && TAGS[m[1]]) || "other";
}

export const toChimp = (base: number | string | bigint) => Number(base) / 10 ** CHIMP_DECIMALS;

type TokenBalances = NonNullable<ParsedTransactionWithMeta["meta"]>["preTokenBalances"];

function astroDelta(tx: ParsedTransactionWithMeta, ata: string): { delta: bigint; payer: string | null } {
  const keys = tx.transaction.message.accountKeys.map((k) => k.pubkey.toBase58());
  const idx = keys.indexOf(ata);
  const amt = (list: TokenBalances) =>
    BigInt(list?.find((b) => b.accountIndex === idx)?.uiTokenAmount.amount ?? "0");
  const delta = idx < 0 ? 0n : amt(tx.meta?.postTokenBalances) - amt(tx.meta?.preTokenBalances);
  return { delta, payer: keys[0] ?? null };
}

/** Pull any new Astro Corp CHIMP transfers into chimp_income. Stops at the time budget. */
export async function syncChimpIncome(budgetMs = 8000): Promise<{ added: number; pending: number }> {
  const started = Date.now();
  const db = supabaseAdmin();
  const conn = new Connection(chainEndpoint(), "confirmed");
  const ata = getAssociatedTokenAddressSync(new PublicKey(CHIMP_MINT), new PublicKey(ASTRO_CORP_WALLET)).toBase58();

  const sigs: { signature: string; memo: string | null }[] = [];
  let before: string | undefined;
  for (;;) {
    const page = await conn.getSignaturesForAddress(new PublicKey(ata), { before, limit: 1000 });
    sigs.push(...page.filter((s) => !s.err).map((s) => ({ signature: s.signature, memo: s.memo })));
    if (page.length < 1000) break;
    before = page[page.length - 1].signature;
  }

  const known = new Set<string>();
  // 100 per lookup: the list goes in the request URL, which has a size cap.
  for (let i = 0; i < sigs.length; i += 100) {
    const { data, error } = await db
      .from("chimp_income")
      .select("signature")
      .in("signature", sigs.slice(i, i + 100).map((s) => s.signature));
    if (error) throw new Error(error.message);
    for (const r of data ?? []) known.add(r.signature);
  }
  const todo = sigs.filter((s) => !known.has(s.signature));

  let added = 0;
  for (let i = 0; i < todo.length && Date.now() - started < budgetMs; i += 25) {
    const chunk = todo.slice(i, i + 25);
    const txs = await conn.getParsedTransactions(
      chunk.map((s) => s.signature),
      { maxSupportedTransactionVersion: 0, commitment: "confirmed" },
    );
    const rows = chunk.flatMap((s, j) => {
      const tx = txs[j];
      if (!tx || tx.meta?.err) return [];
      const { delta, payer } = astroDelta(tx, ata);
      return [{
        signature: s.signature,
        block_time: new Date((tx.blockTime ?? 0) * 1000).toISOString(),
        source: sourceOfMemo(s.memo),
        // Some memos carry raw length bytes (NULs) that Postgres text rejects.
        // eslint-disable-next-line no-control-regex
        memo: s.memo?.replace(/[\u0000-\u001f]/g, "").slice(0, 300) ?? null,
        payer,
        amount_base: delta.toString(),
      }];
    });
    if (rows.length) {
      const { error } = await db.from("chimp_income").upsert(rows, { onConflict: "signature", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
      added += rows.length;
    }
  }
  return { added, pending: Math.max(0, todo.length - added) };
}
