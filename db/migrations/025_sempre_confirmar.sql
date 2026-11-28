-- 025 · Reserva sempre confirmada, em qualquer quantidade de pessoas
-- Antes: grupo grande (acima de units.large_group_threshold) ficava "pendente" no SDR e no site, e alterar uma reserva
-- confirmada para um grupo grande a devolvia para "pendente".
-- Agora: se a unidade confirma automaticamente (units.auto_confirm), toda reserva do SDR e do site já nasce confirmada,
-- e alterar pelo WhatsApp mantém o status. A marca is_large_group continua existindo (etiqueta, relatório) e o admin
-- continua sendo avisado: o alerta "grupo_grande" agora também dispara quando a reserva já nasce confirmada (só informação).
-- Já aplicada em produção em 2026-11-28; este arquivo só registra o que está no banco.

create or replace function public.sdr_create_reservation(_unit_id uuid, _date date, _time time without time zone, _party_size integer, _full_name text, _phone text, _notes text default null::text, _whatsapp_opt_in boolean default true, _conversation_external_id text default null::text, _contact_external_id text default null::text, _service text default null::text, _occasion text default null::text, _celebrant_name text default null::text)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  u public.units;
  v_phone text := public.normalize_br_phone(_phone);
  v_name text := btrim(regexp_replace(coalesce(_full_name,''), '\s+', ' ', 'g'));
  v_notes text := nullif(btrim(coalesce(_notes,'')), '');
  v_service text := nullif(btrim(coalesce(_service,'')), '');
  v_occasion text := nullif(btrim(coalesce(_occasion,'')), '');
  v_celebrant text := nullif(btrim(regexp_replace(coalesce(_celebrant_name,''), '\s+', ' ', 'g')), '');
  v_customer uuid; v_opted_out timestamptz; v_consent boolean := false;
  v_status public.reservation_status; v_large boolean; v_protocol text; v_ok boolean; v_res uuid;
begin
  if length(v_name) < 2 or length(v_name) > 120 then raise exception 'INVALID_NAME'; end if;
  if v_phone is null then raise exception 'INVALID_PHONE'; end if;
  if _party_size is null or _party_size < 1 or _party_size > 200 then raise exception 'INVALID_PARTY_SIZE'; end if;
  if v_notes is not null and length(v_notes) > 500 then raise exception 'NOTES_TOO_LONG'; end if;
  if v_service is not null and v_service not in ('rodizio_carnes', 'rodizio_pizza', 'almoco_quilo', 'almoco_executivo') then raise exception 'INVALID_SERVICE'; end if;
  if v_occasion is not null and v_occasion not in ('aniversario', 'romantico', 'comemoracao', 'negocios', 'familia', 'nenhuma') then raise exception 'INVALID_OCCASION'; end if;
  if v_celebrant is not null and length(v_celebrant) > 60 then raise exception 'INVALID_CELEBRANT'; end if;

  select * into u from public.units where id = _unit_id and is_active and accepts_online_reservations;
  if not found then raise exception 'UNIT_UNAVAILABLE'; end if;

  perform pg_advisory_xact_lock(hashtextextended(_unit_id::text || _date::text || _time::text, 0));
  select s.available into v_ok from public.get_unit_slots(_unit_id, _date, _party_size) s where s.slot_time = _time;
  if v_ok is distinct from true then raise exception 'SLOT_UNAVAILABLE'; end if;

  -- grupo grande continua marcado (alertas ao admin), mas a reserva é sempre confirmada quando a unidade confirma automaticamente
  v_large := _party_size > u.large_group_threshold;
  v_status := case when u.auto_confirm then 'confirmada' else 'pendente' end;

  insert into public.customers as c (organization_id, full_name, phone_e164, whatsapp_opt_in)
  values (u.organization_id, v_name, v_phone, coalesce(_whatsapp_opt_in, true))
  on conflict (organization_id, phone_e164) do update
    set full_name = case when coalesce(btrim(c.full_name),'') = '' then excluded.full_name else c.full_name end,
        whatsapp_opt_in = case when c.whatsapp_opt_out_at is not null then c.whatsapp_opt_in
                               else c.whatsapp_opt_in or excluded.whatsapp_opt_in end
  returning c.id, c.whatsapp_opt_out_at into v_customer, v_opted_out;

  if v_opted_out is null and coalesce(_whatsapp_opt_in, true) then
    insert into public.customer_consents (customer_id, consent_type, granted, source, policy_version)
    values (v_customer, 'whatsapp_transactional', true, 'sdr_whatsapp', '2026-10');
    v_consent := true;
  end if;

  loop
    v_protocol := 'CAD-' || to_char(_date, 'YYMMDD') || '-' || upper(public._rand_hex(5));
    exit when not exists (select 1 from public.reservations r where r.protocol = v_protocol);
  end loop;

  insert into public.reservations (protocol, organization_id, unit_id, customer_id, reservation_date, reservation_time,
                                   party_size, notes, origin, status, is_large_group, confirmed_at,
                                   service, occasion, celebrant_name)
  values (v_protocol, u.organization_id, _unit_id, v_customer, _date, _time, _party_size, v_notes,
          'sdr_whatsapp', v_status, v_large, case when v_status = 'confirmada' then now() end,
          v_service, v_occasion, v_celebrant)
  returning id into v_res;

  if nullif(_conversation_external_id,'') is not null then
    insert into public.crm_conversations as cc (organization_id, external_id, reservation_id, unit_id, classification, origin)
    values (u.organization_id, _conversation_external_id, v_res, _unit_id, 'reserva_realizada', 'sdr')
    on conflict (organization_id, external_id) do update
      set reservation_id = excluded.reservation_id, unit_id = coalesce(cc.unit_id, excluded.unit_id),
          classification = coalesce(cc.classification, excluded.classification);
  end if;

  insert into public.crm_events (organization_id, direction, event_id, event_type, payload)
  values (u.organization_id, 'outbound', 'reservation.created:' || v_res, 'reservation.created',
    jsonb_build_object('reservation_id', v_res, 'protocol', v_protocol, 'unit_id', _unit_id, 'unit_name', u.name,
      'date', _date, 'time', _time, 'party_size', _party_size, 'status', v_status, 'origin', 'sdr_whatsapp',
      'phone', v_phone, 'customer_name', v_name, 'service', v_service, 'occasion', v_occasion,
      'conversation_external_id', nullif(_conversation_external_id,''), 'contact_external_id', nullif(_contact_external_id,'')));

  return jsonb_build_object('protocol', v_protocol, 'status', v_status, 'unit_name', u.name,
    'date', _date, 'time', to_char(_time,'HH24:MI'), 'party_size', _party_size, 'is_large_group', v_large,
    'whatsapp_consent_registered', v_consent);
end $function$;

create or replace function public.create_public_reservation(_unit_id uuid, _date date, _time time without time zone, _party_size integer, _full_name text, _phone text, _notes text default null::text, _privacy_accepted boolean default false, _whatsapp_opt_in boolean default false, _website text default null::text, _service text default null::text, _occasion text default null::text, _celebrant_name text default null::text, _campaign text default null::text)
 returns table(protocol text, status reservation_status, unit_name text, reservation_date date, reservation_time time without time zone, party_size integer, is_large_group boolean)
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  u public.units;
  v_phone text := public.normalize_br_phone(_phone);
  v_name text := btrim(regexp_replace(coalesce(_full_name,''), '\s+', ' ', 'g'));
  v_notes text := nullif(btrim(coalesce(_notes,'')), '');
  v_service text := nullif(btrim(coalesce(_service,'')), '');
  v_occasion text := nullif(btrim(coalesce(_occasion,'')), '');
  v_celebrant text := nullif(btrim(regexp_replace(coalesce(_celebrant_name,''), '\s+', ' ', 'g')), '');
  v_campaign text := nullif(lower(btrim(coalesce(_campaign,''))), '');
  v_ip text := coalesce(nullif(split_part(coalesce(current_setting('request.headers', true)::json->>'x-forwarded-for',''), ',', 1), ''), 'na');
  v_customer uuid;
  v_opted_out timestamptz;
  v_wa boolean;
  v_status public.reservation_status;
  v_large boolean;
  v_protocol text;
  v_ok boolean;
  v_res uuid;
begin
  if coalesce(_website,'') <> '' then raise exception 'SPAM_DETECTED'; end if;
  if not coalesce(_privacy_accepted,false) then raise exception 'PRIVACY_REQUIRED'; end if;
  if length(v_name) < 3 or length(v_name) > 120 or v_name !~ '\s' then raise exception 'INVALID_NAME'; end if;
  if v_phone is null then raise exception 'INVALID_PHONE'; end if;
  if _party_size is null or _party_size < 1 or _party_size > 200 then raise exception 'INVALID_PARTY_SIZE'; end if;
  if v_notes is not null and length(v_notes) > 500 then raise exception 'NOTES_TOO_LONG'; end if;
  if v_service is not null and v_service not in ('rodizio_carnes', 'rodizio_pizza', 'almoco_quilo') then raise exception 'INVALID_SERVICE'; end if;
  if v_occasion is not null and v_occasion not in ('aniversario', 'romantico', 'comemoracao', 'negocios', 'familia', 'nenhuma') then
    raise exception 'INVALID_OCCASION';
  end if;
  if v_celebrant is not null and length(v_celebrant) > 60 then raise exception 'INVALID_CELEBRANT'; end if;
  if v_campaign is not null and v_campaign !~ '^[a-z0-9_-]{1,60}$' then v_campaign := null; end if;
  if not public.hit_rate_limit('ip:' || v_ip, 20) or not public.hit_rate_limit('phone:' || v_phone, 5) then
    raise exception 'RATE_LIMITED';
  end if;

  select * into u from public.units where id = _unit_id and is_active and accepts_online_reservations;
  if not found then raise exception 'UNIT_UNAVAILABLE'; end if;

  perform pg_advisory_xact_lock(hashtextextended(_unit_id::text || _date::text || _time::text, 0));

  select s.available into v_ok from public.get_unit_slots(_unit_id, _date, _party_size) s where s.slot_time = _time;
  if v_ok is distinct from true then raise exception 'SLOT_UNAVAILABLE'; end if;

  -- grupo grande continua marcado (alertas ao admin), mas a reserva é sempre confirmada quando a unidade confirma automaticamente
  v_large := _party_size > u.large_group_threshold;
  v_status := case when u.auto_confirm then 'confirmada' else 'pendente' end;

  insert into public.customers as c (organization_id, full_name, phone_e164, whatsapp_opt_in)
  values (u.organization_id, v_name, v_phone, coalesce(_whatsapp_opt_in,false))
  on conflict (organization_id, phone_e164) do update
    set full_name = case when coalesce(btrim(c.full_name),'') = '' then excluded.full_name else c.full_name end,
        whatsapp_opt_in = case when c.whatsapp_opt_out_at is not null then c.whatsapp_opt_in
                               else c.whatsapp_opt_in or excluded.whatsapp_opt_in end
  returning c.id, c.whatsapp_opt_out_at into v_customer, v_opted_out;

  v_wa := coalesce(_whatsapp_opt_in,false) and v_opted_out is null;

  insert into public.customer_consents (customer_id, consent_type, granted, source, policy_version)
  values (v_customer, 'privacy_notice', true, 'landing_page', '2026-10');
  if v_wa then
    insert into public.customer_consents (customer_id, consent_type, granted, source, policy_version)
    values (v_customer, 'whatsapp_transactional', true, 'landing_page', '2026-10');
  end if;

  loop
    v_protocol := 'CAD-' || to_char(_date, 'YYMMDD') || '-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));
    exit when not exists (select 1 from public.reservations r where r.protocol = v_protocol);
  end loop;

  insert into public.reservations (protocol, organization_id, unit_id, customer_id, reservation_date, reservation_time,
                                   party_size, notes, origin, status, is_large_group, confirmed_at,
                                   service, occasion, celebrant_name, campaign)
  values (v_protocol, u.organization_id, _unit_id, v_customer, _date, _time, _party_size, v_notes,
          'landing_page', v_status, v_large, case when v_status = 'confirmada' then now() end,
          v_service, v_occasion, v_celebrant, v_campaign)
  returning id into v_res;

  update public.reservation_leads
     set status = 'convertida', reservation_id = v_res, unit_id = _unit_id
   where organization_id = u.organization_id and phone_e164 = v_phone;

  insert into public.crm_events (organization_id, direction, event_id, event_type, payload)
  values (u.organization_id, 'outbound', 'reservation.created:' || v_res, 'reservation.created',
          jsonb_build_object('reservation_id', v_res, 'protocol', v_protocol, 'unit_id', _unit_id,
                             'date', _date, 'time', _time, 'party_size', _party_size, 'status', v_status,
                             'origin', 'landing_page', 'phone', v_phone,
                             'service', v_service, 'occasion', v_occasion, 'campaign', v_campaign));

  if v_wa then
    insert into public.message_outbox (organization_id, customer_id, reservation_id, event_key, dedupe_key)
    values (u.organization_id, v_customer, v_res,
            case when v_status = 'confirmada' then 'reserva_confirmada' else 'reserva_solicitada' end,
            'reservation:' || v_res || ':' || v_status);
  end if;

  return query select v_protocol, v_status, u.name, _date, _time, _party_size, v_large;
end $function$;

create or replace function public.sdr_update_reservation(_protocol text, _phone text, _date date default null::date, _time time without time zone default null::time without time zone, _party_size integer default null::integer)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_phone text := public.normalize_br_phone(_phone);
  r public.reservations; u public.units;
  nd date; nt time; np integer; v_large boolean; v_status public.reservation_status;
begin
  if v_phone is null then raise exception 'INVALID_PHONE'; end if;
  select res.* into r from public.reservations res join public.customers c on c.id = res.customer_id
   where res.protocol = upper(btrim(_protocol)) and c.phone_e164 = v_phone for update of res;
  if not found then raise exception 'RESERVATION_NOT_FOUND'; end if;
  if r.status not in ('pendente','confirmada') then raise exception 'INVALID_TRANSITION'; end if;

  nd := coalesce(_date, r.reservation_date); nt := coalesce(_time, r.reservation_time); np := coalesce(_party_size, r.party_size);
  if np < 1 or np > 200 then raise exception 'INVALID_PARTY_SIZE'; end if;
  if nd = r.reservation_date and nt = r.reservation_time and np = r.party_size then raise exception 'NOTHING_TO_CHANGE'; end if;

  select * into u from public.units where id = r.unit_id;
  perform pg_advisory_xact_lock(hashtextextended(r.unit_id::text || nd::text || nt::text, 0));

  if not exists (select 1 from public.get_unit_slots(r.unit_id, nd, 1) s where s.slot_time = nt) then raise exception 'SLOT_UNAVAILABLE'; end if;

  -- grupo grande continua marcado (alertas ao admin), mas alterar a reserva não a devolve para pendente
  v_large := np > u.large_group_threshold;
  v_status := r.status;

  perform set_config('app.status_note', 'Alterada pelo cliente via WhatsApp (SDR)', true);
  update public.reservations
     set reservation_date = nd, reservation_time = nt, party_size = np, is_large_group = v_large, status = v_status
   where id = r.id;
  perform set_config('app.status_note', '', true);
  if v_status = r.status then
    insert into public.reservation_status_history (reservation_id, from_status, to_status, note)
    values (r.id, r.status, r.status, 'Alterada pelo cliente via WhatsApp (SDR): ' ||
      to_char(nd,'DD/MM/YYYY') || ' ' || to_char(nt,'HH24:MI') || ', ' || np || ' pessoas');
  end if;

  return jsonb_build_object('protocol', r.protocol, 'status', v_status, 'previous_status', r.status, 'unit_name', u.name,
    'date', nd, 'time', to_char(nt,'HH24:MI'), 'party_size', np, 'is_large_group', v_large);
end $function$;

-- Aviso ao admin: reserva pendente pede aprovação; grupo grande avisa sempre (já confirmado = só informação).
create or replace function public.trg_notify_reservation_new()
 returns trigger
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare un text; cn text; v_pend boolean;
begin
  -- só reservas do cliente (SDR/site). Pendente avisa para aprovar; grupo grande avisa sempre (confirmado = só informação).
  if auth.uid() is not null then return new; end if;
  v_pend := new.status = 'pendente';
  if not v_pend and not coalesce(new.is_large_group, false) then return new; end if;
  begin
    select name into un from public.units where id = new.unit_id;
    select initcap(split_part(btrim(c.full_name), ' ', 1)) into cn from public.customers c where c.id = new.customer_id;
    perform public._notify(
      case when new.is_large_group then 'grupo_grande' else 'reserva_pendente' end, new.unit_id,
      case when new.is_large_group then 'atencao' else 'info' end,
      case when new.is_large_group and v_pend then 'Grupo grande para aprovar'
           when new.is_large_group then 'Grupo grande confirmado'
           else 'Nova reserva para aprovar' end,
      concat_ws(' · ', cn, new.party_size::text || ' pessoas', to_char(new.reservation_date, 'DD/MM') || ' às ' || to_char(new.reservation_time, 'HH24:MI'), un),
      case when v_pend then '/admin/aprovacoes' else '/admin/reservas' end, new.id);
  exception when others then null;
  end;
  return new;
end $function$;
