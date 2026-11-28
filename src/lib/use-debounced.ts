import { useEffect, useState } from "react";

/** Devolve `value` só depois de ficar parado por `ms`. Usado para não refazer uma busca a cada toque em "+" e "−". */
export function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    if (Object.is(v, value)) return;
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms, v]);
  return v;
}
