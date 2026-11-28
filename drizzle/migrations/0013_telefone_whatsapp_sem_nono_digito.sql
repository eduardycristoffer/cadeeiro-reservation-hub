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