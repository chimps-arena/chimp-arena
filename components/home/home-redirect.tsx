"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/components/session-provider";

/** Signed-in players skip the landing page and go straight to Mission Control. */
export function HomeRedirect() {
  const { me, loading } = useSession();
  const router = useRouter();
  useEffect(() => {
    if (!loading && me?.player) router.replace("/dashboard");
  }, [loading, me, router]);
  return null;
}
