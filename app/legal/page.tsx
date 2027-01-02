import type { Metadata } from "next";
import Link from "next/link";
import { LEGAL_EMAIL, LEGAL_UPDATED, List, P, Section, SubHeading } from "@/components/legal-text";
import { GA_MEASUREMENT_ID } from "@/lib/site";

export const metadata: Metadata = {
  title: "Legal",
  description: "Terms of Service, Privacy Policy, Disclaimer & Affiliate Program for Astrochimpz ($CHIMP).",
  alternates: { canonical: "/legal" },
};

/**
 * Astrochimpz LLC's legal terms, as supplied by the founders (document
 * dated December 6, 2026; devlog #37). The wording is theirs and is kept
 * as written, with four marked additions (in 3.4: the referral cookie,
 * what the Astroworld beta keeps and sends about a visit, the daily
 * visitor count, and Google Analytics, shown only while it is switched
 * on) -
 * change it only from a new founder-supplied document, and update
 * LEGAL_UPDATED with it. The NFT Mint & License Terms are a
 * separate document at /legal/mint-license.
 */
export default function LegalPage() {
  return (
    <div className="mx-auto max-w-4xl">
      <div className="mono mb-2 text-xs uppercase tracking-widest text-accent">Legal · Astrochimpz LLC</div>
      <h1 className="font-display text-4xl font-black md:text-5xl">
        Terms of Service, Privacy Policy, Disclaimer &amp; Affiliate Program
      </h1>
      <p className="mt-3 text-muted">Last updated: {LEGAL_UPDATED}</p>

      <nav className="card mt-8 flex flex-wrap gap-x-6 gap-y-2 p-4 text-sm">
        <a href="#disclaimer" className="text-accent hover:underline">Risk Disclaimer</a>
        <a href="#tos" className="text-accent hover:underline">Terms of Service</a>
        <a href="#privacy" className="text-accent hover:underline">Privacy Policy</a>
        <a href="#game" className="text-accent hover:underline">Game Terms</a>
        <a href="#contact" className="text-accent hover:underline">Contact</a>
        <a href="#affiliate" className="text-accent hover:underline">Affiliate Program</a>
        <Link href="/legal/mint-license" className="text-accent hover:underline">NFT Mint &amp; License Terms</Link>
      </nav>

      <P>
        Astrochimpz LLC, a limited liability company organized under the laws of the State of Wyoming
        (&ldquo;Company,&rdquo; &ldquo;we,&rdquo; &ldquo;us,&rdquo; or &ldquo;our&rdquo;), operates the Astrochimpz
        website, $CHIMP ecosystem, NFT collections (Characters, Properties, and future in-game items), games
        (including Moon Rock Run and future Astroworld features), and related services (collectively, the
        &ldquo;Services&rdquo;).
      </P>

      <div className="card mt-8 flex gap-4 border-bad/40 bg-bad/5 p-5">
        <div className="text-sm text-foreground/90">
          <b>You use the Services entirely at your own risk.</b> Cryptocurrency and NFTs are volatile. You may lose
          all funds. Nothing on this site is investment, legal, tax, or financial advice.
        </div>
      </div>

      <Section id="disclaimer" title="1. Risk Disclaimer & Waiver of Liability">
        <P>
          Astrochimpz ($CHIMP) and related NFTs are experimental, community-driven digital assets on Solana.
          Participation involves substantial risk, including total loss of value, smart-contract bugs, hacks,
          regulatory changes, and permanent game or feature changes.
        </P>
        <P>
          The Services are provided &ldquo;AS IS&rdquo; and &ldquo;AS AVAILABLE,&rdquo; without warranties of any
          kind, express or implied, including merchantability, fitness for a particular purpose, non-infringement,
          availability, or continuous operation.
        </P>
        <P>
          <b>Full waiver of liability.</b> To the maximum extent permitted by law, the Company, its members,
          managers, founders, contributors, contractors, agents, and affiliates (collectively, the
          &ldquo;Astrochimpz Parties&rdquo;) shall have no liability whatsoever for any loss, damage, cost, or
          expense — including loss of tokens, NFTs, in-game assets, profits, data, or wallet access — arising from
          your use of the Services. This covers direct, indirect, incidental, consequential, special, exemplary,
          and punitive damages, even if caused by failure, bug, exploit, downtime, hack, smart-contract flaw,
          negligence, or other fault attributable to any Astrochimpz Party.
        </P>
        <P>
          <b>Not securities; not advice.</b> $CHIMP is a utility and community token for use inside the Astrochimpz
          ecosystem. It is not a share, equity interest, debt instrument, or claim on the assets, profits, or
          revenues of the Company or any other entity. NFT purchases confer only the limited rights described in
          these Terms and any specific mint documentation. Nothing on this site is an offer to sell, solicitation
          to buy, or recommendation to trade any asset, and nothing is investment, legal, tax, or financial advice.
        </P>
        <P>
          The Company never holds your private keys. You are solely responsible for wallet security, seed phrases,
          devices, and verifying every transaction before signing.
        </P>
        <P>
          <b>Jurisdictional access.</b> You are responsible for determining whether your use of the Services is
          lawful in your jurisdiction. If it is not, you must not use them. The Services are not offered to persons
          in sanctioned jurisdictions or on applicable sanctions lists.
        </P>
      </Section>

      <Section id="tos" title="2. Terms of Service">
        <SubHeading>2.1 Eligibility</SubHeading>
        <P>
          You must be at least 18 years old (or the age of majority in your jurisdiction) and have legal capacity
          to enter binding contracts. You must not be located in, or a national or resident of, any jurisdiction
          where use of the Services is prohibited, and you must not be on any applicable sanctions list.
        </P>
        <SubHeading>2.2 Acceptable Use</SubHeading>
        <P>You agree not to:</P>
        <List>
          <li>Use the Services for any unlawful purpose, including money laundering or terrorist financing;</li>
          <li>Attempt unauthorized access to systems, data, or other users&rsquo; accounts;</li>
          <li>Exploit bugs, use bots or cheats, or otherwise manipulate games, leaderboards, or NFT mechanics;</li>
          <li>Impersonate the Astrochimpz Parties or misrepresent affiliation;</li>
          <li>Scrape, mass-download, or overload the Services;</li>
          <li>Engage in spam, misleading promotions, or any activity that violates these Terms or applicable law.</li>
        </List>
        <SubHeading>2.3 Intellectual Property &amp; NFT Rights</SubHeading>
        <P>
          The Astrochimpz name, logo, branding, code, artwork, and content are owned by the Company or its
          licensors. When you mint or purchase an NFT from the Company (primary sale), you receive only: (a)
          on-chain ownership of the NFT token itself, and (b) a limited, non-exclusive, revocable license to use
          the associated artwork or character for personal, non-commercial purposes inside the Astrochimpz
          ecosystem, unless a specific commercial license is expressly granted in writing or at mint time.
          Secondary-market transfers do not expand these rights. The Company retains all other
          intellectual-property rights.
        </P>
        <SubHeading>2.4 Third-Party Services</SubHeading>
        <P>
          The Services integrate with third parties (Phantom, Raydium, Solana RPCs, Jupiter, Solscan, Telegram, and
          others). The Astrochimpz Parties do not control those services and accept no liability for their acts,
          omissions, downtime, fees, or errors.
        </P>
        <SubHeading>2.5 Changes; Termination</SubHeading>
        <P>
          We may modify, suspend, or terminate any part of the Services (including games, NFT utility,
          leaderboards, or the Affiliate Program) at any time, without notice or liability. Continued use after
          changes constitutes acceptance of the revised terms.
        </P>
        <SubHeading>2.6 Indemnity</SubHeading>
        <P>
          You agree to indemnify and hold harmless the Astrochimpz Parties from any claim, loss, damage, or expense
          (including reasonable legal fees) arising from your breach of these Terms or your use of the Services.
        </P>
        <SubHeading>2.7 Governing Law &amp; Dispute Resolution</SubHeading>
        <P>
          These Terms are governed by the laws of the State of Wyoming, without regard to conflict-of-laws
          principles. Any dispute shall be resolved by binding individual arbitration in Wyoming (or, at the
          Company&rsquo;s option, in the federal or state courts located in Wyoming). Class actions and class
          arbitrations are waived to the maximum extent permitted by law.
        </P>
      </Section>

      <Section id="privacy" title="3. Privacy Policy">
        <SubHeading>3.1 Information We Process</SubHeading>
        <P>We collect the minimum necessary:</P>
        <List>
          <li>
            <b>Wallet address</b> — public Solana address when you connect a wallet (to display balances and gate
            features).
          </li>
          <li>
            <b>Public on-chain data</b> — token balances, transactions, and NFT ownership (read from public Solana
            infrastructure).
          </li>
          <li>
            <b>Technical data</b> — server logs, error reports, IP addresses, browser and device metadata (for
            security and reliability).
          </li>
          <li>
            <b>Gameplay data</b> — scores and inputs you submit.
          </li>
          <li>
            <b>Email address</b> — only if you voluntarily sign up for updates. We use it solely for project
            communications, never sell it, and delete it on request.
          </li>
          <li>
            <b>Affiliate referral data</b> — if you participate in the Affiliate Program, we may associate your
            wallet or referral identifier with referred wallets and sales for commission calculation.
          </li>
        </List>
        <P>We never ask for, receive, or store private keys, seed phrases, or wallet passwords.</P>
        <SubHeading>3.2 How We Use It</SubHeading>
        <P>
          To operate and secure the Services, prevent abuse, display balances, gate features, calculate and pay
          affiliate commissions, publish anonymous or aggregated analytics, and communicate about the project.
        </P>
        <SubHeading>3.3 Sharing</SubHeading>
        <P>
          We share information with service providers that host, index, monitor, or protect the Services (such as
          RPC providers, hosting providers, and analytics processors). We may disclose information when required by
          law, subpoena, or to protect the rights, safety, or property of any person.
        </P>
        <SubHeading>3.4 Cookies &amp; Local Storage</SubHeading>
        <P>
          We use functional local storage and cookies to keep you connected and remember settings. Third-party
          tools we integrate may set their own cookies subject to their own policies.
        </P>
        {/* Added to the founders' text (2026-12-10) so the policy names what the site really sets. */}
        <P>
          If you arrive through an affiliate&rsquo;s link, a referral cookie remembers that link for up to 30 days
          so the affiliate can be credited if you create an account or make a purchase.
        </P>
        {/* Added to the founders' text (2026-12-25) so the policy names what the Astroworld beta really keeps and sends. */}
        <P>
          Astroworld keeps a short note in your browser&rsquo;s storage about how each visit went. If the game
          closes unexpectedly, stops drawing, or hits an error, it sends us a brief automatic report: where in the
          game it happened and technical details of the device (browser, screen size, graphics hardware, memory,
          processor count, connection type and graphics setting). That report does not include your wallet
          address, your account name, or anything you typed. Feedback you choose to send from inside the game is
          kept with what you wrote, where you were in the game, your device type and browser, your account if you
          are signed in, and any contact detail you choose to add.
        </P>
        {/* Not in the founders' text: added 2026-12-26, awaiting attorney review, so the policy names how the site counts its visitors. */}
        <P>
          We count how many visitors the site has each day without cookies and without storing IP addresses: all
          that is kept is a one-way code, worked out from your IP address and browser type, that changes every day.
        </P>
        {/* Not in the founders' text: added 2026-12-31, awaiting attorney review, so the policy names Google
            Analytics. Shown only while analytics is switched on (lib/site.ts). */}
        {GA_MEASUREMENT_ID && (
          <P>
            We also use Google Analytics to see which pages are read and how visitors find the site. Unlike our
            own count, it sets its own cookies and sends Google the pages you open on this site, the kind of
            device and browser you use, and your approximate location. Its advertising features are switched
            off. In the European Economic Area, the United Kingdom and Switzerland those cookies are set only if
            you say yes when asked. Anyone can change their answer at any time with the Cookie choices link at
            the foot of every page.
          </P>
        )}
        <SubHeading>3.5 Your Rights</SubHeading>
        <P>
          Depending on your jurisdiction, you may have the right to access, correct, or delete personal data we
          hold about you, or to object to certain processing. Contact us at{" "}
          <a href={`mailto:${LEGAL_EMAIL}`} className="text-accent underline">{LEGAL_EMAIL}</a> to make a request.
          Blockchain data is permanent and cannot be deleted.
        </P>
        <SubHeading>3.6 Children&rsquo;s Privacy</SubHeading>
        <P>
          The Services are not directed to children under 13 (or a higher age where required by local law). We do
          not knowingly collect personal information from children.
        </P>
      </Section>

      <Section id="game" title="4. Game Terms">
        <P>
          Games (including Moon Rock Run and any future features) are provided for entertainment. Access may be
          gated by token balance or NFT ownership. Scores, leaderboards, rewards, and economic features are
          experimental and may be reset, modified, or removed at any time. The Astrochimpz Parties are not liable
          for any loss of score, ranking, reward, or associated value, whether caused by bug, exploit, downtime, or
          otherwise.
        </P>
      </Section>

      <Section id="contact" title="5. Contact">
        <P>For legal or privacy requests, contact:</P>
        <P>
          <b>Astrochimpz LLC</b>
          <br />
          Wyoming Limited Liability Company
          <br />
          Email: <a href={`mailto:${LEGAL_EMAIL}`} className="text-accent underline">{LEGAL_EMAIL}</a>
        </P>
        <P>Or via the official Astrochimpz Telegram channel. We will respond as promptly as practicable.</P>
      </Section>

      <Section id="affiliate" title="6. Affiliate Program Terms">
        <P>
          The Company offers an optional Affiliate Program under which eligible participants
          (&ldquo;Affiliates&rdquo;) may earn commissions on qualifying primary sales of NFT Characters, NFT
          Properties, and (when available) in-game item NFTs made by wallets they successfully refer.
        </P>
        <P>
          <b>Key terms:</b>
        </P>
        <List>
          <li>
            <b>Commission:</b> 10% of the net sale proceeds received by the Company from a qualifying primary sale
            made by a wallet that the Affiliate has referred (tracked via referral link, code, or other method
            published by the Company). Commissions are paid in the same asset received by the Company (or an
            equivalent asset chosen by the Company) and sent directly to the Affiliate&rsquo;s designated Solana
            wallet.
          </li>
          <li>
            <b>Qualifying sales:</b> Only primary sales or mints conducted by or through the Company.
            Secondary-market trades do not generate commissions unless the Company expressly states otherwise.
          </li>
          <li>
            <b>Tracking:</b> Referral attribution is determined solely by the Company&rsquo;s systems (on-chain or
            off-chain). The Company&rsquo;s records are final.
          </li>
          <li>
            <b>Eligibility:</b> You must be 18 or older, not in a prohibited jurisdiction, and comply with these
            Terms. The Company may reject or terminate any Affiliate at its discretion.
          </li>
          <li>
            <b>Payouts:</b> Paid automatically or periodically as determined by the Company. Minimum thresholds,
            timing, and any gas or fee deductions are at the Company&rsquo;s discretion and may be published
            separately.
          </li>
          <li>
            <b>Taxes:</b> Affiliates are solely responsible for all taxes arising from commissions. The Company may
            issue tax forms or request information if required by law.
          </li>
          <li>
            <b>Promotion rules:</b> Affiliates must not make misleading claims, guarantee returns, or represent
            that they are the Company. Any public promotion must comply with applicable advertising laws (including
            clear disclosure of the affiliate relationship where required). Spam, false advertising, or unlawful
            marketing is prohibited and grounds for immediate termination and forfeiture of unpaid commissions.
          </li>
          <li>
            <b>Termination &amp; clawback:</b> The Company may modify, suspend, or terminate the Affiliate Program
            (or any individual Affiliate) at any time. Commissions may be withheld or clawed back for fraud,
            violation of these Terms, or technical error.
          </li>
          <li>
            <b>No employment or partnership:</b> Participation does not create an employment, agency, partnership,
            or joint-venture relationship.
          </li>
          <li>
            <b>No guarantees:</b> Commissions are not guaranteed. Referral volume, conversion rates, and future
            availability of the program are uncertain.
          </li>
        </List>
        <P>By participating in the Affiliate Program you agree to these additional terms.</P>
      </Section>

      <p className="mt-12 text-sm font-semibold text-foreground/90">
        By using the Services you confirm that you have read, understood, and agreed to this Legal document in
        full, including the waiver of liability above.
      </p>
    </div>
  );
}
