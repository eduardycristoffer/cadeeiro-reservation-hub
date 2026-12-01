import { describe, expect, it } from "vitest";
import { brtDayStart, monthCreatedRange, monthLabel, monthRange, monthShort, plural, shiftMonth, summarizeMade, summarizeMonth, upcomingMonths, visitDayLabel, ymOf } from "@/lib/panorama";

describe("meses", () => {
  it("anda de mês em mês, virando o ano", () => {
    expect(shiftMonth("2026-11", 1)).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(shiftMonth("2026-11", 0)).toBe("2026-11");
    expect(shiftMonth("2026-03", -15)).toBe("2024-12");
  });
  it("primeiro e último dia, inclusive fevereiro", () => {
    expect(monthRange("2026-11")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(monthRange("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(monthRange("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthRange("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
  });
  it("nomes em português", () => {
    expect(monthLabel("2026-11")).toBe("Novembro de 2026");
    expect(monthLabel("2026-03")).toBe("Março de 2026");
    expect(monthShort("2026-12")).toBe("Dez");
    expect(ymOf("2026-11-30")).toBe("2026-11");
  });
  it("o mês de pedidos vai de 00:00 de Brasília do dia 1 até 00:00 do dia 1 do mês seguinte", () => {
    expect(brtDayStart("2026-11-30")).toBe("2026-11-30T00:00:00-03:00");
    expect(monthCreatedRange("2026-11")).toEqual({ from: "2026-11-01T00:00:00-03:00", to: "2026-12-01T00:00:00-03:00" });
    expect(monthCreatedRange("2026-12")).toEqual({ from: "2026-12-01T00:00:00-03:00", to: "2027-01-01T00:00:00-03:00" });
    // um pedido feito às 23:34 de 30/11 em Brasília (02:34Z de 01/12) ainda é de novembro
    const t = Date.parse("2026-12-01T02:34:00Z");
    const r = monthCreatedRange("2026-11");
    expect(t >= Date.parse(r.from) && t < Date.parse(r.to)).toBe(true);
  });
});

describe("resumo do mês pelo dia da visita", () => {
  const rows = [
    { party_size: 4, status: "pendente", origin: "sdr_whatsapp", unit_id: "a" },
    { party_size: 2, status: "confirmada", origin: "landing_page", unit_id: "a" },
    { party_size: 6, status: "concluida", origin: "sdr_whatsapp", unit_id: "b" },
    { party_size: 3, status: "nao_compareceu", origin: "telefone", unit_id: "b" },
    { party_size: 8, status: "cancelada", origin: "sdr_whatsapp", unit_id: "a" },
    { party_size: 1, status: "pendente", origin: null, unit_id: null },
  ];
  const s = summarizeMonth(rows, (id) => (id === "a" ? "Anápolis" : "Goiânia"));
  it("cancelada não entra em reservas nem em pessoas, mas aparece à parte", () => {
    expect(s.reservas).toBe(5);
    expect(s.pessoas).toBe(16);
    expect(s.canceladas).toBe(1);
  });
  it("conta cada situação", () => {
    expect([s.pendentes, s.confirmadas, s.concluidas, s.naoCompareceu]).toEqual([2, 1, 1, 1]);
  });
  it("origem em ordem decrescente, com nome legível e sem origem", () => {
    expect(s.porOrigem[0]).toEqual({ key: "sdr_whatsapp", label: "WhatsApp (SDR)", count: 2 });
    expect(s.porOrigem.map((o) => o.count).reduce((a, b) => a + b, 0)).toBe(5);
    expect(s.porOrigem.find((o) => o.key === "")?.label).toBe("Sem origem");
  });
  it("por unidade usa o nome da unidade", () => {
    expect(s.porUnidade).toEqual([{ key: "a", label: "Anápolis", count: 2 }, { key: "b", label: "Goiânia", count: 2 }]);
  });
  it("mês vazio dá tudo zero", () => {
    expect(summarizeMonth([])).toEqual({ reservas: 0, pessoas: 0, pendentes: 0, confirmadas: 0, concluidas: 0, naoCompareceu: 0, canceladas: 0, porOrigem: [], porUnidade: [] });
  });
});

describe("pedidos que entraram no mês (pelo dia do pedido)", () => {
  it("separa visita neste mês de visita em meses seguintes", () => {
    const m = summarizeMade([
      { party_size: 4, status: "pendente", reservation_date: "2026-12-12" },
      { party_size: 2, status: "pendente", reservation_date: "2026-11-30" },
      { party_size: 5, status: "confirmada", reservation_date: "2026-12-05" },
      { party_size: 9, status: "cancelada", reservation_date: "2026-11-20" },
    ], "2026-11");
    expect(m).toEqual({ reservas: 3, pessoas: 11, paraEsteMes: 1, paraOutrosMeses: 2, canceladas: 1 });
  });
  it("sem pedidos, tudo zero", () => {
    expect(summarizeMade([], "2026-11")).toEqual({ reservas: 0, pessoas: 0, paraEsteMes: 0, paraOutrosMeses: 0, canceladas: 0 });
  });
});

describe("próximos meses", () => {
  it("mostra todos os meses pedidos, mesmo vazios, sem contar cancelada nem datas fora da janela", () => {
    const a = upcomingMonths([
      { reservation_date: "2026-11-30", party_size: 2, status: "pendente" },
      { reservation_date: "2026-12-12", party_size: 4, status: "pendente" },
      { reservation_date: "2026-12-24", party_size: 6, status: "confirmada" },
      { reservation_date: "2026-12-25", party_size: 3, status: "cancelada" },
      { reservation_date: "2027-03-01", party_size: 7, status: "pendente" },
    ], "2026-11", 3);
    expect(a).toEqual([
      { ym: "2026-11", reservas: 1, pessoas: 2 },
      { ym: "2026-12", reservas: 2, pessoas: 10 },
      { ym: "2027-01", reservas: 0, pessoas: 0 },
    ]);
  });
});

describe("textos", () => {
  it("plural", () => {
    expect(plural(1, "reserva", "reservas")).toBe("1 reserva");
    expect(plural(0, "reserva", "reservas")).toBe("0 reservas");
    expect(plural(12, "reserva", "reservas")).toBe("12 reservas");
  });
  it("dia da visita com dia da semana", () => {
    expect(visitDayLabel("2026-12-12")).toBe("sábado, 12/12");
    expect(visitDayLabel("2026-11-30")).toBe("segunda, 30/11");
  });
});
