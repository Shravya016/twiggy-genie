"use client";

import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useState } from "react";
import { CITIES, DIETS, Field, Input, NativeSelect, Textarea } from "@/components/auth-fields";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { api, getToken, type Profile } from "@/lib/api";

export default function ProfilePage() {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [pending, setPending] = useState(false);
  const [diet, setDiet] = useState("veg");
  const [city, setCity] = useState("Bengaluru");

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    api<{ profile: Profile }>("/api/profile")
      .then((result) => {
        setProfile(result.profile);
        setDiet(result.profile.diet ?? "veg");
        setCity(result.profile.city ?? "Bengaluru");
      })
      .catch((err: unknown) => {
        setError(err instanceof Error ? err.message : "Could not load the profile.");
      });
  }, [router]);

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile) {
      return;
    }
    setPending(true);
    setError(null);
    setSaved(false);
    const form = new FormData(event.currentTarget);
    const allergens = String(form.get("allergens") ?? "")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    const budgetRaw = String(form.get("budget") ?? "").trim();
    try {
      const result = await api<{ profile: Profile }>("/api/profile", {
        method: "PATCH",
        body: JSON.stringify({
          name: String(form.get("name") ?? ""),
          diet,
          city,
          allergens,
          budget: budgetRaw ? Number(budgetRaw) : null,
          deliveryAddress: String(form.get("deliveryAddress") ?? ""),
        }),
      });
      setProfile(result.profile);
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the profile.");
    } finally {
      setPending(false);
    }
  }

  if (!profile && !error) {
    return (
      <main className="mx-auto w-full max-w-lg px-4 py-10">
        <p>Loading your profile…</p>
      </main>
    );
  }

  if (!profile) {
    return (
      <main className="mx-auto w-full max-w-lg px-4 py-10">
        <p className="text-destructive">{error}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-lg flex-1 flex-col px-4 py-10">
      <Card>
        <CardHeader>
          <CardTitle>Your profile</CardTitle>
          <CardDescription>
            {profile.email ?? "Evaluation session"} · {profile.kind} user
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={onSubmit}>
            <Field id="name" label="Name">
              <Input id="name" name="name" required defaultValue={profile.name ?? ""} />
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
              <Input id="allergens" name="allergens" defaultValue={profile.allergens.join(", ")} />
            </Field>
            <Field id="budget" label="Default budget in rupees">
              <Input
                id="budget"
                name="budget"
                type="number"
                min={1}
                defaultValue={profile.budget ?? ""}
              />
            </Field>
            <Field id="deliveryAddress" label="Delivery address">
              <Textarea
                id="deliveryAddress"
                name="deliveryAddress"
                required={profile.kind === "human"}
                maxLength={300}
                defaultValue={profile.deliveryAddress ?? ""}
              />
            </Field>
            {error && <p className="text-sm text-destructive">{error}</p>}
            {saved && <p className="text-sm text-muted-foreground">Profile saved.</p>}
            <Button type="submit" disabled={pending}>
              {pending ? "Saving…" : "Save profile"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
