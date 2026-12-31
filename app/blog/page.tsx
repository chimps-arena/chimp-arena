import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { JsonLd } from "@/components/json-ld";
import { POSTS, postDate } from "@/lib/blog";
import { SHARE_PICTURE, SITE_NAME, SITE_ORIGIN } from "@/lib/site";

const TITLE = "Astrochimpz blog: guides to the game, the NFTs and $CHIMP";
const DESCRIPTION =
  "How to play Astroworld, how crews and the weekly race work, how minting an Astrochimp works, and the $CHIMP numbers you can check on-chain.";

export const metadata: Metadata = {
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/blog", types: { "application/rss+xml": "/blog/rss.xml" } },
  openGraph: {
    type: "website",
    url: "/blog",
    siteName: SITE_NAME,
    title: TITLE,
    description: DESCRIPTION,
    images: [SHARE_PICTURE],
  },
  twitter: { card: "summary_large_image", site: "@Astrochimpz", title: TITLE, description: DESCRIPTION, images: [SHARE_PICTURE] },
};

const BLOG_DATA = {
  "@context": "https://schema.org",
  "@type": "Blog",
  "@id": `${SITE_ORIGIN}/blog#blog`,
  name: "Astrochimpz blog",
  url: `${SITE_ORIGIN}/blog`,
  description: DESCRIPTION,
  inLanguage: "en",
  publisher: { "@id": `${SITE_ORIGIN}/#organization` },
  blogPost: POSTS.map((p) => ({
    "@type": "BlogPosting",
    headline: p.title,
    url: `${SITE_ORIGIN}/blog/${p.slug}`,
    datePublished: p.published,
    dateModified: p.updated ?? p.published,
  })),
};

export default function BlogPage() {
  const [first, ...rest] = POSTS;
  return (
    <div className="mx-auto max-w-5xl">
      <JsonLd data={BLOG_DATA} />
      <div className="mono mb-2 text-xs uppercase tracking-widest text-accent">Blog</div>
      <h1 className="font-display text-4xl font-black md:text-5xl">Guides and answers</h1>
      <p className="mt-3 max-w-2xl text-muted">
        How the game works, what the NFTs are, and the numbers behind $CHIMP. Written by the team, checked against
        the game and the chain.
      </p>

      {/* the one to start with, wide */}
      <Link
        href={`/blog/${first.slug}`}
        className="card group mt-8 grid overflow-hidden transition-colors hover:border-accent/50 md:grid-cols-2"
      >
        <div className="relative aspect-[16/9] md:aspect-auto md:min-h-64">
          <Image
            src={first.image.src}
            alt={first.image.alt}
            fill
            priority
            sizes="(min-width: 768px) 32rem, 100vw"
            className="object-cover"
            style={{ objectPosition: first.image.focus }}
          />
        </div>
        <div className="flex min-w-0 flex-col justify-center p-6">
          <div className="mono text-xs uppercase tracking-widest text-accent">{first.tag}</div>
          <h2 className="mt-2 font-display text-2xl font-black leading-tight group-hover:text-accent">{first.title}</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted">{first.description}</p>
          <div className="mono mt-4 text-xs text-muted">
            {postDate(first.published)} · {first.minutes} min read
          </div>
        </div>
      </Link>

      <div className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {rest.map((p) => (
          <Link
            key={p.slug}
            href={`/blog/${p.slug}`}
            className="card group flex min-w-0 flex-col overflow-hidden transition-colors hover:border-accent/50"
          >
            <div className="relative aspect-[16/9]">
              <Image
                src={p.image.src}
                alt={p.image.alt}
                fill
                sizes="(min-width: 1024px) 20rem, (min-width: 640px) 50vw, 100vw"
                className="object-cover"
                style={{ objectPosition: p.image.focus }}
              />
            </div>
            <div className="flex min-w-0 flex-1 flex-col p-5">
              <div className="mono text-xs uppercase tracking-widest text-accent">{p.tag}</div>
              <h2 className="mt-2 font-display text-lg font-bold leading-snug group-hover:text-accent">{p.title}</h2>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-muted">{p.description}</p>
              <div className="mono mt-4 text-xs text-muted">
                {postDate(p.published)} · {p.minutes} min read
              </div>
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
