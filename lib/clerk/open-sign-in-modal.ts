"use client";

import { useCallback } from "react";
import { useClerk } from "@clerk/nextjs";

export function currentPageRedirectUrl() {
  if (typeof window === "undefined") return "/";
  return `${window.location.pathname}${window.location.search}`;
}

export function useOpenSignInModal() {
  const { openSignIn } = useClerk();
  return useCallback(
    (fallbackRedirectUrl?: string) => {
      openSignIn({ fallbackRedirectUrl: fallbackRedirectUrl ?? currentPageRedirectUrl() });
    },
    [openSignIn],
  );
}