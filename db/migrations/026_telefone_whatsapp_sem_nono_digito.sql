-- 026 · Telefone: aceita zero(s) na frente e celular de WhatsApp sem o nono dígito
-- Antes: 55+DDD+9+8dígitos ou 55+DDD+[2-8]+7dígitos; qualquer outra coisa virava INVALID_PHONE.
-- Agora: tira zeros à esquerda; se vier 55+DDD+9+7 dígitos (12 dígitos, ID do WhatsApp sem o nono dígito) ou
-- DDD+9+7 dígitos (10 dígitos), insere o 9 do celular. Tudo que já era válido continua devolvendo o mesmo valor.
create or replace function public.normalize_br_phone(_raw text)
returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(_raw,''), '\D', '', 'g');
begin
  d := regexp_replace(d, '^0+', '');
  if length(d) in (10, 11) then d := '55' || d; end if;
  if d ~ '^55[1-9][0-9]9[0-9]{7}$' then d := substr(d, 1, 4) || '9' || substr(d, 5); end if;
  if d !~ '^55[1-9][0-9](9[0-9]{8}|[2-8][0-9]{7})$' then return null; end if;
  return d;
end $$;
