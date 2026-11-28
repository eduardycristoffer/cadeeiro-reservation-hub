import { createFileRoute, Link } from "@tanstack/react-router";
import { getFocusUnit, scopedUnits } from "@/lib/scope";
import { useCallback, useEffect, useState } from "react";
import { CalendarDays, CheckCircle2, ChevronRight, Clock, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import { PendingActions, RejectSheet } from "@/components/admin/approvals";
import { useAuth } from "@/lib/auth";
import { useScope } from "@/lib/scope-context";
import { UnitFocusTag } from "@/components/admin/UnitFocusTag";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState, ErrorState, StatusBadge } from "@/components/admin/bits";
import { NewReservationDialog } from "@/components/admin/NewReservationDialog";
import { ReservationDrawer } from "@/components/admin/ReservationDrawer";
import { ConfirmArrivalDialog } from "@/components/admin/ConfirmArrivalDialog";
import { useSkipArrivalConfirm } from "@/lib/arrival-confirm";
import { friendlyError, requireSupabase } from "@/lib/supabase";
import { hhmm } from "@/lib/format";
import { todaySaoPaulo } from "@/lib/reservations";
import { usePendingCount, useQueued } from "@/lib/approvals";
import { useSwr } from "@/lib/swr";

export const Route = createFileRoute("/admin/")({
  head: () => ({ meta: [
    { title: "Hoje — Candeeiro Gestão" },
    { name: "description", content: "Reservas e pessoas previstas na Rede Candeeiro." },
    { property: "og:title", content: "Hoje — Candeeiro Gestão" },
    { property: "og:description", content: "Reservas e pessoas previstas na Rede Candeeiro." },
    { property: "og:type", content: "website" },
    { name: "twitter:card", content: "summary_large_image" },
    { name: "robots", content: "noindex" },
  ] }),
  component: AdminHome,
});

const ROLE_LABEL = { super_admin: "Super Admin", gestor: "Admin", funcionario: "Operador" } as const;
type TodayRow = { id: string; reservation_time: string; party_size: number; status: string; arrived_at: string | null; is_large_group: boolean; customers: { full_name: string } | null; units: { name: string } | null };
type Month = { reservas: number; pessoas: number; pendentes: number; canceladas: number };
type Data = { rows: TodayRow[]; sac: number | null; month: Month | null };

async function load(): Promise<Data> {
  const sb = requireSupabase();
  const today = todaySaoPaulo();
  const [y, m] = today.split("-").map(Number) as [number, number];
  const first = `${y}-${String(m).padStart(2, "0")}-01`;
  const last = `${y}-${String(m).padStart(2, "0")}-${String(new Date(y, m, 0).getDate()).padStart(2, "0")}`;
  const unit = getFocusUnit();
  let todayQ = sb.from("reservations").select("id,reservation_time,party_size,status,arrived_at,is_large_group,customers(full_name),units(name)")
    .eq("reservation_date", today).in("status", ["pendente", "confirmada", "concluida"]).order("reservation_time").limit(300);
  let monthQ = sb.from("reservations").select("party_size,status").gte("reservation_date", first).lte("reservation_date", last).limit(5000);
  if (unit) { todayQ = todayQ.eq("unit_id", unit); monthQ = monthQ.eq("unit_id", unit); }
  const [r, s, mo] = await Promise.all([
    todayQ,
    sb.from("sac_tickets").select("id", { count: "exact", head: true }).in("status", ["aberto", "em_andamento", "aguardando_cliente"]),
    monthQ,
  ]);
  if (r.error) throw r.error;
  let month: Month | null = null;
  if (!mo.error) {
    month = { reservas: 0, pessoas: 0, pendentes: 0, canceladas: 0 };
    for (const x of (mo.data ?? []) as { party_size: number; status: string }[]) {
      if (x.status === "cancelada") { month.canceladas++; continue; }
      month.reservas++; month.pessoas += x.party_size;
      if (x.status === "pendente") month.pendentes++;
    }
  }
  return { rows: (r.data ?? []) as unknown as TodayRow[], sac: s.error ? null : s.count ?? 0, month };
}

function AdminHome() {
  const { roles } = useAuth();
  const { unitId: focusUnit } = useScope();
  const pending = usePendingCount();
  const queued = useQueued();
  const [tick, setTick] = useState(0);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [arriveRow, setArriveRow] = useState<TodayRow | null>(null);
  const [skipArrivalAsk, setSkipArrivalAsk] = useSkipArrivalConfirm();
  const [units, setUnits] = useState<{ id: string; name: string }[]>([]);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  // mostra o último resultado na hora ao voltar para "Hoje" e atualiza por trás
  const { data, error } = useSwr<Data>(`hoje:${todaySaoPaulo()}:${focusUnit ?? "todas"}`, load, [tick, pending]);
  const err = error ? friendlyError(error) : null;
  useEffect(() => { scopedUnits("id,name").order("sort_order").order("name").then(({ data }) => setUnits((data ?? []) as { id: string; name: string }[])); }, []);

  const people = data?.rows.reduce((s, r) => s + r.party_size, 0) ?? 0;
  const groups = new Map<string, TodayRow[]>();
  for (const r of data?.rows ?? []) { const k = hhmm(r.reservation_time); groups.set(k, [...(groups.get(k) ?? []), r]); }
  const nextArrival = data?.rows.find((r) => r.status === "confirmada" && !r.arrived_at && hhmm(r.reservation_time) >= new Date().toLocaleTimeString("pt-BR", { timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit" }));
  async function arrival(id: string) {
    setBusyId(id);
    try {
      const { error } = await requireSupabase().rpc("mark_reservation_arrived", { _reservation_id: id });
      if (error) throw error;
      toast.success("Chegada registrada"); refresh();
    } catch (e) { toast.error(friendlyError(e)); } finally { setBusyId(null); setArriveRow(null); }
  }

  return (
    <div className="fade-up">
      <p className="text-sm text-muted-foreground">{roles.map((r) => ROLE_LABEL[r]).join(" · ")}</p>
      <h1 className="mt-1 text-4xl font-semibold">Hoje</h1>
      <UnitFocusTag className="mt-1" />
      <p className="cap1 text-sm text-muted-foreground">{new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" })}</p>

      <Button className="mt-5 h-14 w-full text-lg" onClick={() => setCreating(true)}><Plus className="h-5 w-5" /> Nova reserva</Button>

      {pending ? (
        <Link to="/admin/aprovacoes" className="mt-4 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-3xl bg-status-pending-bg p-4 text-status-pending shadow-soft sm:p-5">
          <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
          <span className="min-w-0"><span className="block text-lg font-semibold">{pending} aguardando aprovação</span><span className="block text-sm">Toque para aprovar ou recusar</span></span>
          <ChevronRight className="h-5 w-5" aria-hidden="true" />
        </Link>
      ) : null}

      <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-4">
        <Stat icon={CalendarDays} label="Reservas" value={data ? data.rows.length : null} />
        <Stat icon={Users} label="Pessoas" value={data ? people : null} />
        <Stat icon={CheckCircle2} label="Pendentes" value={pending} />
      </div>

      {nextArrival && <section className="mt-5 border-y py-4"><p className="text-xs font-medium text-muted-foreground">Próxima chegada</p><p className="mt-1 text-lg font-semibold">{hhmm(nextArrival.reservation_time)} · {nextArrival.customers?.full_name}</p><p className="text-sm text-muted-foreground">{nextArrival.party_size} pessoas · {nextArrival.units?.name}</p></section>}

      {/* o resumo do mês continua aqui, mas fechado: a tela abre só com o que se faz agora */}
      <details className="mt-5 rounded-2xl bg-card px-4 shadow-soft">
        <summary className="flex min-h-12 cursor-pointer select-none items-center justify-between gap-2 text-sm font-semibold"><span><span className="capitalize">{new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", month: "long" })}</span> · resumo do mês</span><ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" /></summary>
        <div className="grid grid-cols-3 gap-2 pb-3 sm:gap-4">
          <Stat icon={CalendarDays} label="Reservas" value={data ? (data.month?.reservas ?? null) : null} />
          <Stat icon={Users} label="Pessoas" value={data ? (data.month?.pessoas ?? null) : null} />
          <Stat icon={CheckCircle2} label="Pendentes" value={data ? (data.month?.pendentes ?? null) : null} />
        </div>
        {data?.month && data.month.canceladas > 0 && <p className="pb-3 text-xs text-muted-foreground">{data.month.canceladas} {data.month.canceladas === 1 ? "cancelada" : "canceladas"} no mês (não entram nos números acima).</p>}
      </details>

      <section className="mt-6">
        <div className="flex items-center justify-between gap-3 border-b py-2">
          <h2 className="text-base font-semibold">Reservas de hoje por horário</h2>
          <Button asChild variant="ghost" className="h-11 shrink-0 px-3 text-sm"><Link to="/admin/reservas" search={{ view: "lista", cal: "mes", periodo: "hoje", pagina: 1 }}>Ver todas</Link></Button>
        </div>
        {err ? <ErrorState message={err} onRetry={refresh} /> : !data ? (
          <div className="space-y-2 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12 rounded-xl" />)}</div>
        ) : data.rows.length === 0 ? (
          <EmptyState icon={Clock} title="Nenhuma reserva para hoje" action={<Button className="h-11" onClick={() => setCreating(true)}>Criar reserva</Button>} />
        ) : (
          <ol className="divide-y">
            {[...groups.entries()].map(([time, list]) => (
              <li key={time} className="grid grid-cols-[2.75rem_minmax(0,1fr)] gap-2 py-3">
                <span className="pt-2.5 text-sm font-semibold tabular-nums">{time}</span>
                <ul className="min-w-0 space-y-1">
                  {list.map((r) => (
                    <li key={r.id} className="rounded-2xl bg-card p-3 shadow-soft">
                      <Button variant="ghost" onClick={() => setOpenId(r.id)} className="h-auto min-h-11 w-full justify-between rounded-xl px-0 text-left text-sm">
                        <span className="min-w-0 whitespace-normal"><span className="block font-medium">{r.customers?.full_name ?? "Cliente"}</span><span className="block text-xs text-muted-foreground">{r.party_size} pessoas · {r.units?.name}</span></span>
                        <StatusBadge status={r.status} />
                      </Button>
                      {!queued.has(r.id) && r.status === "pendente" ? <PendingActions id={r.id} onChanged={refresh} size="default" className="mt-2" /> : r.status === "confirmada" ? <div className="mt-2 grid grid-cols-[minmax(0,1fr)_auto] gap-2"><Button className="h-11" disabled={busyId === r.id || !!r.arrived_at} onClick={() => (skipArrivalAsk ? void arrival(r.id) : setArriveRow(r))}>{r.arrived_at ? "Já chegou" : "Chegou"}</Button><Button variant="ghost" className="h-11 px-4 text-destructive" onClick={() => setCancelId(r.id)}>Cancelar</Button></div> : null}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </section>

      <ReservationDrawer id={openId} tick={tick} onClose={() => setOpenId(null)} onChanged={refresh} />
      <ConfirmArrivalDialog
        open={!!arriveRow}
        summary={arriveRow ? `${arriveRow.customers?.full_name ?? "Cliente"} · ${hhmm(arriveRow.reservation_time)} · ${arriveRow.party_size} ${arriveRow.party_size === 1 ? "pessoa" : "pessoas"}` : undefined}
        busy={!!arriveRow && busyId === arriveRow.id}
        onConfirm={(dontShowAgain) => { if (dontShowAgain) setSkipArrivalAsk(true); if (arriveRow) void arrival(arriveRow.id); }}
        onClose={() => setArriveRow(null)}
      />
      <RejectSheet ids={cancelId ? [cancelId] : []} refused={false} onClose={() => setCancelId(null)} onDone={refresh} />
      <NewReservationDialog open={creating} units={units} onClose={() => setCreating(false)} onCreated={(id) => { refresh(); setOpenId(id); }} />
    </div>
  );
}

function Stat({ icon: Icon, label, value }: { icon: typeof Users; label: string; value: number | string | null }) {
  return (
    <div className="min-w-0 rounded-2xl bg-card p-3 shadow-soft sm:rounded-3xl sm:p-5">
      <p className="flex items-center gap-1.5 truncate text-xs text-muted-foreground sm:text-sm"><Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{label}</p>
      {value === null ? <Skeleton className="mt-2 h-8 w-12" /> : <p className="mt-1 text-2xl font-semibold tabular-nums sm:text-4xl">{value}</p>}
    </div>
  );
}
