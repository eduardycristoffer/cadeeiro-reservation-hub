import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
  Link: ({ children, to, ...rest }: { children: React.ReactNode; to: string }) => <a href={to} {...rest}>{children}</a>,
}));
vi.mock("@/lib/scope-context", () => ({ useScope: () => ({ unitId: null }) }));
vi.mock("@/lib/scope", () => ({ getFocusUnit: () => null }));

type Result = { data: unknown[]; error: null };
const calls: { select: string; filters: [string, unknown][] }[] = [];
let monthByVisit: Record<string, unknown[]> = {};

function builder(select: string, kind: "recent" | "today" | "month" | "made" | "agenda") {
  const call = { select, filters: [] as [string, unknown][] };
  calls.push(call);
  const b: Record<string, unknown> = {};
  const chain = (name: string) => (col: string, val: unknown) => { call.filters.push([`${name}:${col}`, val]); return b; };
  for (const n of ["eq", "gte", "lte", "lt"]) b[n] = chain(n);
  for (const n of ["order", "limit", "in"]) b[n] = () => b;
  b["then"] = (res: (r: Result) => unknown, rej: (e: unknown) => unknown) => {
    let data: unknown[] = [];
    if (kind === "recent") data = RECENT;
    else if (kind === "today") data = [{ party_size: 4, status: "pendente" }];
    else if (kind === "made") data = [{ party_size: 4, status: "pendente", reservation_date: "2026-12-12" }];
    else if (kind === "agenda") data = [{ reservation_date: "2026-12-12", party_size: 4, status: "pendente" }];
    else if (kind === "month") { const from = call.filters.find(([k]) => k === "gte:reservation_date")?.[1] as string; data = monthByVisit[from.slice(0, 7)] ?? []; }
    return Promise.resolve({ data, error: null }).then(res, rej);
  };
  return b;
}
const RECENT = [{ id: "r1", reservation_date: "2026-12-12", reservation_time: "19:00:00", party_size: 4, status: "pendente", origin: "sdr_whatsapp", created_at: "2026-12-01T02:20:00Z", customers: { full_name: "Maria Souza" }, units: { name: "Anápolis" } }];
vi.mock("@/lib/supabase", () => ({
  friendlyError: (e: { message?: string }) => e.message ?? "erro",
  requireSupabase: () => ({
    from: () => ({
      select: (cols: string) => {
        const kind = cols.includes("customers(") ? "recent" : cols === "party_size,status" ? "today" : cols === "party_size,status,origin,unit_id" ? "month" : cols === "party_size,status,reservation_date" ? "made" : "agenda";
        return builder(cols, kind);
      },
    }),
  }),
}));

import { MonthPanorama, RecentlyMade } from "@/components/admin/InicioPanorama";
import { clearSwr } from "@/lib/swr";

beforeEach(() => {
  clearSwr();
  calls.length = 0;
  monthByVisit = { "2026-11": [{ party_size: 2, status: "confirmada", origin: "landing_page", unit_id: "a" }], "2026-12": [{ party_size: 4, status: "pendente", origin: "sdr_whatsapp", unit_id: "a" }] };
  // 30/11/2026, 23:34 em Brasília (02:34Z de 01/12): o mês e o dia de hoje têm que seguir Brasília, não o relógio do servidor
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-01T02:34:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("Início: pedido recém-feito para o mês seguinte aparece na hora", () => {
  it("'Entraram agora' mostra o pedido, a data da visita e o total feito hoje", async () => {
    render(<RecentlyMade version="0" onOpen={() => {}} />);
    expect(await screen.findByText("Maria Souza")).toBeTruthy();
    expect(screen.getByText(/Visita sábado, 12\/12 às 19:00 · 4 pessoas · Anápolis/)).toBeTruthy();
    expect(screen.getByText(/WhatsApp \(SDR\)/)).toBeTruthy();
    expect(screen.getByText(/Hoje: 1 reserva feita · 4 pessoas/)).toBeTruthy();
    // "hoje" começa à meia-noite de Brasília
    const todayCall = calls.find((c) => c.select === "party_size,status");
    expect(todayCall?.filters).toContainEqual(["gte:created_at", "2026-11-30T00:00:00-03:00"]);
  });

  it("abrir o pedido chama onOpen com o id", async () => {
    const onOpen = vi.fn();
    render(<RecentlyMade version="0" onOpen={onOpen} />);
    fireEvent.click(await screen.findByText("Maria Souza"));
    expect(onOpen).toHaveBeenCalledWith("r1");
  });

  it("o panorama de novembro mostra o pedido feito em novembro para dezembro, e dezembro já mostra a reserva", async () => {
    render(<MonthPanorama units={[{ id: "a", name: "Anápolis" }]} version="0" />);
    expect(await screen.findByRole("heading", { name: "Novembro de 2026" })).toBeTruthy();
    await screen.findByText(/Pedidos que entraram em Novembro de 2026/);
    expect(screen.getByText(/0 para visitar neste mês · 1 para outros meses/)).toBeTruthy();
    // faixa "Próximos meses": novembro 1 (a confirmada) e dezembro 1 (a de 12/12)
    const dez = screen.getByRole("button", { name: /Dez/ });
    expect(within(dez).getByText("1")).toBeTruthy();
    fireEvent.click(dez);
    expect(await screen.findByRole("heading", { name: "Dezembro de 2026" })).toBeTruthy();
    await waitFor(() => expect(screen.getByText("Situação (1 reserva)")).toBeTruthy());
    expect(screen.getByText("WhatsApp (SDR)")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Mês anterior" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Voltar para Novembro de 2026/ }));
    expect(await screen.findByRole("heading", { name: "Novembro de 2026" })).toBeTruthy();
  });

  it("os filtros do mês usam o primeiro e o último dia e o created_at em Brasília", async () => {
    render(<MonthPanorama units={[]} version="0" />);
    await screen.findByText(/Pedidos que entraram em/);
    const month = calls.find((c) => c.select === "party_size,status,origin,unit_id");
    expect(month?.filters).toContainEqual(["gte:reservation_date", "2026-11-01"]);
    expect(month?.filters).toContainEqual(["lte:reservation_date", "2026-11-30"]);
    const made = calls.find((c) => c.select === "party_size,status,reservation_date");
    expect(made?.filters).toContainEqual(["gte:created_at", "2026-11-01T00:00:00-03:00"]);
    expect(made?.filters).toContainEqual(["lt:created_at", "2026-12-01T00:00:00-03:00"]);
  });
});
