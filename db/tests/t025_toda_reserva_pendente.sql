-- Cenários da migração 025: toda reserva do cliente (SDR e site) nasce pendente; só a equipe aprova.
\set ON_ERROR_STOP on
select id as org from organizations limit 1 \gset
begin;
insert into units(id,organization_id,name,slug,city,services,accepts_online_reservations,auto_confirm,large_group_threshold) values
 ('00000000-0000-0000-0000-0000000000a1',:'org','Candeeiro Goiânia','goiania','Goiânia','{almoco_quilo,rodizio_pizza}',true,false,10),
 ('00000000-0000-0000-0000-0000000000a2',:'org','Candeeiro Anápolis','anapolis','Anápolis','{almoco_quilo,rodizio_pizza}',true,true,10);
insert into reservation_capacity_rules(unit_id,weekday,start_time,end_time,slot_interval_minutes,max_guests_per_slot,max_party_size)
select u, d, '11:00','15:00',30,4,4 from generate_series(0,6) d, (values ('00000000-0000-0000-0000-0000000000a1'::uuid),('00000000-0000-0000-0000-0000000000a2'::uuid)) v(u);
select set_config('request.jwt.claim.sub','',false);
select ((now() at time zone 'America/Sao_Paulo')::date + 3) as dia \gset
select set_config('t.dia', :'dia', false);

-- T1: SDR, grupo pequeno e grande nascem pendentes (auto_confirm desligado)
do $$ declare r jsonb; begin
  r := public.sdr_create_reservation('00000000-0000-0000-0000-0000000000a1', current_setting('t.dia')::date, '12:00', 4, 'Maria Pequena', '(62) 99911-0001');
  assert r->>'status' = 'pendente', 'T1 pequeno pendente: ' || (r->>'status');
  r := public.sdr_create_reservation('00000000-0000-0000-0000-0000000000a1', current_setting('t.dia')::date, '12:30', 25, 'Grupo Grande', '(62) 99911-0002');
  assert r->>'status' = 'pendente', 'T1 grande pendente: ' || (r->>'status');
  assert (r->>'is_large_group')::boolean, 'T1 marcado como grupo grande';
  assert (select confirmed_at is null from reservations where protocol = r->>'protocol'), 'T1 sem confirmed_at';
  raise notice 'T1 ok: SDR deixa tudo pendente';
end $$;

-- T2: site também nasce pendente
do $$ declare r record; begin
  select * into r from public.create_public_reservation('00000000-0000-0000-0000-0000000000a1', current_setting('t.dia')::date, '13:00', 2, 'Joana Souza', '(62) 99911-0003', null, true, false);
  assert r.status = 'pendente', 'T2 status: ' || r.status;
  raise notice 'T2 ok: site pendente';
end $$;

-- T3: equipe aprova (operador/admin) e depois o cliente altera pelo WhatsApp: volta para pendente
do $$ declare r jsonb; u jsonb; begin
  r := public.sdr_create_reservation('00000000-0000-0000-0000-0000000000a1', current_setting('t.dia')::date, '13:30', 3, 'Carlos Alterador', '(62) 99911-0004');
  update reservations set status = 'confirmada', confirmed_at = now() where protocol = r->>'protocol';
  u := public.sdr_update_reservation(r->>'protocol', '(62) 99911-0004', null, null, 4);
  assert u->>'status' = 'pendente' and u->>'previous_status' = 'confirmada', 'T3 volta para análise: ' || (u->>'status');
  raise notice 'T3 ok: alteração do cliente volta a pendente';
end $$;

-- T4: unidade com auto_confirm ligado confirma só grupo pequeno; grupo grande segue pendente
do $$ declare r jsonb; begin
  r := public.sdr_create_reservation('00000000-0000-0000-0000-0000000000a2', current_setting('t.dia')::date, '12:00', 4, 'Ana Auto', '(62) 99911-0005');
  assert r->>'status' = 'confirmada', 'T4 pequeno confirmado: ' || (r->>'status');
  r := public.sdr_create_reservation('00000000-0000-0000-0000-0000000000a2', current_setting('t.dia')::date, '12:30', 30, 'Bia Grande', '(62) 99911-0006');
  assert r->>'status' = 'pendente', 'T4 grande pendente: ' || (r->>'status');
  raise notice 'T4 ok: auto_confirm só vale para grupo pequeno';
end $$;

-- T5: aviso ao admin das pendentes (grupo grande tem aviso próprio)
do $$ begin
  assert (select count(*) from notifications where kind = 'grupo_grande' and title = 'Grupo grande para aprovar' and link = '/admin/aprovacoes') = 2, 'T5 grupos grandes para aprovar';
  assert (select count(*) from notifications where kind = 'reserva_pendente' and title = 'Nova reserva para aprovar') >= 3, 'T5 reservas para aprovar';
  raise notice 'T5 ok: alertas';
end $$;
rollback;
select 'ok t025' as resultado;
