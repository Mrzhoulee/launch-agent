import { CATALOG } from "@/lib/integrations/catalog";
import type { IntegrationId } from "@/lib/types";
import { toolColorByCategory } from "./tool-colors";

export function toolColor(id: IntegrationId): string {
  return toolColorByCategory(CATALOG[id].category);
}

/** Tool name with a small swatch for its kind of tool. */
export function ToolChip({ id, className = "" }: { id: IntegrationId; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-[13px] font-medium text-ink ${className}`}>
      <span aria-hidden="true" className="size-2 rounded-[2px]" style={{ background: toolColor(id) }} />
      {CATALOG[id].name}
    </span>
  );
}
