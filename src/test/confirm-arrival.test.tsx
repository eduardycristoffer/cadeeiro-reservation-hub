import { readFileSync } from "node:fs";
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ConfirmArrivalDialog } from "@/components/admin/ConfirmArrivalDialog";
import { readSkipArrivalConfirm, writeSkipArrivalConfirm } from "@/lib/arrival-confirm";

beforeEach(() => { localStorage.clear(); });

describe("aviso ao marcar a chegada do cliente", () => {
  it("explica o contexto e só registra depois de confirmar", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<ConfirmArrivalDialog open summary="Murilo Faria · 20:00 · 5 pessoas" onConfirm={onConfirm} onClose={onClose} />);
    expect(screen.getByText("O cliente chegou agora?")).toBeTruthy();
    expect(screen.getByText(/somente quando o cliente realmente chegar ao restaurante/)).toBeTruthy();
    expect(screen.getByText("Murilo Faria · 20:00 · 5 pessoas")).toBeTruthy();
    expect(onConfirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Sim, o cliente chegou" }));
    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it("Voltar não registra nada", () => {
    const onConfirm = vi.fn();
    const onClose = vi.fn();
    render(<ConfirmArrivalDialog open onConfirm={onConfirm} onClose={onClose} />);
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("tem 'Não mostrar este aviso novamente' e avisa quando a pessoa marca", () => {
    const onConfirm = vi.fn();
    render(<ConfirmArrivalDialog open onConfirm={onConfirm} onClose={() => {}} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Não mostrar este aviso novamente" }));
    fireEvent.click(screen.getByRole("button", { name: "Sim, o cliente chegou" }));
    expect(onConfirm).toHaveBeenCalledWith(true);
  });

  it("fechado não aparece", () => {
    render(<ConfirmArrivalDialog open={false} onConfirm={() => {}} onClose={() => {}} />);
    expect(screen.queryByText("O cliente chegou agora?")).toBeNull();
  });
});

describe("não mostrar novamente vale por usuário", () => {
  it("começa mostrando o aviso e guarda só para quem marcou", () => {
    expect(readSkipArrivalConfirm("ana")).toBe(false);
    writeSkipArrivalConfirm("ana", true);
    expect(readSkipArrivalConfirm("ana")).toBe(true);
    expect(readSkipArrivalConfirm("bia")).toBe(false);
    expect(readSkipArrivalConfirm(null)).toBe(false);
  });
  it("dá para ligar o aviso de novo", () => {
    writeSkipArrivalConfirm("ana", true);
    writeSkipArrivalConfirm("ana", false);
    expect(readSkipArrivalConfirm("ana")).toBe(false);
  });
});

describe("telas que marcam a chegada", () => {
  it("só pulam o aviso quando a pessoa pediu; senão abrem o aviso", () => {
    const home = readFileSync("src/routes/admin.index.tsx", "utf8");
    const drawer = readFileSync("src/components/admin/ReservationDrawer.tsx", "utf8");
    expect(home).not.toMatch(/onClick=\{\(\) => arrival\(/);
    expect(home).toContain("skipArrivalAsk ? void arrival(r.id) : setArriveRow(r)");
    expect(home).toContain("<ConfirmArrivalDialog");
    expect(drawer).not.toMatch(/onClick=\{\(\) => run\("arrived"/);
    expect(drawer).toContain("skipArrivalAsk ? void markArrived() : setArriveOpen(true)");
    expect(drawer).toContain("<ConfirmArrivalDialog");
  });
});
