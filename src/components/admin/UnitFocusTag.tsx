import { Store } from "lucide-react";
import { useScope } from "@/lib/scope-context";

/** Mostra de qual unidade é a tela quando há uma unidade escolhida no seletor de lojas. */
export function UnitFocusTag({ className = "" }: { className?: string }) {
  const { scope, unitId } = useScope();
  const unit = unitId ? scope?.units.find((u) => u.id === unitId) : null;
  if (!unit) return null;
  return (
    <p className={`inline-flex items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-sm font-medium text-brand-ink ${className}`}>
      <Store className="h-4 w-4" aria-hidden="true" />{unit.name}
    </p>
  );
}
