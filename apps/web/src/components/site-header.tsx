"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { clearToken, getToken } from "@/lib/api";

export function SiteHeader() {
  const pathname = usePathname();
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    const sync = () => setSignedIn(Boolean(getToken()));
    sync();
    window.addEventListener("twiggy-auth", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("twiggy-auth", sync);
      window.removeEventListener("storage", sync);
    };
  }, [pathname]);

  return (
    <header className="border-b bg-card">
      <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-4">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <span>Twiggy Genie</span>
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            MCP
          </span>
        </Link>
        <nav className="flex items-center gap-2">
          {signedIn ? (
            <>
              <Link href="/chat">
                <Button variant={pathname === "/chat" ? "default" : "ghost"}>Genie Chat</Button>
              </Link>
              <Link href="/catalogue">
                <Button variant={pathname === "/catalogue" ? "default" : "ghost"}>Catalogue</Button>
              </Link>
              <Link href="/profile">
                <Button variant={pathname === "/profile" ? "default" : "ghost"}>Profile</Button>
              </Link>
              <Button
                variant="outline"
                onClick={() => {
                  clearToken();
                  window.location.href = "/";
                }}
              >
                Log out
              </Button>
            </>
          ) : (
            <>
              <Link href="/login">
                <Button variant="ghost">Log in</Button>
              </Link>
              <Link href="/signup">
                <Button>Sign up</Button>
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
