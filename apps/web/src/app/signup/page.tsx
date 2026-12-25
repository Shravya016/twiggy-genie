"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { Field, Input } from "@/components/auth-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, setToken, type Profile } from "@/lib/api";

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();

    try {
      const result = await api<{ token: string; profile: Profile }>("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          email: String(form.get("email") ?? ""),
          password: String(form.get("password") ?? ""),
          name: name || null,
        }),
      });
      setToken(result.token);
      router.push("/profile");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the account.");
    } finally {
      setPending(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Create your Twiggy account</CardTitle>
          <CardDescription>
            Start with email and password. Diet, allergies, city, budget, and address can wait until
            you need them.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={onSubmit}>
            <Field id="email" label="Email">
              <Input id="email" name="email" type="email" required />
            </Field>
            <Field id="password" label="Password">
              <Input id="password" name="password" type="password" required minLength={8} />
            </Field>
            <Field id="name" label="Name (optional)">
              <Input id="name" name="name" maxLength={80} />
            </Field>
            {error && <p className="text-sm text-destructive">{error}</p>}
            <Button type="submit" disabled={pending}>
              {pending ? "Creating account…" : "Sign up"}
            </Button>
            <p className="text-sm text-muted-foreground">
              Already have an account? <Link href="/login">Log in</Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
