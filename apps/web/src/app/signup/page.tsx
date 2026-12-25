"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { CITIES, DIETS, Field, Input, NativeSelect, Textarea } from "@/components/auth-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, setToken, type Profile } from "@/lib/api";

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("Bengaluru");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const form = new FormData(event.currentTarget);
    const allergens = String(form.get("allergens") ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const budgetRaw = String(form.get("budget") ?? "").trim();

    try {
      const result = await api<{ token: string; profile: Profile }>("/api/auth/signup", {
        method: "POST",
        body: JSON.stringify({
          email: String(form.get("email") ?? ""),
          password: String(form.get("password") ?? ""),
          name: String(form.get("name") ?? ""),
          diet,
          city,
          allergens,
          budget: budgetRaw ? Number(budgetRaw) : null,
          deliveryAddress: String(form.get("deliveryAddress") ?? ""),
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
            Your diet, allergens, city, budget, and delivery address stay on your profile.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={onSubmit}>
            <Field id="name" label="Name">
              <Input id="name" name="name" required maxLength={80} />
            </Field>
            <Field id="email" label="Email">
              <Input id="email" name="email" type="email" required />
            </Field>
            <Field id="password" label="Password">
              <Input id="password" name="password" type="password" required minLength={8} />
            </Field>
            <Field id="diet" label="Diet">
              <NativeSelect id="diet" value={diet} onChange={setDiet}>
                {DIETS.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="city" label="City">
              <NativeSelect id="city" value={city} onChange={setCity}>
                {CITIES.map((item) => (
                  <option key={item} value={item}>
                    {item}
                  </option>
                ))}
              </NativeSelect>
            </Field>
            <Field id="allergens" label="Allergens (comma separated)">
              <Input id="allergens" name="allergens" placeholder="peanut, dairy" />
            </Field>
            <Field id="budget" label="Default budget in rupees">
              <Input id="budget" name="budget" type="number" min={1} placeholder="500" />
            </Field>
            <Field id="deliveryAddress" label="Delivery address">
              <Textarea id="deliveryAddress" name="deliveryAddress" required maxLength={300} />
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
