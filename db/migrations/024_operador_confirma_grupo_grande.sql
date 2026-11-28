-- 024 · Operador (funcionario) também confirma grupo grande
-- Antes: set_reservation_status exigia can_manage_unit para confirmar grupo grande (erro LARGE_GROUP_NEEDS_MANAGER) e
-- create_staff_reservation rebaixava para "pendente" a reserva de grupo grande criada por quem não gerencia a unidade.
-- Agora: qualquer pessoa da equipe com acesso à unidade confirma (e cria já confirmada). Aprovar em lote segue só na tela de admin.
-- Já aplicada em produção em 2026-11-28; este arquivo só registra o que está no banco.
create or replace function public.set_reservation_status(_reservation_id uuid, _status public.reservation_status, _note text default null)
returns public.reservation_status
language plpgsql volatile security definer set search_path = public as $$
declare r public.reservations; v_note text := nullif(btrim(coalesce(_note,'')), '');
begin
  select * into r from public.reservations where id = _reservation_id for update;
  if not found or not public.can_access_unit(auth.uid(), r.unit_id) then raise exception 'FORBIDDEN'; end if;
  if not ((r.status = 'pendente' and _status in ('confirmada','cancelada'))
       or (r.status = 'confirmada' and _status in ('concluida','nao_compareceu','cancelada'))) then
    raise exception 'INVALID_TRANSITION';
  end if;
  if _status = 'cancelada' and v_note is null then raise exception 'REASON_REQUIRED'; end if;
  -- grupo grande: qualquer pessoa da equipe com acesso à unidade (inclusive operador) pode confirmar
  if v_note is not null and length(v_note) > 500 then raise exception 'NOTES_TOO_LONG'; end if;
  perform set_config('app.status_note', coalesce(v_note,''), true);
  update public.reservations set status = _status where id = _reservation_id;
  perform set_config('app.status_note', '', true);
  return _status;
end $$;

create or replace function public.create_staff_reservation(
  _unit_id uuid, _date date, _time time, _party_size integer, _full_name text, _phone text,
  _notes text default null, _origin public.reservation_origin default 'painel', _status public.reservation_status default 'confirmada')
returns table(id uuid, protocol text, status public.reservation_status)
language plpgsql volatile security definer set search_path = public as $$
declare
  u public.units;
  v_phone text := public.normalize_br_phone(_phone);
  v_name text := btrim(regexp_replace(coalesce(_full_name,''), '\s+', ' ', 'g'));
  v_notes text := nullif(btrim(coalesce(_notes,'')), '');
  v_customer uuid; v_status public.reservation_status; v_large boolean; v_protocol text; v_ok boolean; v_res uuid;
begin
  if not public.can_access_unit(auth.uid(), _unit_id) then raise exception 'FORBIDDEN'; end if;
  if _origin::text not in ('painel','telefone','whatsapp','presencial','instagram','google','indicacao','outro') then raise exception 'INVALID_ORIGIN'; end if;
  if _status not in ('pendente','confirmada') then raise exception 'INVALID_STATUS'; end if;
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'INVALID_NAME'; end if;
  if v_phone is null then raise exception 'INVALID_PHONE'; end if;
  if _party_size is null or _party_size < 1 or _party_size > 200 then raise exception 'INVALID_PARTY_SIZE'; end if;
  if v_notes is not null and length(v_notes) > 500 then raise exception 'NOTES_TOO_LONG'; end if;

  select * into u from public.units where units.id = _unit_id and is_active;
  if not found then raise exception 'UNIT_UNAVAILABLE'; end if;

  perform pg_advisory_xact_lock(hashtextextended(_unit_id::text || _date::text || _time::text, 0));
  select s.available into v_ok from public.staff_unit_slots(_unit_id, _date, _party_size) s where s.slot_time = _time;
  if v_ok is distinct from true then raise exception 'SLOT_UNAVAILABLE'; end if;

  v_large := _party_size > u.large_group_threshold;
  -- grupo grande: a equipe (inclusive operador) pode criar já confirmado
  v_status := _status;

  insert into public.customers as c (organization_id, full_name, phone_e164, whatsapp_opt_in)
  values (u.organization_id, v_name, v_phone, false)
  on conflict (organization_id, phone_e164) do update
    set full_name = case when coalesce(btrim(c.full_name),'') = '' then excluded.full_name else c.full_name end
  returning c.id into v_customer;

  loop
    v_protocol := 'CAD-' || to_char(_date, 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));
    exit when not exists (select 1 from public.reservations r where r.protocol = v_protocol);
  end loop;

  insert into public.reservations (protocol, organization_id, unit_id, customer_id, reservation_date, reservation_time,
                                   party_size, notes, origin, status, is_large_group, confirmed_at, created_by)
  values (v_protocol, u.organization_id, _unit_id, v_customer, _date, _time, _party_size, v_notes,
          _origin, v_status, v_large, case when v_status = 'confirmada' then now() end, auth.uid())
  returning reservations.id into v_res;

  insert into public.crm_events (organization_id, direction, event_id, event_type, payload)
  values (u.organization_id, 'outbound', 'reservation.created:' || v_res, 'reservation.created',
          jsonb_build_object('reservation_id', v_res, 'protocol', v_protocol, 'unit_id', _unit_id,
                             'date', _date, 'time', _time, 'party_size', _party_size, 'status', v_status,
                             'origin', _origin, 'phone', v_phone));

  return query select v_res, v_protocol, v_status;
end $$;
