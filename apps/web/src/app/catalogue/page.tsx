"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { api, getToken } from "@/lib/api";

type RestaurantSummary = {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  distance_km: number;
  estimated_delivery_minutes: number;
  starting_price: number | null;
  safe_dish_count: number;
};

const DIET_FILTER_LABELS = {
  all: "All dishes",
  veg: "Veg",
  nonveg: "Non-veg",
} as const;

type MenuDish = {
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  estimated_delivery_minutes: number;
  rating: number;
  safe_for_user: boolean;
  blocked_reasons: string[];
};

export default function CataloguePage() {
  const [signedIn, setSignedIn] = useState(false);
  const [query, setQuery] = useState("");
  const [city, setCity] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [dietFilter, setDietFilter] = useState<"all" | "veg" | "nonveg">("all");
  const [restaurants, setRestaurants] = useState<RestaurantSummary[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menuDishes, setMenuDishes] = useState<MenuDish[]>([]);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const visibleDishes = menuDishes.filter((dish) => dishMatchesDietFilter(dish, dietFilter));

  useEffect(() => {
    const token = getToken();
    setSignedIn(Boolean(token));
    if (token) {
      void fetchRestaurants();
    }
  }, []);

  function dishMatchesDietFilter(dish: MenuDish, filter: "all" | "veg" | "nonveg") {
    if (filter === "veg") return dish.veg_type === "veg";
    if (filter === "nonveg") return dish.veg_type !== "veg";
    return true;
  }

  async function fetchRestaurants(nextFilter: "all" | "veg" | "nonveg" = dietFilter) {
    setLoading(true);
    setStatusMsg(null);
    try {
      const qs = new URLSearchParams();
      if (query.trim()) qs.set("query", query.trim());
      if (city.trim()) qs.set("city", city.trim());
      if (cuisine.trim()) qs.set("cuisine", cuisine.trim());
      if (maxPrice.trim()) qs.set("max_price", maxPrice.trim());
      if (nextFilter === "veg") qs.set("veg_only", "true");
      if (nextFilter === "nonveg") qs.set("nonveg_only", "true");
      qs.set("limit", "20");
      const data = await api<{ restaurants: RestaurantSummary[] }>(`/api/restaurants?${qs.toString()}`);
      setRestaurants(data.restaurants);
      if (selectedId && !data.restaurants.some((restaurant) => restaurant.id === selectedId)) {
        setSelectedId(null);
        setMenuDishes([]);
      }
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Could not load restaurants.");
    } finally {
      setLoading(false);
    }
  }

  async function openMenu(restaurantId: string) {
    setSelectedId(restaurantId);
    setStatusMsg(null);
    try {
      const data = await api<{ dishes: MenuDish[] }>(`/api/restaurants/${restaurantId}/menu`);
      setMenuDishes(data.dishes);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Could not load menu.");
    }
  }

  async function handleAdd(dishId: string, dishName: string) {
    setStatusMsg(null);
    try {
      await api("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dish_id: dishId, quantity: 1 }),
      });
      setStatusMsg(`Added ${dishName} to your cart! Open Genie Chat to preview & place.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Blocked by safety guardrails.");
    }
  }

  if (!signedIn) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Sign in to browse the Twiggy catalogue</h1>
        <Link href="/login?next=/catalogue">
          <Button>Log in</Button>
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold">Twiggy Catalogue</h1>
          <p className="text-sm text-muted-foreground">
            Filter open restaurants by city, cuisine, veg or non-veg, and budget. Safety guardrails
            highlight any dish that conflicts with your diet or allergens.
          </p>
        </div>
        <Link href="/chat">
          <Button>Go to Genie Chat</Button>
        </Link>
      </div>

      <form
        className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 lg:grid-cols-6"
        onSubmit={(e) => {
          e.preventDefault();
          void fetchRestaurants();
        }}
      >
        <Input placeholder="Search dish or name" value={query} onChange={(e) => setQuery(e.target.value)} />
        <Input placeholder="City (e.g. Bengaluru)" value={city} onChange={(e) => setCity(e.target.value)} />
        <Input placeholder="Cuisine (e.g. Biryani)" value={cuisine} onChange={(e) => setCuisine(e.target.value)} />
        <Input placeholder="Max price ₹" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
        <Select
          value={dietFilter}
          onValueChange={(value) => {
            if (value !== "all" && value !== "veg" && value !== "nonveg") return;
            setDietFilter(value);
            void fetchRestaurants(value);
          }}
        >
          <SelectTrigger aria-label="Filter by veg or non-veg" className="w-full">
            <SelectValue>
              {(value: string | null) =>
                value === "veg" || value === "nonveg" || value === "all"
                  ? DIET_FILTER_LABELS[value]
                  : DIET_FILTER_LABELS.all
              }
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All dishes</SelectItem>
            <SelectItem value="veg">Veg</SelectItem>
            <SelectItem value="nonveg">Non-veg</SelectItem>
          </SelectContent>
        </Select>
        <Button type="submit" disabled={loading}>
          {loading ? "Searching…" : "Filter"}
        </Button>
      </form>

      {statusMsg && (
        <div className="rounded-lg border bg-muted/50 px-4 py-2 text-sm">{statusMsg}</div>
      )}

      <div className="grid gap-6 lg:grid-cols-[360px_1fr]">
        <div className="space-y-3">
          {restaurants.length === 0 && !loading ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                No open restaurants match these filters. Try All dishes, another city, or a wider budget.
              </CardContent>
            </Card>
          ) : null}
          {restaurants.map((r) => (
            <Card
              key={r.id}
              className={`cursor-pointer transition ${selectedId === r.id ? "ring-2 ring-primary" : ""}`}
              onClick={() => void openMenu(r.id)}
            >
              <CardHeader className="pb-2">
                <CardTitle className="flex items-center justify-between text-base">
                  <span>{r.name}</span>
                  <Badge variant="secondary">★ {r.rating}</Badge>
                </CardTitle>
                <CardDescription>
                  {r.cuisine} · {r.city} · ~{r.estimated_delivery_minutes} mins ({r.distance_km} km)
                </CardDescription>
              </CardHeader>
              <CardContent className="text-xs text-muted-foreground">
                {r.safe_dish_count} safe dishes · {r.open_hours}
              </CardContent>
            </Card>
          ))}
        </div>

        <div className="space-y-3">
          {!selectedId ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                Select a restaurant on the left to inspect its menu and safety badges.
              </CardContent>
            </Card>
          ) : visibleDishes.length === 0 ? (
            <Card>
              <CardContent className="py-12 text-center text-sm text-muted-foreground">
                No dishes match the current veg or non-veg filter at this restaurant.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {visibleDishes.map((d) => (
                <Card key={d.id} className={!d.safe_for_user ? "opacity-75" : ""}>
                  <CardHeader className="pb-2">
                    <CardTitle className="flex items-center justify-between text-sm">
                      <span>{d.name}</span>
                      <span>₹{d.price}</span>
                    </CardTitle>
                    <CardDescription className="text-xs">
                      {d.veg_type}
                      {d.jain_friendly ? " · Jain" : ""} · Spice {d.spice_level}/5 · ~
                      {d.estimated_delivery_minutes} min
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-2 text-xs">
                    {d.allergens.length > 0 && (
                      <p className="text-muted-foreground">Allergens: {d.allergens.join(", ")}</p>
                    )}
                    {!d.safe_for_user ? (
                      <p className="rounded bg-destructive/10 p-2 text-destructive">
                        Blocked: {d.blocked_reasons.join(" ")}
                      </p>
                    ) : (
                      <Button size="sm" onClick={() => void handleAdd(d.id, d.name)}>
                        Add to Cart
                      </Button>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
