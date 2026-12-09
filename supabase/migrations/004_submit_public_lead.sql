-- Cotización pública: solo el SERVIDOR (service_role) puede llamarla.
-- El servidor verifica Turnstile y honeypot antes de invocarla; el navegador y el rol anon NO tienen acceso.
create or replace function public.submit_public_lead(
  p_name text,
  p_email text,
  p_company text default null,
  p_phone text default null,
  p_message text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_company text := nullif(btrim(coalesce(p_company, '')), '');
  v_phone text := nullif(btrim(coalesce(p_phone, '')), '');
  v_message text := nullif(btrim(coalesce(p_message, '')), '');
  v_id uuid;
begin
  if length(v_name) < 2 or length(v_name) > 120 then
    raise exception 'nombre no valido' using errcode = '22023';
  end if;
  if length(v_email) > 254 or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' then
    raise exception 'correo no valido' using errcode = '22023';
  end if;
  if v_company is not null and length(v_company) > 160 then
    raise exception 'empresa demasiado larga' using errcode = '22023';
  end if;
  if v_phone is not null and v_phone !~ '^[0-9+().[:space:]-]{5,30}$' then
    raise exception 'telefono no valido' using errcode = '22023';
  end if;
  if v_message is not null and length(v_message) > 2000 then
    raise exception 'mensaje demasiado largo' using errcode = '22023';
  end if;

  -- Límites de abuso: por correo y global
  if (select count(*) from public.leads where lower(email) = v_email and created_at > now() - interval '1 hour') >= 3 then
    raise exception 'demasiadas solicitudes' using errcode = '54000';
  end if;
  if (select count(*) from public.leads where source = 'web_form' and created_at > now() - interval '1 hour') >= 100 then
    raise exception 'demasiadas solicitudes' using errcode = '54000';
  end if;

  perform set_config('app.source', 'rpc', true);

  insert into public.leads (name, company, email, phone, source, message)
  values (v_name, v_company, v_email, v_phone, 'web_form', v_message)
  returning id into v_id;

  return jsonb_build_object('ok', true, 'id', v_id);
end;
$$;

revoke all on function public.submit_public_lead(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.submit_public_lead(text, text, text, text, text) to service_role;
