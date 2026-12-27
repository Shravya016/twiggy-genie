export type ChatIntent =
  | "confirm"
  | "track"
  | "cancel"
  | "view_cart"
  | "browse"
  | "greet"
  | "ambiguous"
  | "mutate";

const DISH_QUERIES = [
  "mysore masala dosa",
  "masala dosa",
  "rava dosa",
  "plain dosa",
  "dosa",
  "idli",
  "vada",
  "uttapam",
  "chicken biryani",
  "paneer biryani",
  "biryani",
  "fried rice",
  "noodles",
  "manchurian",
  "butter chicken",
  "paneer",
  "dal",
  "naan",
  "roti",
  "samosa",
  "pav bhaji",
  "gulab jamun",
  "ice cream",
];

export function classifyChatIntent(message: string): ChatIntent {
  const lower = message.toLowerCase().trim();

  if (/^(yes|yeah|yep|confirm|place it|place the order|go ahead|haan|kar do)\b/i.test(lower)) {
    return "confirm";
  }
  if (/\b(track|status|where is my order)\b/i.test(lower)) {
    return "track";
  }
  if (/\bcancel\b/i.test(lower)) {
    return "cancel";
  }
  if (
    /\b((show|view|check|see|what's in|whats in|what is in)\b.*\bcart\b|\bcart\b.*\b(show|view|check|see)|^(my )?cart\??$)/i.test(
      lower,
    )
  ) {
    return "view_cart";
  }
  if (
    /^(hi|hello|hey|namaste|good morning|good afternoon|good evening)\b/i.test(lower) &&
    lower.split(/\s+/).length <= 5
  ) {
    return "greet";
  }
  if (parseQuantityUpdate(message) !== null || /\bdouble it\b/i.test(lower)) {
    return "mutate";
  }
  if (isVagueOrderRequest(message)) {
    return "ambiguous";
  }

  const wantsMutation =
    /\b(order|add|get me|bring|want|i'd like|id like|bhejo|chahiye|please|make it|swap|remove|delete|reorder|double it)\b/i.test(
      lower,
    );
  const browse =
    /\b(find|search|show|list|recommend|options|available|menu|what's|whats|what is|which|look for)\b/i.test(
      lower,
    );
  if (browse && !wantsMutation) {
    return "browse";
  }
  return "mutate";
}

export function extractDishQuery(message: string): string | undefined {
  const lower = message.toLowerCase();
  return DISH_QUERIES.find((query) => lower.includes(query));
}

export function extractRestaurantHint(message: string): string | undefined {
  const match = message.toLowerCase().match(/\bfrom\s+([a-z0-9][a-z0-9\s]{1,40})$/i);
  return match?.[1]?.trim();
}

export function dishNameMatchesQuery(dishName: string, query: string | undefined): boolean {
  if (!query) return true;
  const name = dishName.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 1)
    .every((token) => name.includes(token));
}

const WORD_QUANTITIES: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
};

export function parseQuantityUpdate(message: string): number | "double" | null {
  const lower = message.toLowerCase().trim();
  if (/\bdouble it\b/i.test(lower)) return "double";
  const match = lower.match(
    /\b(?:make (?:it|that|them)|change (?:it|that|them) to|set (?:it|that|them) to|quantity(?: to)?|qty)\s+(\d{1,2}|two|three|four|five)\b/i,
  );
  if (!match?.[1]) return null;
  const quantity = WORD_QUANTITIES[match[1]] ?? Number(match[1]);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 20) return null;
  return quantity;
}

export function isVagueOrderRequest(message: string): boolean {
  const lower = message.toLowerCase().trim();
  if (/^(something nice|anything|surprise me|food|hungry|kuch bhi|order something|i want to order|i want food|order food|get me something|get me food|i'?m hungry)\.?$/i.test(lower)) {
    return true;
  }

  const wantsOrder = /\b(order|get me|bring me|i want|i'd like|id like|hungry|bhejo|chahiye)\b/i.test(lower);
  if (!wantsOrder) return false;
  if (extractDishQuery(lower) || extractRestaurantHint(message)) return false;
  if (
    /\b(spicy|sweet|light|south indian|north indian|chinese|biryani|dessert|breakfast|lunch|dinner|veg|vegetarian|jain|under|below|budget|mins?|minutes|₹)\b/i.test(
      lower,
    ) ||
    /\d{2,4}/.test(lower)
  ) {
    return false;
  }

  const leftover = lower
    .replace(
      /\b(please|can you|could you|would you|i|want|to|order|get|me|bring|some|something|food|a|an|the|hungry|for|now|today|kuch|bhi)\b/gi,
      " ",
    )
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return leftover.length === 0;
}

export function allowsCartMutation(intent: ChatIntent): boolean {
  return intent === "mutate";
}

export function allowsPlaceOrder(intent: ChatIntent): boolean {
  return intent === "confirm";
}
