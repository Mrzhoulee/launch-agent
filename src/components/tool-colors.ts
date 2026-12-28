const BY_CATEGORY: Record<string, string> = {
  Email: "var(--color-cat-email)",
  Calendar: "var(--color-cat-calendar)",
  "Customer chat": "#2f6fb0",
  "Team chat": "var(--color-cat-team)",
  Community: "var(--color-cat-community)",
  Social: "var(--color-cat-social)",
  Video: "var(--color-cat-video)",
  "Launch sites": "#d9732f",
  Blog: "#5b7f3a",
  Newsletter: "#2f5d8a",
  Creative: "#b4487a",
  Planning: "#5a6b7d",
  Sales: "#a1483c",
  Automation: "#8a6a3e",
  Results: "#1f7a6d",
};

export function toolColorByCategory(category: string): string {
  return BY_CATEGORY[category] ?? "var(--color-slate)";
}
