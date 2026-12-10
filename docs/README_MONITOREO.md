# Monitoreo de despliegues (Sotriplein y CiscoNetWatch)

Objetivo: saber en minutos si lo que se subió realmente está en vivo, y enterarse si algo se cae.

## Piezas
1. `/api/health` (`src/app/api/health/route.ts`): dice qué commit sirve el sitio y si la base responde.
2. `health_ping.sql`: función mínima para que `/api/health` haga una consulta real (también evita
   que el proyecto gratuito de Supabase se pause por inactividad). Aplicar una vez por base.
3. `.github/workflows/verify-deploy.yml`: tras cada despliegue de producción compara el commit subido
   contra el commit en vivo y comprueba la base. Falla y avisa por correo si no coinciden.
4. Monitor externo (UptimeRobot o Better Stack, gratis): vigila `/api/health` cada 5 minutos y
   avisa por correo si el sitio o la base dejan de responder.

## Pasos (por app)
1. Aplicar `health_ping.sql` en la base (Claude / SQL Editor).
2. Código de health + workflow ya en `main` (este commit).
3. Vercel → Project → Settings → Git → activar **deployment_status Events**.
4. Crear el monitor externo apuntando a `https://<dominio>/api/health`, aviso por correo.
5. Vercel → Settings → Notifications: activar avisos de **Deployment Failed**.

## Regla del equipo
Nada se da por hecho hasta que el workflow **Verificar despliegue** esté en verde.

## health_ping.sql (aplicar una vez por base)

```sql
create or replace function public.health_ping()
returns timestamptz
language sql
stable
security invoker
set search_path = ''
as $$ select now(); $$;

revoke all on function public.health_ping() from public;
grant execute on function public.health_ping() to anon, authenticated;
```
