-- 027: nova categoria de SAC para vagas de emprego (currículos recebidos pelo WhatsApp).
-- Fica sozinha neste arquivo: um valor novo de enum só pode ser usado depois que a migration é confirmada (a 028 usa).
alter type public.sac_category add value if not exists 'vaga_emprego';
