import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_EMAIL, LEGAL_UPDATED, List, P, Section } from "@/components/legal-text";

export const metadata: Metadata = {
  title: "NFT Mint & License Terms",
  description: "What you receive, and what Astrochimpz LLC retains, when you mint or buy an Astrochimpz NFT.",
  alternates: { canonical: "/legal/mint-license" },
};

/**
 * Astrochimpz LLC's NFT Mint & License Terms, as supplied by the founders
 * (document dated December 6, 2026; devlog #37). Wording kept as written -
 * see app/legal/page.tsx. Linked from the mint and property buy screens.
 */
export default function MintLicensePage() {
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mono mb-2 text-xs uppercase tracking-widest text-accent">Legal · Astrochimpz LLC</div>
      <h1 className="font-display text-4xl font-black md:text-5xl">NFT Mint &amp; License Terms</h1>
      <p className="mt-3 text-muted">Last updated: {LEGAL_UPDATED}</p>

      <P>
        These NFT Mint &amp; License Terms (&ldquo;Mint Terms&rdquo;) apply to any purchase or mint of Astrochimpz
        NFTs, including NFT Characters, NFT Properties, and future in-game item NFTs (collectively,
        &ldquo;NFTs&rdquo;), offered by Astrochimpz LLC, a Wyoming limited liability company (the
        &ldquo;Company,&rdquo; &ldquo;we,&rdquo; &ldquo;us,&rdquo; or &ldquo;our&rdquo;).
      </P>
      <P>
        By minting or purchasing an NFT from the Company, you agree to these Mint Terms and to the full{" "}
        <Link href="/legal" className="text-accent underline">
          Terms of Service, Privacy Policy, Disclaimer &amp; Affiliate Program
        </Link>{" "}
        available at astrochimpz.com/legal.
      </P>

      <Section id="receive" title="1. What You Receive">
        <P>When you successfully mint or purchase an NFT in a primary sale from the Company, you receive:</P>
        <List>
          <li>On-chain ownership of the specific NFT token on the Solana blockchain.</li>
          <li>
            A limited, non-exclusive, revocable, non-transferable (except as provided below) license to use the
            associated artwork, character, or visual representation for personal, non-commercial purposes inside
            the Astrochimpz ecosystem and for personal display (including social media posts that clearly identify
            the NFT as belonging to you).
          </li>
        </List>
        <P>
          You do not receive ownership of the underlying intellectual property, brand, trademarks, code, game
          systems, or any broader commercial rights unless the Company expressly grants them in writing or at the
          time of mint.
        </P>
      </Section>

      <Section id="retained" title="2. Rights Retained by the Company">
        <P>The Company retains all right, title, and interest in and to:</P>
        <List>
          <li>The Astrochimpz name, logo, branding, trademarks, and trade dress</li>
          <li>
            All artwork, character designs, and visual assets (except the limited personal license granted above)
          </li>
          <li>The game, software, smart contracts, and underlying technology</li>
          <li>The right to update, modify, or replace NFT metadata, artwork, or utility at any time</li>
        </List>
        <P>
          Secondary sales of the NFT transfer only the on-chain token and the personal license described in Section
          1. They do not transfer any additional intellectual-property rights.
        </P>
      </Section>

      <Section id="utility" title="3. Utility and Game Features">
        <P>
          Any utility associated with an NFT (including use in games, property features, leaderboards, or future
          Astroworld functionality) is experimental and subject to change, suspension, or removal at any time
          without notice or liability. Ownership of an NFT does not guarantee continued access, specific gameplay
          benefits, revenue, or any particular feature.
        </P>
      </Section>

      <Section id="primary" title="4. Primary Sales Only">
        <P>
          These Mint Terms govern primary sales and mints conducted by or through the Company. Secondary-market
          trades (on Magic Eden, Tensor, or any other marketplace) are between the buyer and seller. The Company is
          not a party to those transactions and makes no representations about them.
        </P>
      </Section>

      <Section id="risks" title="5. Risks">
        <List>
          <li>NFTs and cryptocurrency are highly volatile and experimental.</li>
          <li>Smart contracts may contain bugs or be subject to exploits.</li>
          <li>Blockchain transactions are irreversible.</li>
          <li>You may lose the entire value of your purchase.</li>
          <li>Nothing in these Mint Terms or on the site is investment, legal, tax, or financial advice.</li>
        </List>
        <P>
          You are solely responsible for the security of your wallet and for verifying every transaction before
          signing.
        </P>
      </Section>

      <Section id="affiliate" title="6. Affiliate Program">
        <P>
          Certain primary sales may generate affiliate commissions as described in the main{" "}
          <Link href="/legal#affiliate" className="text-accent underline">Legal document</Link>. Participation in
          or referral through the Affiliate Program does not change the license rights granted under these Mint
          Terms.
        </P>
      </Section>

      <Section id="changes" title="7. Modifications and Termination">
        <P>
          The Company may update these Mint Terms at any time. Continued use of the Services or holding of NFTs
          after an update constitutes acceptance of the revised terms. The Company may suspend or terminate any NFT
          utility or related features at its discretion.
        </P>
      </Section>

      <Section id="law" title="8. Governing Law">
        <P>
          These Mint Terms are governed by the laws of the State of Wyoming, consistent with the main Terms of
          Service.
        </P>
      </Section>

      <Section id="contact" title="9. Contact">
        <P>Questions about these Mint Terms may be sent to:</P>
        <P>
          <a href={`mailto:${LEGAL_EMAIL}`} className="font-semibold text-accent underline">{LEGAL_EMAIL}</a>
        </P>
      </Section>

      <p className="mt-12 text-sm font-semibold text-foreground/90">
        By minting or purchasing an NFT, you confirm that you have read, understood, and agreed to these Mint Terms
        and the full Legal document.
      </p>
    </div>
  );
}
