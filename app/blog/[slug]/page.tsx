import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { JsonLd } from "@/components/json-ld";
import { POSTS, postBySlug, postDate } from "@/lib/blog";
import { SHARE_PICTURE, SITE_NAME, SITE_ORIGIN } from "@/lib/site";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return POSTS.map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const post = postBySlug(slug);
  if (!post) return { title: "Post not found", robots: { index: false } };
  const url = `/blog/${post.slug}`;
  return {
    title: post.title,
    description: post.description,
    alternates: { canonical: url, types: { "application/rss+xml": "/blog/rss.xml" } },
    openGraph: {
      type: "article",
      url,
      siteName: SITE_NAME,
      title: post.title,
      description: post.description,
      publishedTime: `${post.published}T00:00:00Z`,
      modifiedTime: `${post.updated ?? post.published}T00:00:00Z`,
      images: [SHARE_PICTURE],
    },
    twitter: {
      card: "summary_large_image",
      site: "@Astrochimpz",
      title: post.title,
      description: post.description,
      images: [SHARE_PICTURE],
    },
  };
}

export default async function PostPage({ params }: Props) {
  const { slug } = await params;
  const post = postBySlug(slug);
  if (!post) notFound();

  const url = `${SITE_ORIGIN}/blog/${post.slug}`;
  const more = POSTS.filter((p) => p.slug !== post.slug).slice(0, 3);
  const data = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BlogPosting",
        "@id": `${url}#post`,
        headline: post.title,
        description: post.description,
        url,
        mainEntityOfPage: url,
        image: `${SITE_ORIGIN}${post.image.src}`,
        datePublished: `${post.published}T00:00:00Z`,
        dateModified: `${post.updated ?? post.published}T00:00:00Z`,
        inLanguage: "en",
        author: { "@type": "Organization", name: SITE_NAME, url: SITE_ORIGIN },
        publisher: {
          "@type": "Organization",
          name: SITE_NAME,
          url: SITE_ORIGIN,
          logo: { "@type": "ImageObject", url: `${SITE_ORIGIN}/icon.png` },
        },
      },
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: SITE_ORIGIN },
          { "@type": "ListItem", position: 2, name: "Blog", item: `${SITE_ORIGIN}/blog` },
          { "@type": "ListItem", position: 3, name: post.title, item: url },
        ],
      },
    ],
  };

  return (
    <article className="mx-auto max-w-3xl">
      <JsonLd data={data} />
      <nav aria-label="Breadcrumb" className="mono text-xs uppercase tracking-widest text-muted">
        <Link href="/blog" className="text-accent hover:underline">
          Blog
        </Link>{" "}
        / {post.tag}
      </nav>
      <h1 className="mt-3 font-display text-3xl font-black leading-tight md:text-5xl">{post.title}</h1>
      <div className="mono mt-4 text-xs text-muted">
        <time dateTime={post.published}>{postDate(post.published)}</time>
        {post.updated && post.updated !== post.published && <> · updated {postDate(post.updated)}</>} ·{" "}
        {post.minutes} min read · by the Astrochimpz team
      </div>

      <div className="card relative mt-6 aspect-[16/9] overflow-hidden">
        <Image
          src={post.image.src}
          alt={post.image.alt}
          fill
          priority
          sizes="(min-width: 768px) 48rem, 100vw"
          className="object-cover"
          style={{ objectPosition: post.image.focus }}
        />
      </div>

      <post.Body />

      {post.token && (
        <p className="mt-8 border-t border-border/60 pt-4 text-xs leading-relaxed text-muted">
          $CHIMP is a utility and community token for use inside the Astrochimpz game. It is not an investment, a
          security or a share in any company, and nothing on this page is financial advice. Crypto and NFTs are
          volatile and you may lose all funds.{" "}
          <Link href="/legal" className="text-accent underline">
            Full disclaimer
          </Link>
        </p>
      )}

      <div className="card mt-10 flex flex-wrap items-center justify-between gap-4 p-5">
        <div className="min-w-0">
          <div className="font-display text-xl font-bold">Play Astroworld</div>
          <p className="mt-1 text-sm text-muted">Beta · free to play · no wallet needed</p>
        </div>
        <Link href="/astroworld" className="hud-btn">
          Fight now ▸
        </Link>
      </div>

      <section className="mt-12">
        <h2 className="font-display text-xl font-bold">More from the blog</h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {more.map((p) => (
            <Link
              key={p.slug}
              href={`/blog/${p.slug}`}
              className="card group flex min-w-0 flex-col p-4 transition-colors hover:border-accent/50"
            >
              <div className="mono text-[11px] uppercase tracking-widest text-accent">{p.tag}</div>
              <div className="mt-1 font-display text-sm font-bold leading-snug group-hover:text-accent">{p.title}</div>
            </Link>
          ))}
        </div>
      </section>
    </article>
  );
}
