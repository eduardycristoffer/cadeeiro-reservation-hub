-- Cenários da migração 025: reserva sempre confirmada (SDR e site), em qualquer quantidade de pessoas.
\set ON_ERROR_STOP on
select id as org from organizations limit 1 \gset
begin;
insert into units(id,organization_id,name,slug,city,services,accepts_online_reservations,auto_confirm,large_group_threshold) values
 ('00000000-0000-0000-0000-0000000000a1',:'org','Candeeiro Goiânia','goiania','Goiânia','{almoco_quilo,rodizio_pizza}',true,true,10),
 ('00000000-0000-0000-0000-0000000000a2',:'org','Candeeiro Anápolis','anapolis','Anápolis','{almoco_quilo,rodizio_pizza}',true,false,10);
insert into reservation_capacity_rules(unit_id,weekday,start_time,end_time,slot_interval_minutes,max_guests_per_slot,max_party_size)
select u, d, '11:00','15:00',30,4,4 from generate_series(0,6) d, (values ('00000000-0000-0000-0000-0000000000a1'::uuid),('00000000-0000-0000-0000-0000000000a2'::uuid)) v(u);
select set_config('request.jwt.claim.sub','',false);
select ((now() at time zone 'America/Sao_Paulo')::date + 3) as dia \gset
select set_config('t.dia', :'dia', false);

-- T1: SDR, grupo grande (25 > 10) nasce confirmado e continua marcado como grupo grande
do $$ declare r jsonb; begin
  r := public.sdr_create_reservation('00000000-0000-0000-0000-0000000000a1', current_setting('t.dia')::date, '12:00', 25, 'Grupo Grande', '(62) 99911-0001');
  assert r->>'status' = 'confirmada', 'T1 status: ' || (r->>'status');
  assert (r->>'is_large_group')::boolean, 'T1 marcado como grupo grande';
  assert (select confirmed_at is not null from reservations where protocol = r->>'protocol'), 'T1 confirmed_at preenchido';
  raise notice 'T1 ok: SDR confirma grupo de 25';
end $$;

-- T2: site, grupo grande de 40 nasce confirmado
do $$ declare r record; begin
  select * into r from public.create_public_reservation('00000000-0000-0000-0000-0000000000a1', current_setting('t.dia')::date, '12:30', 40, 'Maria Souza', '(62) 99911-0002', null, true, false);
  assert r.status = 'confirmada', 'T2 status: ' || r.status;
  assert r.is_large_group, 'T2 grupo grande';
  raise notice 'T2 ok: site confirma grupo de 40';
end $$;

-- T3: alterar pelo WhatsApp de 4 para 30 pessoas mantém confirmada
do $$ declare r jsonb; u jsonb; begin
  r := public.sdr_create_reservation('00000000-0000-0000-0000-0000000000a1', current_setting('t.dia')::date, '13:00', 4, 'Joao Pequeno', '(62) 99911-0003');
  assert r->>'status' = 'confirmada', 'T3 nasce confirmada';
  u := public.sdr_update_reservation(r->>'protocol', '(62) 99911-0003', null, null, 30);
  assert u->>'status' = 'confirmada', 'T3 continua confirmada: ' || (u->>'status');
  assert (u->>'is_large_group')::boolean, 'T3 agora é grupo grande';
  raise notice 'T3 ok: alteração para grupo grande não volta a pendente';
end $$;

-- T4: unidade SEM confirmação automática continua pendente
do $$ declare r jsonb; begin
  r := public.sdr_create_reservation('00000000-0000-0000-0000-0000000000a2', current_setting('t.dia')::date, '12:00', 4, 'Ana Pendente', '(62) 99911-0004');
  assert r->>'status' = 'pendente', 'T4 status: ' || (r->>'status');
  raise notice 'T4 ok: sem auto_confirm segue pendente';
end $$;

-- T5: admin é avisado do grupo grande confirmado (só informação) e não de reserva comum já confirmada
do $$ begin
  assert (select count(*) from notifications where kind = 'grupo_grande' and title = 'Grupo grande confirmado' and link = '/admin/reservas') = 2, 'T5 avisos de grupo grande confirmado';
  assert (select count(*) from notifications where kind = 'reserva_pendente' and unit_id = '00000000-0000-0000-0000-0000000000a1') = 0, 'T5 reserva comum confirmada não avisa';
  assert (select count(*) from notifications where kind = 'reserva_pendente' and unit_id = '00000000-0000-0000-0000-0000000000a2') = 1, 'T5 pendente avisa para aprovar';
  raise notice 'T5 ok: alertas';
end $$;
rollback;
select 'ok t025' as resultado;
