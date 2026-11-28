import type { Role } from "@/lib/auth";

/** Operador = quem só tem o papel "funcionário" (sem gestor nem super admin). Vê o painel enxuto. */
export function isOperator(roles: readonly Role[]): boolean {
  return roles.includes("funcionario") && !roles.includes("gestor") && !roles.includes("super_admin");
}

/** Onde o operador cai ao abrir o app: as reservas esperando aprovação. */
export const OPERATOR_HOME = "/admin/aprovacoes";

/** Telas que o operador usa. As demais continuam protegidas no banco; aqui só deixamos de levá-lo até elas. */
const OPERATOR_PATHS = ["/admin/aprovacoes", "/admin/alertas", "/admin/app", "/admin/perfil"] as const;

export function operatorAllows(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  return OPERATOR_PATHS.some((o) => p === o || p.startsWith(`${o}/`));
}

/** Rótulo curto do dia na fileira de datas: "hoje", "amanhã" e depois o dia da semana ("sáb", "seg"…). */
export function dayChipLabel(index: number, d: Date): string {
  if (index === 0) return "hoje";
  if (index === 1) return "amanhã";
  return d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
}
