import { describe, expect, it } from "vitest";
import { OPS_ALERT_DEFAULT_TO, opsAlertRecipients } from "@/lib/ops-alert";

describe("opsAlertRecipients", () => {
  it("sem configuração usa o padrão", () => {
    expect(opsAlertRecipients(undefined)).toEqual(OPS_ALERT_DEFAULT_TO);
    expect(opsAlertRecipients("")).toEqual(OPS_ALERT_DEFAULT_TO);
    expect(opsAlertRecipients("   ")).toEqual(OPS_ALERT_DEFAULT_TO);
  });
  it("lista inválida cai no padrão (nunca fica sem destinatário)", () => {
    expect(opsAlertRecipients("lixo, outro-lixo")).toEqual(OPS_ALERT_DEFAULT_TO);
  });
  it("aceita vírgula, ponto e vírgula e espaço; tira repetidos; limita a 5", () => {
    expect(opsAlertRecipients("A@x.com, a@x.com; b@x.com c@x.com")).toEqual(["a@x.com", "b@x.com", "c@x.com"]);
    expect(opsAlertRecipients("1@x.com 2@x.com 3@x.com 4@x.com 5@x.com 6@x.com")).toHaveLength(5);
  });
});
