"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { API_URL, getToken } from "@/lib/api";

type HealthState = "loading" | "ok" | "error";

export default function HomePage() {
  const [health, setHealth] = useState<HealthState>("loading");
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    setSignedIn(Boolean(getToken()));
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
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-8 px-4 py-10">
      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">India AI Open · Round 2</Badge>
          <Badge variant="outline">Streamable HTTP MCP</Badge>
          <Badge variant="outline">Code-Level Guardrails</Badge>
        </div>
        <h1 className="max-w-3xl text-4xl font-semibold tracking-tight">
          Order food safely from Genie or any MCP-capable AI assistant.
        </h1>
        <p className="max-w-2xl text-muted-foreground">
          Twiggy Genie pairs a 120-restaurant, 3,000-dish commerce API with an authenticated
          Streamable HTTP MCP server and a streaming web agent. Diet, allergen, closed-restaurant,
          prompt-injection, and high-value order guardrails are enforced deterministically in code.
        </p>
        <div className="flex flex-wrap gap-3">
          {signedIn ? (
            <>
              <Link href="/chat">
                <Button>Open Genie Chat</Button>
              </Link>
              <Link href="/catalogue">
                <Button variant="outline">Browse Restaurants</Button>
              </Link>
              <Link href="/profile">
                <Button variant="ghost">Manage Safety Profile</Button>
              </Link>
            </>
          ) : (
            <>
              <Link href="/signup">
                <Button>Create an account</Button>
              </Link>
              <Link href="/login">
                <Button variant="outline">Log in</Button>
              </Link>
            </>
          )}
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>API &amp; MCP Health</CardTitle>
            <CardDescription>Live backend connectivity status.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            {health === "loading" && <p>Checking API…</p>}
            {health === "ok" && (
              <p className="font-medium text-emerald-600">
                API online · 120 restaurants &amp; 3,000 dishes ready · <code>/mcp</code> active
              </p>
            )}
            {health === "error" && (
              <p className="text-destructive">
                The API is not reachable. Start the backend on port 43124 and refresh.
              </p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Deterministic Guardrails</CardTitle>
            <CardDescription>Enforced in backend code, not just prompts.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Blocks allergen conflicts, enforces veg/Jain/eggetarian diets, rejects closed
            restaurants, requires cart-hashed confirmation IDs, double-checks orders above ₹2,000,
            and neutralizes prompt injections in restaurant data.
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>MCP Interoperability</CardTitle>
            <CardDescription>Works with Claude Desktop, Cursor, and MCP Inspector.</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            Mint an isolated token via <code>POST /api/eval/token</code> and send it as{" "}
            <code>Authorization: Bearer &lt;token&gt;</code> to <code>/mcp</code>.
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
