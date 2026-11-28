import { describe, expect, it } from "vitest";
import { OPERATOR_HOME, dayChipLabel, isOperator, operatorAllows } from "@/lib/operator";

describe("isOperator", () => {
  it("só quem tem apenas o papel funcionário é operador", () => {
    expect(isOperator(["funcionario"])).toBe(true);
    expect(isOperator(["gestor"])).toBe(false);
    expect(isOperator(["super_admin"])).toBe(false);
    expect(isOperator(["funcionario", "gestor"])).toBe(false);
    expect(isOperator(["funcionario", "super_admin"])).toBe(false);
    expect(isOperator([])).toBe(false);
  });
});

describe("operatorAllows", () => {
  it("libera aprovações, alertas, app e perfil", () => {
    for (const p of ["/admin/aprovacoes", "/admin/alertas", "/admin/app", "/admin/perfil", "/admin/aprovacoes/", "/admin/app/instalar"]) {
      expect(operatorAllows(p)).toBe(true);
    }
  });
  it("barra o resto do painel e a página inicial (que leva às aprovações)", () => {
    for (const p of ["/admin", "/admin/", "/admin/reservas", "/admin/sac", "/admin/equipe", "/admin/relatorios", "/admin/aprovacoes-antigas", "/admin/appx"]) {
      expect(operatorAllows(p)).toBe(false);
    }
  });
  it("a casa do operador é uma tela liberada", () => {
    expect(operatorAllows(OPERATOR_HOME)).toBe(true);
  });
});

describe("dayChipLabel", () => {
  it("hoje, amanhã e depois o dia da semana abreviado", () => {
    const d = new Date(2026, 10, 28); // sábado
    expect(dayChipLabel(0, d)).toBe("hoje");
    expect(dayChipLabel(1, d)).toBe("amanhã");
    expect(dayChipLabel(2, d)).toBe("sáb");
    expect(dayChipLabel(2, new Date(2026, 10, 30))).toBe("seg");
  });
});
