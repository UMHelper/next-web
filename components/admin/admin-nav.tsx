"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_ITEMS = [
  { href: "/admin", label: "Dashboard" },
  { href: "/admin/reports", label: "Reports" },
  { href: "/admin/comments", label: "Comments" },
  { href: "/admin/courses", label: "Courses" },
  { href: "/admin/update", label: "Update", platformOnly: true },
  { href: "/admin/notes", label: "Course Notes" },
  { href: "/admin/admins", label: "Admins", platformOnly: true },
  { href: "/admin/assistant", label: "AI Assistant" },
  { href: "/admin/assistant/reports", label: "AI Reports" },
];

export default function AdminNav({ isPlatformAdmin }: { isPlatformAdmin: boolean }) {
  const pathname = usePathname();

  return (
    <nav className="-mx-3 mb-4 flex gap-1 overflow-x-auto border-b px-3 pb-2 text-sm sm:mx-0 sm:mb-6 sm:px-0">
      {NAV_ITEMS.filter((item) => !item.platformOnly || isPlatformAdmin).map((item) => {
        const active =
          item.href === "/admin"
            ? pathname === item.href
            : item.href === "/admin/assistant"
              ? pathname === "/admin/assistant"
              : pathname.startsWith(item.href);

        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`shrink-0 ${
              active
                ? "rounded bg-brand/10 px-3 py-2 font-medium text-brand-strong"
                : "rounded px-3 py-2 text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
