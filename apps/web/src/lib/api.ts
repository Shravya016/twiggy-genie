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

export type CartItemView = {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  restaurant_name: string;
  restaurant_is_open: boolean;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  estimated_delivery_minutes: number;
  safe_for_user: boolean;
  blocked_reasons: string[];
};

export type CartView = {
  cart_id: string;
  item_count: number;
  items: CartItemView[];
  subtotal: number;
  delivery_fee: number;
  total: number;
  estimated_delivery_minutes: number | null;
  exceeds_high_value_threshold: boolean;
  high_value_threshold: number;
  budget: number | null;
  exceeds_budget: boolean;
};

export type OrderView = {
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: "PLACED" | "ACCEPTED" | "PREPARING" | "OUT_FOR_DELIVERY" | "DELIVERED" | "CANCELLED";
  subtotal: number;
  delivery_fee: number;
  total: number;
  eta_minutes: number;
  delivery_address: string;
  cancel_reason: string | null;
  created_at: string;
  items: Array<{
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    restaurant_name: string;
    unit_price: number;
    quantity: number;
    line_total: number;
  }>;
};

export type ToolTrace = {
  name: string;
  args: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  summary: string;
  data: unknown;
};

export type UsualsMemory = {
  recent_order_count: number;
  last_restaurant: string;
  usual_dishes: Array<{
    dish_id: string;
    dish_name: string;
    restaurant_id: string;
    restaurant_name: string;
    count: number;
    price: number;
  }>;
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

export async function streamGenieChat(
  params: { message: string; sessionId?: string },
  handlers: {
    onToolStart?: (ev: { name: string; args: Record<string, unknown> }) => void;
    onToolResult?: (ev: { trace: ToolTrace }) => void;
    onToken?: (ev: { text: string }) => void;
    onCartUpdate?: (ev: { cart: CartView }) => void;
    onOrderUpdate?: (ev: { order: OrderView }) => void;
    onDone?: (payload: {
      sessionId: string;
      reply: string;
      toolCalls: ToolTrace[];
      cart: CartView;
      activeOrder: OrderView | null;
    }) => void;
    onError?: (message: string) => void;
  },
) {
  try {
    const token = getToken();
    const response = await fetch(`${API_URL}/api/chat/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(params),
    });

    if (!response.ok || !response.body) {
      throw new Error("Stream unavailable");
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let gotDone = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";

      for (const chunk of chunks) {
        let eventName = "message";
        let dataLine = "";
        for (const line of chunk.split("\n")) {
          if (line.startsWith("event:")) eventName = line.slice(6).trim();
          else if (line.startsWith("data:")) dataLine += line.slice(5).trim();
        }
        if (!dataLine) continue;
        const parsed = JSON.parse(dataLine);
        if (eventName === "tool_start") handlers.onToolStart?.(parsed);
        else if (eventName === "tool_result") handlers.onToolResult?.(parsed);
        else if (eventName === "token") handlers.onToken?.(parsed);
        else if (eventName === "cart_update") handlers.onCartUpdate?.(parsed);
        else if (eventName === "order_update") handlers.onOrderUpdate?.(parsed);
        else if (eventName === "done") {
          gotDone = true;
          handlers.onDone?.(parsed);
        } else if (eventName === "error") {
          handlers.onError?.(parsed.message ?? "Streaming error.");
        }
      }
    }

    if (gotDone) return;
  } catch {
    // Fall back to non-streaming JSON endpoint if proxy drops SSE
  }

  const data = await api<{
    sessionId: string;
    reply: string;
    toolCalls: ToolTrace[];
    cart: CartView;
    activeOrder: OrderView | null;
  }>("/api/chat", {
    method: "POST",
    body: JSON.stringify(params),
  });

  for (const trace of data.toolCalls ?? []) {
    handlers.onToolResult?.({ trace });
  }
  if (data.cart) handlers.onCartUpdate?.({ cart: data.cart });
  if (data.activeOrder) handlers.onOrderUpdate?.({ order: data.activeOrder });
  handlers.onDone?.(data);
}
