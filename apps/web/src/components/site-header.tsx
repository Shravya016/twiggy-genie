"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { clearToken, getToken } from "@/lib/api";
import { loginHref } from "@/lib/auth-redirect";

const CHAT_SESSION_KEY = "twiggy_chat_session";

export function SiteHeader() {
  const pathname = usePathname();
  const router = useRouter();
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
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex min-w-0 items-center gap-2 text-lg font-semibold tracking-tight">
          <span className="truncate">Twiggy Genie</span>
          <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            MCP
          </span>
        </Link>
        <nav className="flex max-w-full flex-wrap items-center gap-1 sm:gap-2">
          {signedIn ? (
            <>
              <Link href="/chat">
                <Button size="sm" variant={pathname === "/chat" ? "default" : "ghost"}>
                  Genie Chat
                </Button>
              </Link>
              <Link href="/catalogue">
                <Button size="sm" variant={pathname === "/catalogue" ? "default" : "ghost"}>
                  Catalogue
                </Button>
              </Link>
              <Link href="/profile">
                <Button size="sm" variant={pathname === "/profile" ? "default" : "ghost"}>
                  Profile
                </Button>
              </Link>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  clearToken();
                  window.localStorage.removeItem(CHAT_SESSION_KEY);
                  router.push("/");
                }}
              >
                Log out
              </Button>
            </>
          ) : (
            <>
              <Link href={loginHref(pathname === "/" ? "/chat" : pathname)}>
                <Button size="sm" variant="ghost">
                  Log in
                </Button>
              </Link>
              <Link href="/signup">
                <Button size="sm">Sign up</Button>
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
