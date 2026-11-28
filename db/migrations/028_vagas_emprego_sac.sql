-- 028: Vagas de emprego (currículos) no SAC, separadas dos chamados.
-- O atendente do WhatsApp pede o currículo de quem pergunta por emprego e registra aqui com a categoria vaga_emprego.
-- O painel mostra isso numa aba própria (Vagas de emprego). Os chamados (reclamações etc.), o contador do menu,
-- os indicadores do SAC e o relatório de SAC NÃO contam as vagas.
-- Depende da 027 (valor novo do enum); as comparações usam ::text para não depender de a 027 já estar confirmada.
-- Só substitui funções, mantendo assinaturas e permissões.

create or replace function public.sac_list(
  _status public.sac_status default null, _unit uuid default null, _category public.sac_category default null,
  _type text default null, _priority public.sac_priority default null, _assignee uuid default null,
  _origin text default null, _from date default null, _to date default null, _overdue boolean default false,
  _q text default null, _limit integer default 50, _offset integer default 0)
returns table (id uuid, protocol text, unit_id uuid, unit_name text, status public.sac_status, category public.sac_category,
  complaint_type text, priority public.sac_priority, subject text, origin text, opened_at timestamptz, due_at timestamptz,
  resolved_at timestamptz, first_response_at timestamptz, assigned_to uuid, assignee_name text,
  customer_name text, customer_phone text, sla_state text, reopened_count integer, total bigint)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
declare v_q text := nullif(btrim(coalesce(_q,'')), ''); v_digits text := regexp_replace(coalesce(_q,''), '\D', '', 'g');
begin
  if not public.is_staff(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  return query
  with base as (
    select t.*, coalesce(t.due_at, t.opened_at + make_interval(hours => public.sac_priority_hours(t.organization_id, t.priority))) as eff_due
    from public.sac_tickets t
    where public._sac_can(auth.uid(), t.unit_id)
      and (_status is null or t.status = _status)
      and (_unit is null or t.unit_id = _unit)
      and (case when _category is null then t.category::text <> 'vaga_emprego' else t.category = _category end)
      and (_type is null or t.complaint_type = _type)
      and (_priority is null or t.priority = _priority)
      and (_assignee is null or t.assigned_to = _assignee)
      and (_origin is null or coalesce(t.origin,'painel') = _origin)
      and (_from is null or (t.opened_at at time zone 'America/Sao_Paulo')::date >= _from)
      and (_to is null or (t.opened_at at time zone 'America/Sao_Paulo')::date <= _to)
  ), f as (
    select b.*, c.full_name as c_name, c.phone_e164 as c_phone,
      case when b.status in ('resolvido','encerrado') then
             case when b.resolved_at is not null and b.resolved_at > b.eff_due then 'atrasado' else 'no_prazo' end
           when now() > b.eff_due then 'atrasado'
           when now() > b.eff_due - (b.eff_due - b.opened_at) * 0.25 then 'vence_em_breve'
           else 'no_prazo' end as sla
    from base b left join public.customers c on c.id = b.customer_id
    where (v_q is null or b.protocol ilike '%' || v_q || '%' or c.full_name ilike '%' || v_q || '%'
           or (length(v_digits) >= 6 and c.phone_e164 like '%' || v_digits || '%'))
  )
  select f.id, f.protocol, f.unit_id, u.name, f.status, f.category, f.complaint_type, f.priority, f.subject, f.origin,
         f.opened_at, f.eff_due, f.resolved_at, f.first_response_at, f.assigned_to, p.full_name, f.c_name, f.c_phone, f.sla,
         f.reopened_count, count(*) over ()
  from f left join public.units u on u.id = f.unit_id left join public.user_profiles p on p.id = f.assigned_to
  where (not _overdue or (f.sla = 'atrasado' and f.status not in ('resolvido','encerrado')))
  order by case f.priority when 'urgente' then 0 when 'alta' then 1 when 'media' then 2 else 3 end, f.eff_due
  limit least(greatest(_limit,1),200) offset greatest(_offset,0);
end $$;

create or replace function public.sac_open_count()
returns integer language sql stable security definer set search_path = public as $$
  select count(*)::int from public.sac_tickets t
  where t.status in ('aberto','em_andamento','aguardando_cliente') and t.category::text <> 'vaga_emprego' and public._sac_can(auth.uid(), t.unit_id)
$$;

create or replace function public.sac_stats(_unit uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; v_today date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.is_staff(auth.uid()) then raise exception 'FORBIDDEN'; end if;
  with t as (
    select s.*, coalesce(s.due_at, s.opened_at + make_interval(hours => public.sac_priority_hours(s.organization_id, s.priority))) eff_due
    from public.sac_tickets s where s.category::text <> 'vaga_emprego' and public._sac_can(auth.uid(), s.unit_id) and (_unit is null or s.unit_id = _unit)
  ), vg as (
    select s.status, s.opened_at from public.sac_tickets s
    where s.category::text = 'vaga_emprego' and public._sac_can(auth.uid(), s.unit_id) and (_unit is null or s.unit_id = _unit)
  ), last30 as (select * from t where opened_at >= now() - interval '30 days')
  select jsonb_build_object(
    'opened_today', (select count(*) from t where (opened_at at time zone 'America/Sao_Paulo')::date = v_today),
    'open', (select count(*) from t where status in ('aberto','em_andamento','aguardando_cliente')),
    'overdue', (select count(*) from t where status in ('aberto','em_andamento','aguardando_cliente') and now() > eff_due),
    'avg_first_response_h', (select round(avg(extract(epoch from first_response_at - opened_at)/3600)::numeric, 1) from last30 where first_response_at is not null),
    'avg_resolution_h', (select round(avg(extract(epoch from resolved_at - opened_at)/3600)::numeric, 1) from last30 where resolved_at is not null),
    'top_types', coalesce((select jsonb_agg(x) from (select coalesce(complaint_type, category::text) k, count(*) n from last30 group by 1 order by 2 desc limit 5) x), '[]'),
    'recurrent_customers', (select count(*) from (select customer_id from t where customer_id is not null and category = 'reclamacao' group by 1 having count(*) >= 2) r),
    'vagas_novas', (select count(*) from vg where status = 'aberto'),
    'vagas_abertas', (select count(*) from vg where status in ('aberto','em_andamento','aguardando_cliente')),
    'vagas_hoje', (select count(*) from vg where (opened_at at time zone 'America/Sao_Paulo')::date = v_today),
    'vagas_7d', (select count(*) from vg where opened_at >= now() - interval '7 days'),
    'vagas_total', (select count(*) from vg)
  ) into v;
  return v;
end $$;

create or replace function public.report_sac(_from date, _to date, _unit uuid default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb;
begin
  perform public._report_guard(_unit);
  with t as (
    select s.*, coalesce(s.due_at, s.opened_at + make_interval(hours => public.sac_priority_hours(s.organization_id, s.priority))) eff_due
    from public.sac_tickets s
    where (s.opened_at at time zone 'America/Sao_Paulo')::date between _from and _to
      and s.category::text <> 'vaga_emprego'
      and public._sac_can(auth.uid(), s.unit_id) and (_unit is null or s.unit_id = _unit)
  )
  select jsonb_build_object(
    'total', (select count(*) from t),
    'by_status', coalesce((select jsonb_object_agg(status, n) from (select status::text, count(*) n from t group by 1) w), '{}'),
    'by_type', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(complaint_type, category::text) k, count(*) n from t group by 1) w), '[]'),
    'by_unit', coalesce((select jsonb_agg(jsonb_build_object('k', coalesce(u.name,'Sem unidade'), 'n', n) order by n desc) from (select unit_id, count(*) n from t group by 1) w left join public.units u on u.id = w.unit_id), '[]'),
    'by_origin', coalesce((select jsonb_agg(jsonb_build_object('k', k, 'n', n) order by n desc) from (select coalesce(origin,'painel') k, count(*) n from t group by 1) w), '[]'),
    'sla_met_pct', (select round(100.0 * count(*) filter (where resolved_at <= eff_due) / nullif(count(*) filter (where resolved_at is not null),0), 1) from t),
    'avg_resolution_h', (select round(avg(extract(epoch from resolved_at - opened_at)/3600)::numeric, 1) from t where resolved_at is not null),
    'avg_first_response_h', (select round(avg(extract(epoch from first_response_at - opened_at)/3600)::numeric, 1) from t where first_response_at is not null),
    'recurrent_customers', (select count(*) from (select customer_id from t where customer_id is not null group by 1 having count(*) >= 2) x),
    'reopened', (select count(*) from t where reopened_count > 0),
    'by_assignee', coalesce((select jsonb_agg(jsonb_build_object('k', coalesce(p.full_name,'Sem responsável'), 'n', n, 'resolved', rs) order by rs desc, n desc)
       from (select assigned_to, count(*) n, count(*) filter (where status in ('resolvido','encerrado')) rs from t group by 1) w
       left join public.user_profiles p on p.id = w.assigned_to), '[]')
  ) into v;
  return v;
end $$;

-- Aviso de novo atendimento: vaga de emprego gera um aviso discreto (sem urgência)
create or replace function public.trg_notify_sac_new() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then return new; end if;
  begin
    if new.category::text = 'vaga_emprego' then
      perform public._notify('sac_novo', new.unit_id, 'info', 'Novo currículo (vaga de emprego)',
        concat_ws(' · ', left(new.subject, 120), new.protocol), '/admin/sac', new.id);
    else
      perform public._notify('sac_novo', new.unit_id,
        case when new.priority = 'urgente' then 'urgente' when new.priority = 'alta' or new.human_requested then 'atencao' else 'info' end,
        case when new.human_requested then 'Cliente pediu um atendente' else 'Novo atendimento no SAC' end,
        concat_ws(' · ', new.category::text, left(new.subject, 120), 'prioridade ' || new.priority::text), '/admin/sac', new.id);
    end if;
  exception when others then null;
  end;
  return new;
end $$;
