const BY_CATEGORY: Record<string, string> = {
  Email: "var(--color-cat-email)",
  Calendar: "var(--color-cat-calendar)",
  "Team chat": "var(--color-cat-team)",
  Community: "var(--color-cat-community)",
  Social: "var(--color-cat-social)",
  Video: "var(--color-cat-video)",
};

export function toolColorByCategory(category: string): string {
  return BY_CATEGORY[category] ?? "var(--color-slate)";
}
