import type { ReactNode } from "react";

/** Shared typography for the legal pages (app/legal). */
export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="mt-12 scroll-mt-28">
      <h2 className="font-display text-2xl font-black md:text-3xl">{title}</h2>
      {children}
    </section>
  );
}

export function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="mt-8 font-display text-xl font-bold">{children}</h3>;
}

export function P({ children }: { children: ReactNode }) {
  return <p className="mt-3 leading-relaxed text-muted">{children}</p>;
}

export function List({ children }: { children: ReactNode }) {
  return <ul className="mt-2 list-disc space-y-2 pl-6 text-muted">{children}</ul>;
}

export const LEGAL_EMAIL = "austin@Astrochimpz.com";
export const LEGAL_UPDATED = "December 6, 2026";
