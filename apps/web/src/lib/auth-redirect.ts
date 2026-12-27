import type { Profile } from "@/lib/api";

export function safeInternalPath(value: string | null | undefined): string | null {
  if (!value) return null;
  if (!value.startsWith("/") || value.startsWith("//") || value.startsWith("/login") || value.startsWith("/signup")) {
    return null;
  }
  return value;
}

export function loginHref(next?: string | null): string {
  const path = safeInternalPath(next);
  return path ? `/login?next=${encodeURIComponent(path)}` : "/login";
}

export function profileNeedsSetup(profile: Profile): boolean {
  return !profile.diet || !profile.allergensConfirmed || !profile.city;
}

export function postLoginPath(profile: Profile, next: string | null): string {
  const destination = safeInternalPath(next) ?? "/chat";
  if (profileNeedsSetup(profile) && destination !== "/profile") {
    return `/profile?next=${encodeURIComponent(destination)}`;
  }
  return destination;
}
