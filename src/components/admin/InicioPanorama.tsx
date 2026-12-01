import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Sparkles, Users } from "lucide-react";
import { getFocusUnit } from "@/lib/scope";
import { useScope } from "@/lib/scope-context";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorState, StatusBadge } from "@/components/admin/bits";
import { sinceLabel } from "@/lib/crm";
import { friendlyError, requireSupabase } from "@/lib/supabase";
import { hhmm } from "@/lib/format";
import { ORIGIN_LABEL, todaySaoPaulo, type ReservationOrigin } from "@/lib/reservations";
import { brtDayStart, monthCreatedRange, monthLabel, monthRange, monthShort, plural, shiftMonth, summarizeMade, summarizeMonth, upcomingMonths, visitDayLabel, type AgendaRow, type MadeRow, type MonthRow } from "@/lib/panorama";
import { useSwr } from "@/lib/swr";
import { cn } from "@/lib/utils";

const AGENDA_MONTHS = 4;

/* ------------------------------------------------------------------ Entraram agora */

type MadeNow = { id: string; reservation_date: string; reservation_time: string; party_size: number; status: string; origin: string | null; created_at: string; customers: { full_name: string } | null; units: { name: string } | null };
type Recent = { today: { reservas: number; pessoas: number }; list: MadeNow[] };

async function loadRecent(): Promise<Recent> {
  const sb = requireSupabase();
  const unit = getFocusUnit();
  let listQ = sb.from("reservations").select("id,reservation_date,reservation_time,party_size,status,origin,created_at,customers(full_name),units(name)").order("created_at", { ascending: false }).limit(5);
  let todayQ = sb.from("reservations").select("party_size,status").gte("created_at", brtDayStart(todaySaoPaulo())).limit(2000);
  if (unit) { listQ = listQ.eq("unit_id", unit); todayQ = todayQ.eq("unit_id", unit); }
  const [l, t] = await Promise.all([listQ, todayQ]);
  if (l.error) throw l.error;
  if (t.error) throw t.error;
  const made = (t.data ?? []) as { party_size: number; status: string }[];
  const alive = made.filter((x) => x.status !== "cancelada");
  return { today: { reservas: alive.length, pessoas: alive.reduce((s, x) => s + x.party_size, 0) }, list: (l.data ?? []) as unknown as MadeNow[] };
}

/** Últimos pedidos que entraram, de qualquer data de visita: quem acabou de reservar para o mês que vem vê a reserva aqui na hora. */
export function RecentlyMade({ version, onOpen }: { version: string; onOpen: (id: string) => void }) {
  const { unitId } = useScope();
  const { data, error, reload } = useSwr<Recent>(`recentes:${todaySaoPaulo()}:${unitId ?? "todas"}`, loadRecent, [version]);
  const err = error ? friendlyError(error) : null;
  return (
    <section className="mt-5" aria-labelledby="entraram-agora">
      <div className="flex items-end justify-between gap-3">
        <h2 id="entraram-agora" className="flex items-center gap-2 text-base font-semibold"><Sparkles className="h-4 w-4 text-muted-foreground" aria-hidden="true" />Entraram agora</h2>
        {data && <p className="text-xs text-muted-foreground">Hoje: {plural(data.today.reservas, "reserva feita", "reservas feitas")} · {plural(data.today.pessoas, "pessoa", "pessoas")}</p>}
      </div>
      <p className="mt-0.5 text-xs text-muted-foreground">Pedidos mais recentes, para qualquer data. A data da visita pode ser em outro dia ou mês.</p>
      {err ? <ErrorState message={err} onRetry={reload} /> : !data ? (
        <div className="mt-2 space-y-2">{[0, 1].map((i) => <Skeleton key={i} className="h-16 rounded-2xl" />)}</div>
      ) : data.list.length === 0 ? (
        <p className="mt-2 rounded-2xl bg-card p-4 text-sm text-muted-foreground shadow-soft">Ainda não entrou nenhuma reserva.</p>
      ) : (
        <ul className="mt-2 space-y-2">
          {data.list.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id)} className="grid min-h-16 w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-2xl bg-card p-3 text-left shadow-soft">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{r.customers?.full_name ?? "Cliente"}</span>
                  <span className="block text-xs text-muted-foreground">Visita {visitDayLabel(r.reservation_date)} às {hhmm(r.reservation_time)} · {plural(r.party_size, "pessoa", "pessoas")}{r.units?.name ? ` · ${r.units.name}` : ""}</span>
                  <span className="block text-xs text-muted-foreground">Entrou {sinceLabel(r.created_at)}{r.origin ? ` · ${ORIGIN_LABEL[r.origin as ReservationOrigin] ?? r.origin}` : ""}</span>
                </span>
                <StatusBadge status={r.status} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ Panorama do mês */

type Panorama = { month: ReturnType<typeof summarizeMonth>; made: ReturnType<typeof summarizeMade>; agenda: ReturnType<typeof upcomingMonths> };

async function loadPanorama(ym: string, unitNames: Map<string, string>): Promise<Panorama> {
  const sb = requireSupabase();
  const unit = getFocusUnit();
  const visit = monthRange(ym);
  const created = monthCreatedRange(ym);
  const now = todaySaoPaulo().slice(0, 7);
  const agendaRange = { from: monthRange(now).from, to: monthRange(shiftMonth(now, AGENDA_MONTHS - 1)).to };
  let monthQ = sb.from("reservations").select("party_size,status,origin,unit_id").gte("reservation_date", visit.from).lte("reservation_date", visit.to).limit(5000);
  let madeQ = sb.from("reservations").select("party_size,status,reservation_date").gte("created_at", created.from).lt("created_at", created.to).limit(5000);
  let agendaQ = sb.from("reservations").select("reservation_date,party_size,status").gte("reservation_date", agendaRange.from).lte("reservation_date", agendaRange.to).limit(5000);
  if (unit) { monthQ = monthQ.eq("unit_id", unit); madeQ = madeQ.eq("unit_id", unit); agendaQ = agendaQ.eq("unit_id", unit); }
  const [mo, ma, ag] = await Promise.all([monthQ, madeQ, agendaQ]);
  if (mo.error) throw mo.error;
  if (ma.error) throw ma.error;
  if (ag.error) throw ag.error;
  return {
    month: summarizeMonth((mo.data ?? []) as MonthRow[], (id) => unitNames.get(id) ?? "Unidade"),
    made: summarizeMade((ma.data ?? []) as MadeRow[], ym),
    agenda: upcomingMonths((ag.data ?? []) as AgendaRow[], now, AGENDA_MONTHS),
  };
}

const STATUS_DOT: Record<string, string> = { pendente: "bg-status-pending", confirmada: "bg-status-confirmed", concluida: "bg-status-done", nao_compareceu: "bg-status-noshow", cancelada: "bg-status-cancelled" };

export function MonthPanorama({ units, version }: { units: { id: string; name: string }[]; version: string }) {
  const { unitId } = useScope();
  const current = todaySaoPaulo().slice(0, 7);
  const [ym, setYm] = useState(current);
  const unitNames = new Map(units.map((u) => [u.id, u.name]));
  const { data, error, reload } = useSwr<Panorama>(`panorama:${ym}:${unitId ?? "todas"}:${units.length}`, () => loadPanorama(ym, unitNames), [version], "panorama");
  const err = error ? friendlyError(error) : null;
  const range = monthRange(ym);
  const m = data?.month;
  const bigger = (list: { count: number }[]) => Math.max(1, ...list.map((x) => x.count));

  return (
    <section className="mt-6 rounded-3xl bg-card p-4 shadow-soft sm:p-5" aria-labelledby="panorama-mes">
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" className="h-11 w-11 shrink-0 p-0" aria-label="Mês anterior" onClick={() => setYm(shiftMonth(ym, -1))}><ChevronLeft className="h-5 w-5" aria-hidden="true" /></Button>
        <div className="min-w-0 text-center">
          <h2 id="panorama-mes" className="truncate text-lg font-semibold">{monthLabel(ym)}</h2>
          <p className="text-xs text-muted-foreground">Panorama do mês por data da visita</p>
        </div>
        <Button variant="ghost" className="h-11 w-11 shrink-0 p-0" aria-label="Próximo mês" onClick={() => setYm(shiftMonth(ym, 1))}><ChevronRight className="h-5 w-5" aria-hidden="true" /></Button>
      </div>
      {ym !== current && <div className="mt-1 text-center"><Button variant="link" className="h-9 text-xs" onClick={() => setYm(current)}>Voltar para {monthLabel(current)}</Button></div>}

      {err ? <ErrorState message={err} onRetry={reload} /> : (
        <>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Kpi icon={CalendarDays} label="Reservas" value={m ? m.reservas : null} />
            <Kpi icon={Users} label="Pessoas" value={m ? m.pessoas : null} />
            <Kpi label="Pendentes" value={m ? m.pendentes : null} tone="pending" />
            <Kpi label="Canceladas" value={m ? m.canceladas : null} tone="cancelled" hint="não entram nos totais" />
          </div>

          {m && m.reservas > 0 && (
            <div className="mt-4">
              <p className="text-xs font-medium text-muted-foreground">Situação ({plural(m.reservas, "reserva", "reservas")})</p>
              <div className="mt-2 flex h-2.5 overflow-hidden rounded-full bg-surface" role="img" aria-label={`Pendentes ${m.pendentes}, confirmadas ${m.confirmadas}, concluídas ${m.concluidas}, não compareceu ${m.naoCompareceu}`}>
                {([["pendente", m.pendentes], ["confirmada", m.confirmadas], ["concluida", m.concluidas], ["nao_compareceu", m.naoCompareceu]] as const).filter(([, n]) => n > 0).map(([k, n]) => (
                  <span key={k} className={cn("h-full border-r-2 border-card last:border-r-0", STATUS_DOT[k])} style={{ width: `${(n / m.reservas) * 100}%` }} />
                ))}
              </div>
              <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1 text-xs">
                {([["pendente", "Pendentes", m.pendentes], ["confirmada", "Confirmadas", m.confirmadas], ["concluida", "Concluídas", m.concluidas], ["nao_compareceu", "Não compareceu", m.naoCompareceu]] as const).map(([k, label, n]) => (
                  <li key={k} className="flex items-center gap-1.5"><span className={cn("h-2 w-2 shrink-0 rounded-full", STATUS_DOT[k])} aria-hidden="true" /><span className="text-muted-foreground">{label}</span><span className="font-semibold tabular-nums">{n}</span></li>
                ))}
              </ul>
            </div>
          )}
          {m && m.reservas === 0 && <p className="mt-4 rounded-2xl bg-surface p-3 text-sm text-muted-foreground">Nenhuma reserva com visita em {monthLabel(ym)}{data && data.made.reservas > 0 ? `, mas entraram ${plural(data.made.reservas, "pedido", "pedidos")} neste mês para outras datas (veja abaixo)` : ""}.</p>}

          {data && (
            <div className="mt-4 rounded-2xl bg-surface p-3">
              <p className="text-xs font-medium text-muted-foreground">Pedidos que entraram em {monthLabel(ym)} (pelo dia em que foram feitos)</p>
              <p className="mt-1 text-sm"><span className="text-lg font-semibold tabular-nums">{data.made.reservas}</span> {data.made.reservas === 1 ? "reserva" : "reservas"} · <span className="font-semibold tabular-nums">{data.made.pessoas}</span> {data.made.pessoas === 1 ? "pessoa" : "pessoas"}</p>
              <p className="mt-0.5 text-xs text-muted-foreground">{data.made.paraEsteMes} para visitar neste mês · {data.made.paraOutrosMeses} para outros meses{data.made.canceladas > 0 ? ` · ${data.made.canceladas} ${data.made.canceladas === 1 ? "cancelada" : "canceladas"} (fora da conta)` : ""}</p>
            </div>
          )}

          {m && m.porOrigem.length > 0 && (
            <div className="mt-4">
              <p className="text-xs font-medium text-muted-foreground">Como chegou</p>
              <ul className="mt-2 space-y-2">
                {m.porOrigem.map((o) => <BarRow key={o.key} label={o.label} count={o.count} max={bigger(m.porOrigem)} />)}
              </ul>
            </div>
          )}

          {m && m.porUnidade.length > 1 && (
            <div className="mt-4">
              <p className="text-xs font-medium text-muted-foreground">Por unidade</p>
              <ul className="mt-2 space-y-2">
                {m.porUnidade.map((o) => <BarRow key={o.key} label={o.label} count={o.count} max={bigger(m.porUnidade)} />)}
              </ul>
            </div>
          )}

          {data && (
            <div className="mt-4">
              <p className="text-xs font-medium text-muted-foreground">Próximos meses (reservas por data da visita)</p>
              <div className="mt-2 grid grid-cols-4 gap-2">
                {data.agenda.map((a) => (
                  <button key={a.ym} type="button" onClick={() => setYm(a.ym)} aria-pressed={a.ym === ym} className={cn("min-h-14 rounded-2xl border px-1 py-2 text-center", a.ym === ym ? "border-primary bg-primary/10" : "border-transparent bg-surface")}>
                    <span className="block text-xs text-muted-foreground">{monthShort(a.ym)}{a.ym.slice(0, 4) !== current.slice(0, 4) ? ` ${a.ym.slice(2, 4)}` : ""}</span>
                    <span className="block text-lg font-semibold tabular-nums">{a.reservas}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="mt-4 text-right">
            <Button asChild variant="ghost" className="h-11 px-3 text-sm"><Link to="/admin/reservas" search={{ view: "lista", cal: "mes", periodo: "intervalo", de: range.from, ate: range.to, pagina: 1 }}>Ver todas as reservas do mês</Link></Button>
          </div>
        </>
      )}
    </section>
  );
}

function Kpi({ icon: Icon, label, value, tone, hint }: { icon?: typeof Users; label: string; value: number | null; tone?: "pending" | "cancelled"; hint?: string }) {
  return (
    <div className={cn("min-w-0 rounded-2xl p-3", tone === "pending" ? "bg-status-pending-bg text-status-pending" : tone === "cancelled" ? "bg-status-cancelled-bg text-status-cancelled" : "bg-surface")}>
      <p className={cn("flex items-center gap-1.5 truncate text-xs", !tone && "text-muted-foreground")}>{Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}{label}</p>
      {value === null ? <Skeleton className="mt-2 h-8 w-12" /> : <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>}
      {hint && <p className="truncate text-[11px] opacity-80">{hint}</p>}
    </div>
  );
}

function BarRow({ label, count, max }: { label: string; count: number; max: number }) {
  return (
    <li className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_2rem] items-center gap-2 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_2.5rem]">
      <span className="truncate text-xs text-muted-foreground sm:text-sm">{label}</span>
      <span className="h-2 overflow-hidden rounded-full bg-surface"><span className="block h-full rounded-full bg-primary" style={{ width: `${Math.max(4, (count / max) * 100)}%` }} /></span>
      <span className="text-right font-semibold tabular-nums">{count}</span>
    </li>
  );
}
