import { useEffect, useState } from "react";
import { scopedUnits } from "@/lib/scope";
import { useScope } from "@/lib/scope-context";

export type StaffUnit = { id: string; name: string };

/** Unidades da loja em uso, para o formulário de nova reserva (recarrega ao trocar de loja). */
export function useStaffUnits(): StaffUnit[] {
  const { epoch } = useScope();
  const [units, setUnits] = useState<StaffUnit[]>([]);
  useEffect(() => {
    let alive = true;
    void scopedUnits("id,name").order("sort_order").order("name").then(({ data }) => {
      if (alive) setUnits((data ?? []) as unknown as StaffUnit[]);
    });
    return () => { alive = false; };
  }, [epoch]);
  return units;
}
