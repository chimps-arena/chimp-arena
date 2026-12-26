"use client";

/**
 * The game's safety net for downloads. Wrap anything that loads a model or
 * texture: if the file fails to download or parse, `fallback` is shown (a
 * code-built stand-in, or nothing) instead of the whole page failing with
 * "This page couldn't load". Suspense still works through it while loading.
 *
 * A failure is tried again, twice: after 3 seconds and after 10 more. On a
 * phone most failures are a download cut short, and the same file arrives
 * whole a moment later. Without this the stand-in stayed for the whole visit.
 */
import { Component, type ReactNode } from "react";
import { useGLTF, useTexture } from "@react-three/drei";
import { takeFailed } from "./scene-ready";

const RETRY_AFTER_MS = [3000, 10_000];

/** Forget the failed files, so that asking for them again downloads them again (a failure is otherwise remembered for good). */
function forgetFailed() {
  for (const url of takeFailed()) {
    if (/\.glb(\?|$)/i.test(url)) useGLTF.clear(url);
    else useTexture.clear(url);
  }
}

/** Shows `fallback` instead of crashing the game when a model fails to download or parse, and tries the download again. */
export class ModelErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode; what?: string }, { failed: boolean }> {
  state = { failed: false };
  private tries = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(err: unknown) {
    const wait = RETRY_AFTER_MS[this.tries];
    console.warn(`[astroworld] ${this.props.what ?? "character model"} failed to load, using the stand-in${wait ? ` and trying again in ${wait / 1000} s` : ""}`, err);
    if (!wait) return;
    this.tries++;
    this.timer = setTimeout(() => {
      this.timer = null;
      forgetFailed();
      this.setState({ failed: false });
    }, wait);
  }
  componentWillUnmount() {
    if (this.timer) clearTimeout(this.timer);
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
