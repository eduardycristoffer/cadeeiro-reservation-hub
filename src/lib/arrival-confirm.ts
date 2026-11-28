import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";

/**
 * "Não mostrar novamente" do aviso de chegada, por pessoa (usuário) e por aparelho.
 * Fica no armazenamento do navegador, igual à unidade em foco; sem armazenamento o aviso sempre aparece.
 * A pessoa liga o aviso de novo em Perfil.
 */
const keyFor = (uid: string) => `candeeiro.aviso-chegada.${uid}`;
const EVENT = "candeeiro:aviso-chegada";

export function readSkipArrivalConfirm(uid: string | null | undefined): boolean {
  if (!uid) return false;
  try { return typeof localStorage !== "undefined" && localStorage.getItem(keyFor(uid)) === "1"; } catch { return false; }
}

export function writeSkipArrivalConfirm(uid: string, skip: boolean) {
  try {
    if (typeof localStorage === "undefined") return;
    if (skip) localStorage.setItem(keyFor(uid), "1"); else localStorage.removeItem(keyFor(uid));
  } catch { /* sem armazenamento: o aviso continua aparecendo */ }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

/** [pular o aviso?, mudar]. Fica em sincronia entre a tela Hoje, a reserva aberta e o Perfil. */
export function useSkipArrivalConfirm(): [boolean, (skip: boolean) => void] {
  const { user } = useAuth();
  const uid = user?.id ?? null;
  const [skip, setSkip] = useState(() => readSkipArrivalConfirm(uid));
  useEffect(() => {
    const sync = () => setSkip(readSkipArrivalConfirm(uid));
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => { window.removeEventListener(EVENT, sync); window.removeEventListener("storage", sync); };
  }, [uid]);
  const change = useCallback((v: boolean) => { if (uid) writeSkipArrivalConfirm(uid, v); }, [uid]);
  return [skip, change];
}
