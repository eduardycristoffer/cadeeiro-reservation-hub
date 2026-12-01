// Panorama do mês da tela Início: contas puras (sem rede), para rodar no navegador e nos testes.
// Duas formas de olhar o mesmo mês, para ninguém achar que uma reserva recém-feita "não entrou":
//  - pelo DIA DA VISITA (reservation_date): o que vai acontecer em cada mês;
//  - pelo DIA DO PEDIDO (created_at): o que entrou no sistema no mês, mesmo que a visita seja só no mês seguinte.

import { ORIGIN_LABEL, type ReservationOrigin } from "@/lib/reservations";

export type MonthRow = { party_size: number; status: string; origin: string | null; unit_id: string | null };
export type MadeRow = { party_size: number; status: string; reservation_date: string };
export type AgendaRow = { reservation_date: string; party_size: number; status: string };

export type Counted = { key: string; label: string; count: number };

export type MonthSummary = {
  /** não conta cancelada */
  reservas: number;
  /** não conta cancelada */
  pessoas: number;
  pendentes: number;
  confirmadas: number;
  concluidas: number;
  naoCompareceu: number;
  canceladas: number;
  porOrigem: Counted[];
  porUnidade: Counted[];
};

const MONTHS = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
const pad = (n: number) => String(n).padStart(2, "0");

/** "2026-11-30" -> "2026-11" */
export const ymOf = (iso: string) => iso.slice(0, 7);

export function parseYm(ym: string): { y: number; m: number } {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  return { y, m };
}

export function shiftMonth(ym: string, delta: number): string {
  const { y, m } = parseYm(ym);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
}

/** Primeiro e último dia do mês, em AAAA-MM-DD. */
export function monthRange(ym: string): { from: string; to: string } {
  const { y, m } = parseYm(ym);
  return { from: `${y}-${pad(m)}-01`, to: `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}` };
}

/** "Novembro de 2026" */
export function monthLabel(ym: string): string {
  const { y, m } = parseYm(ym);
  return `${MONTHS[m - 1] ?? ym} de ${y}`;
}

/** "Dez" */
export function monthShort(ym: string): string {
  const { m } = parseYm(ym);
  return (MONTHS[m - 1] ?? ym).slice(0, 3);
}

/** Início do dia no horário de Brasília (sem horário de verão desde 2019), para comparar com created_at. */
export const brtDayStart = (iso: string) => `${iso}T00:00:00-03:00`;

/** Intervalo [from, to) de created_at que cobre o mês inteiro no horário de Brasília. */
export function monthCreatedRange(ym: string): { from: string; to: string } {
  return { from: brtDayStart(`${ym}-01`), to: brtDayStart(`${shiftMonth(ym, 1)}-01`) };
}

const originLabel = (o: string | null) => (o ? ORIGIN_LABEL[o as ReservationOrigin] ?? o : "Sem origem");

function ranked(map: Map<string, number>, label: (k: string) => string): Counted[] {
  return [...map.entries()].map(([key, count]) => ({ key, label: label(key), count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR"));
}

/** Resumo do mês pelo dia da visita. Cancelada fica de fora de reservas, pessoas, origem e unidade (aparece só em `canceladas`). */
export function summarizeMonth(rows: MonthRow[], unitName: (id: string) => string = (id) => id): MonthSummary {
  const s: MonthSummary = { reservas: 0, pessoas: 0, pendentes: 0, confirmadas: 0, concluidas: 0, naoCompareceu: 0, canceladas: 0, porOrigem: [], porUnidade: [] };
  const origem = new Map<string, number>();
  const unidade = new Map<string, number>();
  for (const r of rows) {
    if (r.status === "cancelada") { s.canceladas++; continue; }
    s.reservas++; s.pessoas += r.party_size;
    if (r.status === "pendente") s.pendentes++;
    else if (r.status === "confirmada") s.confirmadas++;
    else if (r.status === "concluida") s.concluidas++;
    else if (r.status === "nao_compareceu") s.naoCompareceu++;
    const o = r.origin ?? "";
    origem.set(o, (origem.get(o) ?? 0) + 1);
    if (r.unit_id) unidade.set(r.unit_id, (unidade.get(r.unit_id) ?? 0) + 1);
  }
  s.porOrigem = ranked(origem, (k) => originLabel(k || null));
  s.porUnidade = ranked(unidade, unitName);
  return s;
}

export type MadeSummary = {
  /** pedidos que entraram no mês (não conta cancelada) */
  reservas: number;
  pessoas: number;
  /** destes, os que são para visitar dentro do próprio mês */
  paraEsteMes: number;
  /** e os que são para meses seguintes (ou anteriores, se lançado com data passada) */
  paraOutrosMeses: number;
  canceladas: number;
};

/** Pedidos que ENTRARAM no mês `ym` (por created_at), separados entre visita neste mês e em outros meses. */
export function summarizeMade(rows: MadeRow[], ym: string): MadeSummary {
  const s: MadeSummary = { reservas: 0, pessoas: 0, paraEsteMes: 0, paraOutrosMeses: 0, canceladas: 0 };
  for (const r of rows) {
    if (r.status === "cancelada") { s.canceladas++; continue; }
    s.reservas++; s.pessoas += r.party_size;
    if (ymOf(r.reservation_date) === ym) s.paraEsteMes++; else s.paraOutrosMeses++;
  }
  return s;
}

export type AgendaMonth = { ym: string; reservas: number; pessoas: number };

/** Reservas (sem cancelada) de `n` meses a partir de `fromYm`, mesmo os que ainda estão vazios. */
export function upcomingMonths(rows: AgendaRow[], fromYm: string, n: number): AgendaMonth[] {
  const out: AgendaMonth[] = Array.from({ length: n }, (_, i) => ({ ym: shiftMonth(fromYm, i), reservas: 0, pessoas: 0 }));
  for (const r of rows) {
    if (r.status === "cancelada") continue;
    const slot = out.find((m) => m.ym === ymOf(r.reservation_date));
    if (slot) { slot.reservas++; slot.pessoas += r.party_size; }
  }
  return out;
}

/** "1 reserva" / "3 reservas" */
export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** "sexta, 12/12" para a linha de uma reserva recém-feita. */
export function visitDayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const wd = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"][new Date(Date.UTC(y, m - 1, d)).getUTCDay()] ?? "";
  return `${wd}, ${pad(d)}/${pad(m)}`;
}
