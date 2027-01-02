import type { ReactNode } from "react";
import Link from "next/link";

/**
 * The few building blocks a blog post is written with (lib/blog/posts).
 * Posts use these and nothing else, so every post reads the same way and a
 * restyle happens here once.
 */
export function H2({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <h2 id={id} className="mt-10 scroll-mt-28 font-display text-2xl font-black leading-tight md:text-3xl">
      {children}
    </h2>
  );
}

export function H3({ children }: { children: ReactNode }) {
  return <h3 className="mt-7 font-display text-lg font-bold">{children}</h3>;
}

export function P({ children }: { children: ReactNode }) {
  return <p className="mt-4 leading-relaxed text-muted">{children}</p>;
}

/** The post's opening lines: the answer first, a little larger. */
export function Lead({ children }: { children: ReactNode }) {
  return <p className="mt-6 text-lg leading-relaxed text-foreground">{children}</p>;
}

export function UL({ children }: { children: ReactNode }) {
  return <ul className="mt-4 list-disc space-y-2 pl-6 leading-relaxed text-muted">{children}</ul>;
}

/** Numbered steps, for the how-to posts. */
export function Steps({ children }: { children: ReactNode }) {
  return <ol className="mt-4 list-decimal space-y-3 pl-6 leading-relaxed text-muted marker:font-bold marker:text-accent">{children}</ol>;
}

export function B({ children }: { children: ReactNode }) {
  return <b className="font-semibold text-foreground">{children}</b>;
}

/** A link. Site paths stay in the tab; anything else opens a new one. */
export function A({ href, children }: { href: string; children: ReactNode }) {
  const cls = "text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent";
  if (href.startsWith("/") || href.startsWith("#")) {
    return (
      <Link href={href} className={cls}>
        {children}
      </Link>
    );
  }
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cls}>
      {children}
    </a>
  );
}

/** A boxed aside: a warning, a rule worth remembering, or the short version. */
export function Note({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="card mt-6 p-5">
      <div className="mono text-xs uppercase tracking-widest text-accent">{title}</div>
      <div className="mt-2 text-sm leading-relaxed text-muted [&>p+p]:mt-2">{children}</div>
    </aside>
  );
}

/** Two columns of label and value. Stacks on a phone, so nothing runs off the side. */
export function Facts({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="card mt-6 divide-y divide-border/60 px-5">
      {rows.map(([label, value]) => (
        <div key={label} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-baseline sm:gap-6">
          <dt className="mono shrink-0 text-xs uppercase tracking-widest text-muted sm:w-44">{label}</dt>
          <dd className="min-w-0 break-words text-sm text-foreground">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Something long that must be copied exactly, like a token address. Wraps instead of pushing the page wide. */
export function Code({ children }: { children: ReactNode }) {
  return <code className="mono break-all rounded bg-white/5 px-1.5 py-0.5 text-[0.85em] text-foreground">{children}</code>;
}
