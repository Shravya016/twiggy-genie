export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

export type Profile = {
  id: string;
  email: string | null;
  kind: "human" | "eval";
  name: string | null;
  diet: "veg" | "jain" | "eggetarian" | "nonveg" | null;
  allergens: string[] | null;
  allergensConfirmed: boolean;
  city: string | null;
  budget: number | null;
  deliveryAddress: string | null;
};

const TOKEN_KEY = "twiggy_token";

export function getToken(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  return window.localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  window.localStorage.setItem(TOKEN_KEY, token);
  window.dispatchEvent(new Event("twiggy-auth"));
}

export function clearToken() {
  window.localStorage.removeItem(TOKEN_KEY);
  window.dispatchEvent(new Event("twiggy-auth"));
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }
  const response = await fetch(`${API_URL}${path}`, { ...init, headers });
  const body = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
  } & T;
  if (!response.ok) {
    throw new Error(body.error?.message ?? "Request failed.");
  }
  return body;
}
