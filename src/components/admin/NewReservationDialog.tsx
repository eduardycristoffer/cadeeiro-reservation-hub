import * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, CalendarDays, Loader2, MessageCircle, Minus, Plus, UserCheck } from "lucide-react";
import { ptBR } from "react-day-picker/locale";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect } from "@/components/admin/bits";
import { friendlyError, requireSupabase } from "@/lib/supabase";
import { useScope } from "@/lib/scope-context";
import { preferredUnitId } from "@/lib/scope";
import { formatDateLong, fromIsoDate, hhmm, isValidBrPhone, maskBrPhone, toIsoDate } from "@/lib/format";
import { MAX_PEOPLE, parsePeople, pessoas, upcomingDays } from "@/lib/reserva";
import { dayChipLabel } from "@/lib/operator";
import { useDebounced } from "@/lib/use-debounced";
import { cn } from "@/lib/utils";
import { ORIGIN_LABEL, type ReservationOrigin } from "@/lib/reservations";

/** "Como chegou": as origens que a equipe escolhe ao criar uma reserva. */
const STAFF_ORIGINS: ReservationOrigin[] = ["telefone", "whatsapp", "presencial", "instagram", "google", "indicacao", "outro"];

type Slot = { slot_time: string; remaining: number; available: boolean };
type SlotsData = { key: string; people: number; list: Slot[] };

const STEPS = ["Quando", "Quem vai", "Confirmar"] as const;
type Known = { full_name: string; reservations_count: number; last_reservation: string | null };

/** Dias na fileira de datas (hoje + 6). Para qualquer outro dia há o calendário. */
const DAY_STRIP = 7;
/** Atalhos de quantidade: os grupos mais comuns na hora do telefonema. */
const QUICK_STAFF = [2, 4, 6, 8, 10, 20] as const;
/** Espera o contador parar de mudar antes de consultar os horários (cada toque em + não dispara uma busca). */
const PEOPLE_DEBOUNCE_MS = 400;

/** Nova reserva em 3 passos: quando e quantos → quem → confirmar. A unidade já vem escolhida para quem tem uma só. */
export function NewReservationDialog({ open, units, onClose, onCreated }: {
  open: boolean; units: { id: string; name: string }[]; onClose: () => void; onCreated: (id: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto rounded-3xl p-4 sm:max-w-lg sm:p-6">
        {/* o formulário só existe com o diálogo aberto: cada reserva começa limpa, com "hoje" de verdade (o app pode ficar aberto de um dia para o outro) */}
        <Form units={units} onClose={onClose} onCreated={onCreated} />
      </DialogContent>
    </Dialog>
  );
}

function Form({ units, onClose, onCreated }: { units: { id: string; name: string }[]; onClose: () => void; onCreated: (id: string) => void }) {
  const { scope } = useScope();
  const [step, setStep] = useState(0);
  const [unitId, setUnitId] = useState(() => preferredUnitId(units, scope?.defaultUnitId ?? null));
  const [today] = useState(() => toIsoDate(new Date()));
  const [date, setDate] = useState(today);
  const [calOpen, setCalOpen] = useState(false);
  const [peopleRaw, setPeopleRaw] = useState("2");
  const people = parsePeople(peopleRaw);
  const wantedPeople = useDebounced(people, PEOPLE_DEBOUNCE_MS);
  const [slotsData, setSlotsData] = useState<SlotsData | null>(null);
  const [fetching, setFetching] = useState(false);
  const [time, setTime] = useState<string | null>(null);
  const timeRef = useRef(time);
  timeRef.current = time;
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [known, setKnown] = useState<Known | null>(null);
  const [notes, setNotes] = useState("");
  const [origin, setOrigin] = useState<ReservationOrigin>("telefone");
  const [status, setStatus] = useState<"confirmada" | "pendente">("confirmada");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  const days = useMemo(() => upcomingDays(fromIsoDate(today), DAY_STRIP), [today]);
  const inStrip = days.some((d) => toIsoDate(d) === date);
  const lastDay = useMemo(() => { const d = fromIsoDate(today); d.setFullYear(d.getFullYear() + 1); return d; }, [today]);

  // as unidades podem chegar depois de o formulário abrir
  useEffect(() => {
    if (!unitId && units.length) setUnitId(preferredUnitId(units, scope?.defaultUnitId ?? null));
  }, [units]); // eslint-disable-line react-hooks/exhaustive-deps

  // Horários: busca de novo ao mudar unidade, dia ou (já sem pressa) a quantidade de pessoas.
  // Mudar só a quantidade mantém os horários na tela, esmaecidos, até a resposta chegar: nada pula de lugar sob o dedo.
  const slotKey = `${unitId}|${date}`;
  useEffect(() => {
    if (!unitId || !date || wantedPeople < 1) { setFetching(false); return; }
    let cancelled = false;
    setFetching(true); setErr(null);
    (async () => {
      try {
        const { data, error } = await requireSupabase().rpc("staff_unit_slots", { _unit_id: unitId, _date: date, _party_size: wantedPeople });
        if (cancelled) return;
        setFetching(false);
        if (error) { setErr(friendlyError(error)); setSlotsData({ key: slotKey, people: wantedPeople, list: [] }); return; }
        const list = ((data ?? []) as Slot[]).filter((s) => s.available);
        setSlotsData({ key: slotKey, people: wantedPeople, list });
        const prev = timeRef.current;
        if (prev && !list.some((s) => s.slot_time === prev)) {
          setTime(null);
          setNotice(`${hhmm(prev)} não tem lugar para ${pessoas(wantedPeople)}. Escolha outro horário.`);
        }
      } catch (e) {
        if (cancelled) return;
        setFetching(false); setErr(friendlyError(e)); setSlotsData({ key: slotKey, people: wantedPeople, list: [] });
      }
    })();
    return () => { cancelled = true; };
  }, [unitId, date, wantedPeople, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  // telefone completo: procura se a pessoa já é cliente (e já preenche o nome)
  const phoneOk = isValidBrPhone(phone);
  useEffect(() => {
    if (!phoneOk) { setKnown(null); return; }
    let alive = true;
    void requireSupabase().rpc("customers_directory" as never, { _q: phone.replace(/\D/g, "").slice(-8), _unit: null, _limit: 3, _offset: 0 } as never).then(({ data, error }) => {
      if (!alive || error || !Array.isArray(data)) return;
      const digits = phone.replace(/\D/g, "");
      const hit = (data as (Known & { phone_e164: string })[]).find((r) => r.phone_e164.endsWith(digits.slice(-10)));
      setKnown(hit ?? null);
      if (hit) setName((n) => (n.trim().length < 2 ? hit.full_name : n));
    });
    return () => { alive = false; };
  }, [phone, phoneOk]);

  const fresh = slotsData && slotsData.key === slotKey ? slotsData : null;
  // "pronto": os horários na tela são deste dia e desta quantidade de pessoas
  const settled = !!fresh && !fetching && fresh.people === people;
  const step1Ok = !!(unitId && date && time && people > 0 && settled);
  const step2Ok = name.trim().length >= 2 && phoneOk;
  const unitName = units.find((u) => u.id === unitId)?.name ?? "";

  const pickDate = (iso: string) => { setDate(iso); setTime(null); setNotice(null); setCalOpen(false); };
  const bump = (delta: number) => setPeopleRaw((r) => String(Math.min(MAX_PEOPLE, Math.max(1, parsePeople(r) + delta))));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (step < 2) { if ((step === 0 && step1Ok) || (step === 1 && step2Ok)) setStep(step + 1); return; }
    if (!step1Ok || !step2Ok) return;
    setSaving(true); setErr(null);
    const { data, error } = await requireSupabase().rpc("create_staff_reservation", {
      _unit_id: unitId, _date: date, _time: time, _party_size: people, _full_name: name.trim(), _phone: phone,
      _notes: notes.trim() || null, _origin: origin, _status: status,
    });
    setSaving(false);
    if (error) {
      setErr(friendlyError(error));
      if (String(error.message).includes("SLOT_UNAVAILABLE")) { setReload((n) => n + 1); setTime(null); setStep(0); }
      return;
    }
    const row = (Array.isArray(data) ? data[0] : data) as { id: string; protocol: string; status: string };
    toast.success(`Reserva ${row.protocol} criada`, { description: row.status === "confirmada" ? "Confirmação enviada ao WhatsApp do cliente." : status === "confirmada" ? "Ficou pendente: grupo grande precisa de um gestor para confirmar." : undefined });
    onClose();
    onCreated(row.id);
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle className="pr-10 text-2xl">Nova reserva</DialogTitle>
        <DialogDescription className={units.length === 1 ? "text-sm" : "sr-only"}>{units.length === 1 ? unitName : "Preencha em três passos"}</DialogDescription>
        <ol className="mt-2 flex items-center gap-2" aria-label="Passos">
          {STEPS.map((label, i) => (
            <li key={label} className="flex min-w-0 flex-1 flex-col gap-1" aria-current={i === step ? "step" : undefined}>
              <span className={cn("h-1.5 rounded-full transition-colors", i <= step ? "bg-brand" : "bg-border")} />
              <span className={cn("truncate text-xs", i === step ? "font-semibold text-foreground" : "text-muted-foreground")}>{i + 1}. {label}</span>
            </li>
          ))}
        </ol>
      </DialogHeader>
      {units.length === 0 ? (
        <p className="text-muted-foreground">Nenhuma unidade liberada para você.</p>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {step === 0 && (
            <>
              {units.length > 1 && (
                <L label="Unidade"><NativeSelect value={unitId} onChange={(e) => { setUnitId(e.target.value); setTime(null); setNotice(null); }} className="h-12 w-full">{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</NativeSelect></L>
              )}

              <L label={
                <span className="flex items-center justify-between gap-2">
                  <span className="min-w-0 truncate">Dia{inStrip && <span className="font-normal text-muted-foreground"> · {fromIsoDate(date).toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "")}</span>}</span>
                  <button
                    type="button" aria-expanded={calOpen} onClick={() => setCalOpen((o) => !o)}
                    className={cn("inline-flex h-9 shrink-0 select-none items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors", calOpen || !inStrip ? "tile-on" : "bg-surface")}
                  >
                    <CalendarDays className="h-4 w-4" aria-hidden="true" />
                    {inStrip ? "Outra data" : <span className="cap1">{fromIsoDate(date).toLocaleDateString("pt-BR", { weekday: "short", day: "numeric", month: "short" }).replace(/\./g, "")}</span>}
                  </button>
                </span>
              }>
                <div className="grid grid-cols-7 gap-1">
                  {days.map((d, i) => {
                    const iso = toIsoDate(d);
                    const on = date === iso;
                    return (
                      <button
                        type="button" key={iso} aria-pressed={on} aria-label={formatDateLong(iso)} onClick={() => pickDate(iso)}
                        className={cn("flex h-16 min-w-0 select-none flex-col items-center justify-center gap-1 rounded-xl transition-colors", on ? "tile-on" : "bg-surface")}
                      >
                        <span className="text-[10px] font-semibold leading-none tracking-tight opacity-80">{dayChipLabel(i, d)}</span>
                        <span className="text-xl font-bold leading-none tabular-nums">{d.getDate()}</span>
                      </button>
                    );
                  })}
                </div>
                {calOpen && (
                  <div className="fade-up mt-2 flex justify-center rounded-2xl bg-surface py-2">
                    <Calendar
                      mode="single" locale={ptBR} className="bg-transparent [--cell-size:2.4rem]"
                      selected={fromIsoDate(date)} defaultMonth={fromIsoDate(date)}
                      onSelect={(d) => { if (d) pickDate(toIsoDate(d)); }}
                      disabled={{ before: fromIsoDate(today) }} startMonth={fromIsoDate(today)} endMonth={lastDay}
                      classNames={{ day: "group/day relative aspect-square h-full w-full select-none p-0 text-center [&_button]:rounded-full", today: "bg-accent text-accent-foreground rounded-full" }}
                    />
                  </div>
                )}
              </L>

              <L label="Quantas pessoas">
                <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-2">
                  <button type="button" aria-label="Menos uma pessoa" disabled={people <= 1} onClick={() => bump(-1)}
                    className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-surface transition-transform active:scale-95 disabled:opacity-35"><Minus className="h-6 w-6" /></button>
                  <div className="min-w-0 text-center">
                    <input
                      value={peopleRaw} inputMode="numeric" maxLength={3} autoComplete="off" data-keep-size aria-label="Quantidade de pessoas" placeholder="0"
                      onChange={(e) => { const digits = e.target.value.replace(/\D/g, ""); setPeopleRaw(digits === "" ? "" : String(parsePeople(digits))); }}
                      onFocus={(e) => e.currentTarget.select()}
                      className="w-full min-w-0 bg-transparent text-center text-4xl font-bold leading-none tabular-nums outline-none placeholder:text-muted-foreground focus-visible:underline focus-visible:decoration-brand focus-visible:decoration-4 focus-visible:underline-offset-8"
                    />
                    <p className="mt-1 text-xs text-muted-foreground">{people === 1 ? "pessoa" : "pessoas"}</p>
                  </div>
                  <button type="button" aria-label="Mais uma pessoa" disabled={people >= MAX_PEOPLE} onClick={() => bump(1)}
                    className="flex h-12 w-12 select-none items-center justify-center rounded-full bg-brand text-brand-foreground transition-transform active:scale-95 disabled:opacity-35"><Plus className="h-6 w-6" /></button>
                </div>
                <div className="mt-3 grid grid-cols-6 gap-2">
                  {QUICK_STAFF.map((n) => (
                    <button type="button" key={n} aria-pressed={people === n} onClick={() => setPeopleRaw(String(n))}
                      className={cn("h-11 select-none rounded-full text-base font-semibold transition-colors", people === n ? "tile-on" : "bg-surface")}>{n}</button>
                  ))}
                </div>
              </L>

              <L label={<span className="flex items-center justify-between gap-2">Horário {people >= 1 && !settled && fresh && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-label="Atualizando horários" />}</span>}>
                {notice && <p role="status" className="mb-2 rounded-xl bg-surface p-3 text-sm">{notice}</p>}
                {/* altura mínima: a área não encolhe e estica enquanto os horários chegam */}
                <div className="min-h-[8.5rem]" aria-busy={!settled}>
                  {people < 1 ? (
                    <p className="rounded-xl bg-surface p-3 text-sm text-muted-foreground">Diga quantas pessoas vão para ver os horários.</p>
                  ) : !fresh ? (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" aria-label="Buscando horários">
                      {Array.from({ length: 8 }, (_, i) => <span key={i} className="h-11 animate-pulse rounded-xl bg-surface" />)}
                    </div>
                  ) : fresh.list.length === 0 ? (
                    <p className="rounded-xl bg-surface p-3 text-sm text-muted-foreground">Sem horário livre nesse dia para {pessoas(wantedPeople)} (a unidade pode estar fechada ou lotada). Tente outra data.</p>
                  ) : (
                    <div className={cn("grid grid-cols-3 gap-2 transition-opacity sm:grid-cols-4", !settled && "pointer-events-none opacity-50")}>
                      {fresh.list.map((s) => (
                        <button type="button" key={s.slot_time} aria-pressed={time === s.slot_time} disabled={!settled}
                          onClick={() => { setNotice(null); setTime(s.slot_time); }}
                          className={cn("h-11 select-none rounded-xl text-base font-semibold tabular-nums transition-colors", time === s.slot_time ? "bg-brand text-brand-foreground" : "bg-surface")}>
                          {hhmm(s.slot_time)}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </L>
            </>
          )}
          {step === 1 && (
            <>
              <L label="WhatsApp do cliente"><Input autoFocus value={phone} inputMode="tel" onChange={(e) => setPhone(maskBrPhone(e.target.value))} placeholder="(62) 99999-0000" className="h-14 rounded-xl text-lg" /></L>
              {known && (
                <p className="flex items-start gap-2 rounded-xl bg-surface p-3 text-sm" role="status"><UserCheck className="mt-0.5 h-4 w-4 shrink-0 text-status-confirmed" aria-hidden="true" />
                  <span><span className="font-medium">Cliente já cadastrado:</span> {known.full_name} · {known.reservations_count} {known.reservations_count === 1 ? "reserva" : "reservas"}{known.last_reservation ? `, última em ${formatDateLong(known.last_reservation)}` : ""}.</span></p>
              )}
              <L label="Nome do cliente"><Input value={name} maxLength={120} autoComplete="off" onChange={(e) => setName(e.target.value)} className="h-14 rounded-xl text-lg" /></L>
            </>
          )}
          {step === 2 && (
            <>
              <dl className="space-y-1.5 rounded-2xl bg-surface p-4 text-sm">
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Cliente</dt><dd className="min-w-0 truncate font-medium">{name.trim()}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">WhatsApp</dt><dd className="font-medium">{phone}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Quando</dt><dd className="cap1 text-right font-medium">{formatDateLong(date)} às {time ? hhmm(time) : ""}</dd></div>
                <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Pessoas · unidade</dt><dd className="text-right font-medium">{people} · {unitName}</dd></div>
              </dl>
              <L label="Observação (opcional)"><Textarea value={notes} maxLength={500} placeholder="Aniversário, cadeirinha, mesa perto da janela…" onChange={(e) => setNotes(e.target.value)} className="rounded-xl" /></L>
              {/* o que quase ninguém muda fica fechado: a reserva sai como "Telefone · Confirmada" */}
              <details className="rounded-2xl bg-surface px-3">
                <summary className="flex min-h-12 cursor-pointer select-none items-center justify-between gap-2 text-sm font-medium">
                  Mais opções <span className="text-xs font-normal text-muted-foreground">{ORIGIN_LABEL[origin]} · {status === "confirmada" ? "Confirmada" : "Pendente"}</span>
                </summary>
                <div className="grid grid-cols-2 gap-3 pb-3">
                  <L label="Como chegou">
                    <NativeSelect value={origin} onChange={(e) => setOrigin(e.target.value as ReservationOrigin)} className="w-full">
                      {STAFF_ORIGINS.map((o) => <option key={o} value={o}>{ORIGIN_LABEL[o]}</option>)}
                    </NativeSelect>
                  </L>
                  <L label="Status inicial">
                    <NativeSelect value={status} onChange={(e) => setStatus(e.target.value as "confirmada" | "pendente")} className="w-full">
                      <option value="confirmada">Confirmada</option>
                      <option value="pendente">Pendente</option>
                    </NativeSelect>
                  </L>
                </div>
              </details>
              {status === "confirmada" && <p className="flex items-start gap-2 rounded-xl bg-surface p-3 text-xs text-muted-foreground"><MessageCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />Ao criar como Confirmada, o cliente recebe a confirmação no WhatsApp ({phone}).</p>}
            </>
          )}
          {err && <p role="alert" className="rounded-xl bg-surface p-3 text-sm text-destructive">{err}</p>}
          {/* botões sempre à vista, mesmo com a lista de horários comprida */}
          <div className="sticky bottom-0 -mx-4 -mb-4 flex gap-2 border-t bg-background px-4 pb-4 pt-3 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6">
            {step > 0 && <Button type="button" variant="outline" size="lg" className="h-14" onClick={() => setStep(step - 1)}><ArrowLeft />Voltar</Button>}
            <Button type="submit" size="lg" className="h-14 flex-1 text-base" disabled={saving || (step === 0 && !step1Ok) || (step === 1 && !step2Ok)}>
              {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : step === 0 && !time ? "Escolha o horário" : step < 2 ? <>Continuar<ArrowRight /></> : "Criar reserva"}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

function L({ label, className, children }: { label: React.ReactNode; className?: string; children: React.ReactNode }) {
  const id = React.useId();
  // campo único (Input, select, textarea): o rótulo aponta para ele; o resto (ex.: quantidade de pessoas) vira grupo
  const field = React.isValidElement<{ "aria-labelledby"?: string; "aria-label"?: string }>(children) && typeof children.type !== "string" && !(children.props as { "aria-label"?: string })["aria-label"];
  return (
    // <div>, não <label>: no Safari do iPhone o toque dentro de um label vira toque no primeiro botão (o "−" da quantidade de pessoas)
    <div role={field ? undefined : "group"} aria-labelledby={field ? undefined : id} className={cn("block min-w-0", className)}>
      <span id={id} className="mb-2 block text-sm font-medium">{label}</span>
      {field ? React.cloneElement(children as React.ReactElement<{ "aria-labelledby"?: string }>, { "aria-labelledby": id }) : children}
    </div>
  );
}
