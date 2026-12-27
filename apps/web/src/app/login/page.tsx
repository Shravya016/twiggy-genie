"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { Field, Input } from "@/components/auth-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, getToken, setToken, type Profile } from "@/lib/api";
import { postLoginPath, safeInternalPath } from "@/lib/auth-redirect";

function requestedNextPath(): string | null {
  if (typeof window === "undefined") return null;
  return safeInternalPath(new URLSearchParams(window.location.search).get("next"));
}

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!getToken()) return;
    api<{ profile: Profile }>("/api/profile")
      .then((result) => {
        router.replace(postLoginPath(result.profile, requestedNextPath()));
      })
      .catch(() => {
        // Stay on the login form if the saved token is no longer valid.
      });
  }, [router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    try {
      const result = await api<{ token: string; profile: Profile }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: String(form.get("email") ?? ""),
          password: String(form.get("password") ?? ""),
        }),
      });
      setToken(result.token);
      router.replace(postLoginPath(result.profile, requestedNextPath()));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not log in.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Log in</CardTitle>
          <CardDescription>Use the email and password from signup.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={onSubmit}>
            <Field id="email" label="Email">
              <Input id="email" name="email" type="email" required />
            </Field>
            <Field id="password" label="Password">
              <Input id="password" name="password" type="password" required />
            </Field>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={pending}>
              {pending ? "Signing in…" : "Log in"}
            </Button>
            <p className="text-sm text-muted-foreground">
              Need an account? <Link href="/signup">Sign up</Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
