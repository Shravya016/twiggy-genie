export const CITIES = [
  "Bengaluru",
  "Mumbai",
  "Delhi",
  "Hyderabad",
  "Chennai",
  "Pune",
] as const;

export type City = (typeof CITIES)[number];

export const CITY_ALIASES: Record<string, City> = {
  bengaluru: "Bengaluru",
  bangalore: "Bengaluru",
  mumbai: "Mumbai",
  bombay: "Mumbai",
  delhi: "Delhi",
  "new delhi": "Delhi",
  hyderabad: "Hyderabad",
  chennai: "Chennai",
  madras: "Chennai",
  pune: "Pune",
};

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export type DietName = (typeof DIETS)[number];

export const DIET_ALIASES: Record<string, DietName> = {
  veg: "veg",
  vegetarian: "veg",
  jain: "jain",
  eggetarian: "eggetarian",
  egg: "eggetarian",
  nonveg: "nonveg",
  "non-veg": "nonveg",
  non_veg: "nonveg",
  "non vegetarian": "nonveg",
};

export function canonicalCity(value: string): City | null {
  return CITY_ALIASES[value.trim().toLowerCase()] ?? null;
}

export function canonicalDiet(value: string): DietName | null {
  return DIET_ALIASES[value.trim().toLowerCase()] ?? null;
}
