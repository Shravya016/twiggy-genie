"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { API_URL } from "@/lib/api";

type HealthState = "loading" | "ok" | "error";

export default function HomePage() {
  const [health, setHealth] = useState<HealthState>("loading");

  useEffect(() => {
    fetch(`${API_URL}/health`)
      .then((response) => {
        if (!response.ok) {
          throw new Error("Health check failed");
        }
        return response.json();
      })
      .then(() => setHealth("ok"))
      .catch(() => setHealth("error"));
  }, []);

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-10">
      <section className="flex flex-col gap-4">
        <Badge variant="secondary">Gate A · Foundation</Badge>
        <h1 className="max-w-2xl text-4xl font-semibold tracking-tight">
          Order from Twiggy with your own account, then connect any MCP assistant.
        </h1>
        <p className="max-w-2xl text-muted-foreground">
          This build seeds the official catalogue of 120 restaurants and 3,000 dishes, keeps every
          cart isolated to one user, and exposes an authenticated Streamable HTTP MCP endpoint.
          Commerce tools and Genie chat arrive in later gates.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link href="/signup">
            <Button>Create an account</Button>
          </Link>
          <Link href="/login">
            <Button variant="outline">Log in</Button>
          </Link>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>API health</CardTitle>
            <CardDescription>The backend health endpoint does not require a token.</CardDescription>
          </CardHeader>
          <CardContent>
            {health === "loading" && <p>Checking the API…</p>}
            {health === "ok" && <p>The API is reachable.</p>}
            {health === "error" && (
              <p>The API is not reachable. Start the backend on port 43124 and refresh.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Your profile</CardTitle>
            <CardDescription>Diet, allergens, city, budget, and delivery address stay on the server.</CardDescription>
          </CardHeader>
          <CardContent>
            Sign up with email and password, then add diet, allergies, city, budget, and address on
            your profile when you need them.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>MCP access</CardTitle>
            <CardDescription>Assistants authenticate with a per-user bearer token.</CardDescription>
          </CardHeader>
          <CardContent>
            Evaluation clients call <code>POST /api/eval/token</code> and send the returned token to{" "}
            <code>/mcp</code>.
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
