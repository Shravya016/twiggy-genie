"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Mic,
  MicOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  Trash2,
  Volume2,
  VolumeX,
  Wrench,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  api,
  API_URL,
  type CartView,
  getToken,
  type OrderView,
  type Profile,
  streamGenieChat,
  type ToolTrace,
  type UsualsMemory,
} from "@/lib/api";

type ChatMessageItem = {
  id: string;
  role: "user" | "assistant";
  content: string;
  toolCalls?: ToolTrace[];
  pendingTools?: Array<{ name: string; args: Record<string, unknown> }>;
};

const CHAT_SESSION_KEY = "twiggy_chat_session";

function ChatInlineText({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*\n]+\*|_[^_\n]+_)/g);
  return (
    <>
      {parts.map((part, index) => {
        if (
          (part.startsWith("**") && part.endsWith("**") && part.length > 4) ||
          (part.startsWith("__") && part.endsWith("__") && part.length > 4)
        ) {
          return <strong key={index}>{part.slice(2, -2)}</strong>;
        }
        if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
          return <span key={index}>{part.slice(1, -1)}</span>;
        }
        if (
          ((part.startsWith("*") && part.endsWith("*")) || (part.startsWith("_") && part.endsWith("_"))) &&
          part.length > 2
        ) {
          return <em key={index}>{part.slice(1, -1)}</em>;
        }
        return (
          <span key={index}>
            {part.replace(/\*\*/g, "").replace(/__/g, "").replace(/`/g, "").replace(/^#{1,6}\s+/, "")}
          </span>
        );
      })}
    </>
  );
}

function ChatFormattedText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <>
      {lines.map((line, index) => {
        const heading = line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
        const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
        const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
        const content = heading?.[1] ?? bullet?.[1] ?? numbered?.[1] ?? line;
        return (
          <span key={index} className={`block min-h-[1.25em] ${heading ? "font-semibold" : ""}`}>
            {bullet || numbered ? (
              <>
                <span aria-hidden="true">{numbered ? `${numbered[0].trim().split(/\s+/)[0]} ` : "• "}</span>
                <ChatInlineText text={content} />
              </>
            ) : (
              <ChatInlineText text={content} />
            )}
          </span>
        );
      })}
    </>
  );
}

const ORDER_STEPS: Array<OrderView["status"]> = [
  "PLACED",
  "ACCEPTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
];

function getTimePrompts(diet?: Profile["diet"]): string[] {
  const hour = new Date().getHours();
  const vegetarian = diet === "veg" || diet === "jain";
  if (hour >= 6 && hour < 11) {
    return [
      "Order a light South Indian breakfast under ₹300",
      "Kuch spicy aur veg bhejo 300 ke andar",
      "What's the fastest breakfast in 30 minutes?",
    ];
  }
  if (hour >= 11 && hour < 16) {
    return [
      "Order something spicy under ₹300 that arrives in 30 minutes",
      diet === "jain" ? "Get me a light Jain lunch" : "Get me a light veg lunch",
      "Kuch tasty veg lunch 350 ke andar bhejo",
    ];
  }
  return [
    "Order something spicy under ₹300 that arrives in 30 minutes",
    "Kuch spicy aur veg bhejo 300 ke andar",
    vegetarian ? "Paneer biryani for two" : "Chicken biryani for two",
  ];
}

export default function GenieChatPage() {
  const [signedIn, setSignedIn] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [cart, setCart] = useState<CartView | null>(null);
  const [activeOrder, setActiveOrder] = useState<OrderView | null>(null);
  const [usuals, setUsuals] = useState<UsualsMemory | null>(null);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [historyReady, setHistoryReady] = useState(false);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const [voiceReply, setVoiceReply] = useState(false);
  const [listening, setListening] = useState(false);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const orderStreamAbortRef = useRef<AbortController | null>(null);
  const activeOrderRef = useRef<OrderView | null>(null);
  activeOrderRef.current = activeOrder;
  const trackedOrderId = activeOrder?.order_id ?? null;
  const [quickPrompts, setQuickPrompts] = useState<string[]>([
    "Order something spicy under ₹300 that arrives in 30 minutes",
    "Kuch spicy aur veg bhejo 300 ke andar",
    "Chicken biryani for two",
  ]);

  useEffect(() => {
    setQuickPrompts(getTimePrompts());
    const token = getToken();
    if (!token) {
      setSignedIn(false);
      return;
    }
    setSignedIn(true);

    Promise.all([
      api<{ profile: Profile }>("/api/profile"),
      api<{ cart: CartView }>("/api/cart"),
      api<{ orders: OrderView[] }>("/api/orders?limit=5"),
      api<{ memory: UsualsMemory | null }>("/api/memory/usuals"),
      api<{
        sessions: Array<{
          id: string;
          messages: Array<{
            id: string;
            role: string;
            content: string;
            toolCalls?: ToolTrace[] | null;
          }>;
        }>;
      }>("/api/chat/sessions"),
    ])
      .then(([p, c, o, m, history]) => {
        setProfile(p.profile);
        setQuickPrompts(getTimePrompts(p.profile.diet));
        setCart(c.cart);
        if (o.orders.length > 0) {
          setActiveOrder(o.orders[0]!);
        }
        setUsuals(m.memory);
        const storedId = window.localStorage.getItem(CHAT_SESSION_KEY);
        const session =
          history.sessions.find((item) => item.id === storedId) ??
          history.sessions.find((item) => item.messages.length > 0) ??
          null;
        if (session) {
          setSessionId(session.id);
          window.localStorage.setItem(CHAT_SESSION_KEY, session.id);
          setMessages(
            session.messages.map((message) => ({
              id: message.id,
              role: message.role === "assistant" ? "assistant" : "user",
              content: message.content,
              toolCalls: Array.isArray(message.toolCalls) ? message.toolCalls : undefined,
            })),
          );
        }
        setHistoryReady(true);
      })
      .catch((err) => {
        setHistoryReady(true);
        setError(err instanceof Error ? err.message : "Could not load your Genie workspace.");
      });
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  // G3: Live order tracking over SSE, with polling if the stream drops
  useEffect(() => {
    orderStreamAbortRef.current?.abort();
    const orderId = trackedOrderId;
    if (!orderId) return;

    const token = getToken();
    if (!token) return;
    const controller = new AbortController();
    orderStreamAbortRef.current = controller;
    let stopped = false;

    const applyOrder = (updated: OrderView) => {
      if (!stopped && updated.order_id === orderId) {
        setActiveOrder(updated);
      }
    };

    const refreshOrder = async () => {
      try {
        const latest = await api<{ order: OrderView }>(`/api/orders/${orderId}`);
        applyOrder(latest.order);
      } catch {
        // Keep the last known tracker state if a refresh fails.
      }
    };

    const readStream = async () => {
      while (!stopped && !controller.signal.aborted) {
        const current = activeOrderRef.current;
        if (current?.status === "DELIVERED" || current?.status === "CANCELLED") return;
        try {
          const res = await fetch(`${API_URL}/api/orders/${orderId}/stream`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: controller.signal,
          });
          if (!res.ok || !res.body) {
            await refreshOrder();
            await new Promise((resolve) => setTimeout(resolve, 3000));
            continue;
          }
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = "";
          while (!stopped) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const chunks = buffer.split("\n\n");
            buffer = chunks.pop() ?? "";
            for (const chunk of chunks) {
              const dataLine = chunk
                .split("\n")
                .find((line) => line.startsWith("data:"))
                ?.slice(5)
                .trim();
              if (!dataLine) continue;
              applyOrder(JSON.parse(dataLine) as OrderView);
            }
          }
        } catch {
          if (controller.signal.aborted || stopped) return;
        }
        await refreshOrder();
        if (stopped) return;
        await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    };

    void readStream();
    const poll = window.setInterval(() => {
      const current = activeOrderRef.current;
      if (!current || current.status === "DELIVERED" || current.status === "CANCELLED") return;
      void refreshOrder();
    }, 4000);

    return () => {
      stopped = true;
      controller.abort();
      window.clearInterval(poll);
    };
  }, [trackedOrderId]);

  function speak(text: string) {
    if (!voiceReply || typeof window === "undefined" || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text.replace(/[*`#]/g, ""));
    utterance.lang = "en-IN";
    window.speechSynthesis.speak(utterance);
  }

  function startVoiceInput() {
    if (typeof window === "undefined") return;
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError("Voice input requires a browser with Web Speech API support (Chrome or Edge).");
      return;
    }

    const recognition = new SpeechRec() as {
      lang: string;
      interimResults: boolean;
      onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    recognition.lang = "en-IN";
    recognition.interimResults = false;
    setListening(true);
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      if (transcript) {
        setInput(transcript);
        void sendMessage(transcript);
      }
    };
    recognition.onerror = () => setListening(false);
    recognition.onend = () => setListening(false);
    recognition.start();
  }

  async function sendMessage(textOverride?: string) {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || sending) return;

    setError(null);
    setInput("");
    setSending(true);

    const userMsgId = `u_${Date.now()}`;
    const assistantMsgId = `a_${Date.now() + 1}`;

    setMessages((prev) => [
      ...prev,
      { id: userMsgId, role: "user", content: trimmed },
      { id: assistantMsgId, role: "assistant", content: "", toolCalls: [], pendingTools: [] },
    ]);

    try {
      await streamGenieChat(
        { message: trimmed, sessionId },
        {
          onToolStart: (ev) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? { ...m, pendingTools: [...(m.pendingTools ?? []), ev] }
                  : m,
              ),
            );
          },
          onToolResult: ({ trace }) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      pendingTools: (m.pendingTools ?? []).slice(1),
                      toolCalls: [...(m.toolCalls ?? []), trace],
                    }
                  : m,
              ),
            );
          },
          onToken: ({ text }) => {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId ? { ...m, content: `${m.content}${text}` } : m,
              ),
            );
          },
          onCartUpdate: ({ cart: nextCart }) => setCart(nextCart),
          onOrderUpdate: ({ order }) => setActiveOrder(order),
          onDone: (payload) => {
            setSessionId(payload.sessionId);
            window.localStorage.setItem(CHAT_SESSION_KEY, payload.sessionId);
            setCart(payload.cart);
            if (payload.activeOrder) setActiveOrder(payload.activeOrder);
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantMsgId
                  ? {
                      ...m,
                      content: payload.reply,
                      toolCalls: payload.toolCalls,
                      pendingTools: [],
                    }
                  : m,
              ),
            );
            speak(payload.reply);
          },
          onError: (msg) => setError(msg),
        },
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to reach Genie.";
      setError(msg);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === assistantMsgId
            ? { ...m, content: `Sorry, something went wrong: ${msg}`, pendingTools: [] }
            : m,
        ),
      );
    } finally {
      setSending(false);
    }
  }

  async function updateCartQty(dishId: string, quantity: number) {
    try {
      const res = await api<{ cart: CartView }>("/api/cart/items", {
        method: "POST",
        body: JSON.stringify({ dish_id: dishId, quantity, replace: true }),
      });
      setCart(res.cart);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update cart.");
    }
  }

  async function handleCancelOrder() {
    if (!activeOrder) return;
    try {
      const res = await api<{ order: OrderView }>(`/api/orders/${activeOrder.order_id}/cancel`, {
        method: "POST",
        body: JSON.stringify({ reason: "Cancelled from Genie live tracker" }),
      });
      setActiveOrder(res.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel order.");
    }
  }

  if (!signedIn) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold">Sign in to order with Twiggy Genie</h1>
        <p className="text-muted-foreground">
          Genie uses your personal diet, allergen, city, and budget profile to enforce code-level
          guardrails on every order.
        </p>
        <div className="flex gap-3">
          <Link href="/login?next=/chat">
            <Button>Log in</Button>
          </Link>
          <Link href="/signup">
            <Button variant="outline">Create account</Button>
          </Link>
        </div>
      </main>
    );
  }

  const activeStepIndex = activeOrder ? ORDER_STEPS.indexOf(activeOrder.status) : -1;

  return (
    <main className="mx-auto grid w-full max-w-6xl flex-1 gap-6 overflow-x-hidden px-4 py-6 lg:grid-cols-[1fr_360px]">
      {/* Left: Streaming Genie Chat */}
      <section className="flex min-h-[72vh] min-w-0 flex-col rounded-xl border bg-card shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div>
            <h1 className="flex items-center gap-2 text-lg font-semibold">
              <Sparkles className="h-4 w-4 text-primary" />
              Genie Food Agent
            </h1>
            <p className="text-xs text-muted-foreground">
              {profile?.city ?? "City unset"} · Diet: {profile?.diet ?? "Unset"} · Allergens:{" "}
              {profile?.allergensConfirmed
                ? profile.allergens && profile.allergens.length > 0
                  ? profile.allergens.join(", ")
                  : "None"
                : "Unknown"}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={voiceReply ? "default" : "outline"}
              onClick={() => setVoiceReply((v) => !v)}
              title="Toggle voice replies"
            >
              {voiceReply ? <Volume2 className="mr-1 h-4 w-4" /> : <VolumeX className="mr-1 h-4 w-4" />}
              Voice {voiceReply ? "On" : "Off"}
            </Button>
            <Link href="/profile">
              <Button size="sm" variant="ghost">
                Edit profile
              </Button>
            </Link>
          </div>
        </div>

        {profile && (!profile.diet || !profile.allergensConfirmed || !profile.city) ? (
          <div className="border-b bg-amber-50 px-4 py-2 text-xs text-amber-950">
            Finish{" "}
            <Link href="/profile" className="font-medium underline">
              your profile
            </Link>{" "}
            before ordering. Unknown allergies are not treated as no allergies, so Genie can search
            but will not add dishes until diet and allergens are confirmed.
          </div>
        ) : null}

        {/* G2: Preference memory strip */}
        {usuals && usuals.usual_dishes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-4 py-2 text-xs">
            <span className="font-medium text-muted-foreground">Your usuals:</span>
            {usuals.usual_dishes.map((u) => (
              <button
                key={u.dish_id}
                type="button"
                onClick={() => void sendMessage(`Order my usual ${u.dish_name} from ${u.restaurant_name}`)}
                className="rounded-full border bg-background px-2.5 py-1 hover:bg-accent"
              >
                {u.dish_name} · ₹{u.price}
              </button>
            ))}
          </div>
        )}

        {/* Messages */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {!historyReady && messages.length === 0 && (
            <p className="py-6 text-sm text-muted-foreground">Loading your conversation…</p>
          )}

          {historyReady && messages.length === 0 && (
            <div className="space-y-4 py-6">
              <p className="text-sm text-muted-foreground">
                Ask Genie in English or Hinglish, or tap the mic for voice ordering. Genie checks
                your diet &amp; allergens in code and always shows a preview before placing an order.
              </p>
              <div className="flex flex-wrap gap-2">
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="rounded-lg border bg-muted/50 px-3 py-2 text-left text-xs hover:bg-muted"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col gap-2 ${msg.role === "user" ? "items-end" : "items-start"}`}
            >
              {/* Visible MCP Tool-Call Trace (G1) */}
              {msg.role === "assistant" &&
                ((msg.toolCalls && msg.toolCalls.length > 0) ||
                  (msg.pendingTools && msg.pendingTools.length > 0)) && (
                  <div className="w-full max-w-[92%] space-y-1.5">
                    {msg.toolCalls?.map((trace, idx) => {
                      const traceKey = `${msg.id}_${idx}`;
                      const open = Boolean(expandedTraces[traceKey]);
                      return (
                        <div
                          key={traceKey}
                          className="rounded-lg border bg-muted/40 px-3 py-2 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTraces((prev) => ({ ...prev, [traceKey]: !open }))
                            }
                            className="flex w-full items-center justify-between gap-2 text-left"
                          >
                            <span className="flex items-center gap-1.5 font-medium">
                              {trace.ok ? (
                                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                              )}
                              <code>{trace.name}</code>
                              <span className="font-normal text-muted-foreground">
                                — {trace.summary} ({trace.durationMs}ms)
                              </span>
                            </span>
                            {open ? (
                              <ChevronUp className="h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5 shrink-0" />
                            )}
                          </button>
                          {open && (
                            <pre className="mt-2 max-h-48 overflow-auto rounded bg-background p-2 text-[11px]">
                              {JSON.stringify({ args: trace.args, result: trace.data }, null, 2)}
                            </pre>
                          )}
                        </div>
                      );
                    })}
                    {msg.pendingTools?.map((pending, idx) => (
                      <div
                        key={`${msg.id}_p_${idx}`}
                        className="flex items-center gap-1.5 rounded-lg border border-dashed px-3 py-1.5 text-xs text-muted-foreground"
                      >
                        <Wrench className="h-3.5 w-3.5 animate-spin" />
                        Running <code>{pending.name}</code>…
                      </div>
                    ))}
                  </div>
                )}

              <div
                className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm ${msg.role === "user" ? "whitespace-pre-wrap " : ""}${
                  msg.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "border bg-background text-foreground"
                }`}
              >
                {msg.content ? (
                  msg.role === "assistant" ? (
                    <ChatFormattedText text={msg.content} />
                  ) : (
                    msg.content
                  )
                ) : sending ? (
                  "Thinking…"
                ) : (
                  ""
                )}
              </div>
            </div>
          ))}
          <div ref={bottomRef} />
        </div>

        {error && (
          <div className="border-t bg-destructive/10 px-4 py-2 text-xs text-destructive">
            {error}
          </div>
        )}

        {/* Quick Confirm Bar when cart has items */}
        {cart && cart.items.length > 0 && !sending && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-4 py-2 text-xs">
            <span>
              Cart ready: <strong>{cart.item_count} item(s)</strong> · <strong>₹{cart.total}</strong>
            </span>
            <div className="flex gap-2">
              {cart.exceeds_high_value_threshold ? (
                <Button
                  size="sm"
                  variant="default"
                  onClick={() => void sendMessage("Yes, confirm high-value order")}
                >
                  Confirm High-Value Order (&gt;₹2,000)
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="default"
                  onClick={() => void sendMessage("Yes, place the order")}
                >
                  Confirm &amp; Place Order
                </Button>
              )}
            </div>
          </div>
        )}

        {/* Composer */}
        <form
          className="flex items-center gap-2 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
        >
          <Button
            type="button"
            variant={listening ? "destructive" : "outline"}
            size="icon"
            onClick={startVoiceInput}
            title="Voice ordering (Speech-to-Text)"
          >
            {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </Button>
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder='Try "order something spicy under 300 in 30 mins" or "make it two"...'
            disabled={sending}
          />
          <Button type="submit" disabled={sending || !input.trim()}>
            <Send className="mr-1 h-4 w-4" />
            Send
          </Button>
        </form>
      </section>

      {/* Right: Live Cart + Live Order Tracker */}
      <aside className="flex min-w-0 flex-col gap-6">
        {/* Live Cart Panel */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center justify-between text-base">
              <span className="flex items-center gap-2">
                <ShoppingBag className="h-4 w-4" />
                Live Cart
              </span>
              {cart && cart.item_count > 0 && <Badge>{cart.item_count} items</Badge>}
            </CardTitle>
            <CardDescription>Synced live with Genie&apos;s MCP tool calls.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!cart || cart.items.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Your cart is empty. Ask Genie for a meal or pick from the{" "}
                <Link href="/catalogue" className="underline">
                  catalogue
                </Link>
                .
              </p>
            ) : (
              <>
                <div className="space-y-2.5">
                  {cart.items.map((item) => (
                    <div
                      key={item.dish_id}
                      className="flex min-w-0 items-start justify-between gap-2 rounded-lg border p-2.5"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-medium">{item.dish_name}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {item.restaurant_name} · ₹{item.unit_price}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 w-7 p-0"
                          onClick={() => void updateCartQty(item.dish_id, item.quantity - 1)}
                        >
                          -
                        </Button>
                        <span className="w-5 text-center text-xs font-medium">{item.quantity}</span>
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-7 w-7 p-0"
                          onClick={() => void updateCartQty(item.dish_id, item.quantity + 1)}
                        >
                          +
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 w-7 p-0 text-muted-foreground"
                          onClick={() => void updateCartQty(item.dish_id, 0)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-1 border-t pt-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Estimated delivery</span>
                    <span className="flex items-center gap-1 font-medium">
                      <Clock className="h-3 w-3" />~{cart.estimated_delivery_minutes ?? 30} mins
                    </span>
                  </div>
                  <div className="flex justify-between text-sm font-semibold">
                    <span>Total</span>
                    <span>₹{cart.total}</span>
                  </div>
                  {cart.exceeds_high_value_threshold && (
                    <p className="rounded bg-amber-500/10 p-2 text-[11px] text-amber-700">
                      Exceeds ₹2,000 — requires secondary confirmation before placing.
                    </p>
                  )}
                </div>
              </>
            )}
          </CardContent>
        </Card>

        {/* G3: Live Order Tracker */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center justify-between text-base">
              <span>Live Order Tracker</span>
              {activeOrder && <Badge variant="secondary">{activeOrder.status}</Badge>}
            </CardTitle>
            <CardDescription>Real-time lifecycle pushed over SSE.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            {!activeOrder ? (
              <p className="text-xs text-muted-foreground">
                Place an order to watch live status updates here.
              </p>
            ) : (
              <>
                <div className="text-xs">
                  <p className="font-semibold">
                    {activeOrder.order_id} · {activeOrder.restaurant_name}
                  </p>
                  <p className="text-muted-foreground">
                    Total ₹{activeOrder.total} · ETA ~{activeOrder.eta_minutes} mins
                  </p>
                </div>

                {activeOrder.status === "CANCELLED" ? (
                  <p className="rounded bg-destructive/10 p-2 text-xs text-destructive">
                    Cancelled: {activeOrder.cancel_reason ?? "Cancelled by user"}
                  </p>
                ) : (
                  <ol className="space-y-1.5 text-xs">
                    {ORDER_STEPS.map((step, idx) => {
                      const done = idx <= activeStepIndex;
                      return (
                        <li
                          key={step}
                          className={`flex items-center gap-2 ${done ? "font-medium text-foreground" : "text-muted-foreground"}`}
                        >
                          <CheckCircle2
                            className={`h-3.5 w-3.5 ${done ? "text-emerald-600" : "text-muted-foreground/40"}`}
                          />
                          <span>{step.replace(/_/g, " ")}</span>
                        </li>
                      );
                    })}
                  </ol>
                )}

                {(activeOrder.status === "PLACED" || activeOrder.status === "ACCEPTED") && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={() => void handleCancelOrder()}
                  >
                    Cancel Order
                  </Button>
                )}
              </>
            )}
          </CardContent>
        </Card>
      </aside>
    </main>
  );
}
