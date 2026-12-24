"use client";

/**
 * The Feedback form inside the game: a few words to the founders, sent with
 * where the player was and what kind of device they are on (never anything
 * typed elsewhere). Stored by app/api/astroworld/feedback.
 */

import { useEffect, useRef, useState } from "react";
import { MessageSquareText, X } from "lucide-react";
import { SOCIAL_LINKS } from "@/lib/links";

export interface FeedbackContext {
  where: "door" | "arena" | "world";
  touch: boolean;
  quality: "high" | "low";
  online: boolean;
}

const MAX = 2000;

export function FeedbackForm({ context, onClose }: { context: FeedbackContext; onClose: () => void }) {
  const [message, setMessage] = useState("");
  const [contact, setContact] = useState("");
  const [state, setState] = useState<"writing" | "sending" | "sent">("writing");
  const [problem, setProblem] = useState("");
  const box = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    // A mouse held by the game cannot click a form.
    document.exitPointerLock?.();
    box.current?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const ready = message.trim().length >= 3 && state === "writing";
  const send = async () => {
    if (!ready) return;
    setState("sending");
    setProblem("");
    try {
      const res = await fetch("/api/astroworld/feedback", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ message, contact, context: { ...context, screen: `${window.innerWidth}x${window.innerHeight}` } }),
      });
      if (res.ok) {
        setState("sent");
        return;
      }
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setProblem(body?.error ?? "Could not send that. Try again in a minute.");
    } catch {
      setProblem("Could not reach the site. Check your connection and try again.");
    }
    setState("writing");
  };

  const field = "w-full rounded-md border border-white/20 bg-black/40 px-3 py-2 text-sm text-white placeholder:text-white/35 focus:border-amber-300 focus:outline-none";
  return (
    // touch-auto: the game's own root turns touch gestures off, and a form needs them.
    <div className="absolute inset-0 z-[70] flex touch-auto items-center justify-center bg-[#07051a]/80 p-3 backdrop-blur-sm" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="aw-feedback-title" className="gh-panel gh-panel-solid max-h-full w-full max-w-md select-text overflow-y-auto px-5 py-4 text-white short:px-4 short:py-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="gh-label text-fuchsia-300">Beta</div>
            <h2 id="aw-feedback-title" className="gh-title text-2xl italic">
              Tell the founders
            </h2>
          </div>
          <button type="button" onClick={onClose} className="gh-btn" aria-label="Close">
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {state === "sent" ? (
          <div className="mt-4">
            <p className="text-sm text-white/85">Sent. Thank you: every one of these gets read.</p>
            <p className="mt-2 text-xs text-white/55">
              Want to talk it over? Find us on{" "}
              {SOCIAL_LINKS.map((l, i) => (
                <span key={l.name}>
                  {i > 0 && (i === SOCIAL_LINKS.length - 1 ? " or " : ", ")}
                  <a href={l.href} target="_blank" rel="noopener noreferrer" className="font-semibold text-amber-300 underline-offset-2 hover:underline">
                    {l.name}
                  </a>
                </span>
              ))}
              .
            </p>
            <button type="button" onClick={onClose} className="gh-btn gh-gold mt-4">
              Back to the game
            </button>
          </div>
        ) : (
          <form
            className="mt-3 grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <label className="grid gap-1.5">
              <span className="text-xs text-white/70">What broke, what felt off, what you loved?</span>
              <textarea ref={box} value={message} onChange={(e) => setMessage(e.target.value.slice(0, MAX))} rows={5} className={`${field} resize-none short:h-20`} placeholder="The more exact, the faster we can fix it." />
            </label>
            <label className="grid gap-1.5">
              <span className="text-xs text-white/70">Where can we reach you? (optional)</span>
              <input type="text" value={contact} onChange={(e) => setContact(e.target.value.slice(0, 120))} className={field} placeholder="X, Telegram or email" autoComplete="off" />
            </label>
            {problem && (
              <p role="alert" className="text-xs font-semibold text-red-300">
                {problem}
              </p>
            )}
            <div className="flex items-center justify-between gap-3">
              <span className="text-[11px] leading-snug text-white/45">Sent with your device type and where you were in the game.</span>
              <button type="submit" disabled={!ready} className="gh-btn gh-gold shrink-0 disabled:opacity-40">
                {state === "sending" ? "Sending…" : "Send"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

/** The button that opens the form. `label` shows the word next to the icon. */
export function FeedbackButton({ onClick, label = false, className = "" }: { onClick: () => void; label?: boolean; className?: string }) {
  return (
    <button type="button" onClick={onClick} className={`gh-btn ${className}`} aria-label="Send feedback" title="Send feedback">
      <MessageSquareText className="h-4 w-4" aria-hidden="true" />
      {label && <span className="hidden sm:inline">Feedback</span>}
    </button>
  );
}
