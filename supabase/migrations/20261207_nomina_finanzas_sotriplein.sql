-- ============================================================================
-- SOTRIPLEIN · Nómina, finanzas y contabilidad (adaptación del paquete SIGEE multirubro)
-- NO APLICADA. Revisar y ejecutar en el SQL Editor de Supabase (proyecto sotriplein).
--
-- Qué cambia respecto al SQL original del paquete:
--  1. RLS activado en TODAS las tablas. El original no tenía ninguna política: con la clave pública
--     cualquiera habría podido leer cuentas bancarias y sueldos.
--  2. Solo admin y finance leen/escriben. Cada colaborador puede LEER sus propios roles de pago.
--  3. Rubros de Sotriplein (tecnico / comercial / administrativo) en vez de docentes/odontología/obra.
--  4. colaboradores se enlaza a profiles (profile_id) para reutilizar usuarios y roles existentes.
--  5. roles_pago guarda el desglose de descuentos (IR, anticipos, préstamos IESS, otros) para que el
--     asiento contable se reconstruya sin adivinar.
--  6. Debe = Haber se exige en la base de datos (trigger diferido), no solo en la pantalla.
--  7. Auditoría con private.audit_row() como el resto de tus tablas.
--  8. Sin presupuestos inventados: presupuesto_mensual arranca en 0.
-- Todo es aditivo: no modifica ni borra ninguna tabla existente.
-- ============================================================================

create table if not exists public.parametros_anuales (
  anio int primary key,
  sbu numeric(12,2) not null check (sbu > 0),
  pct_iess_personal numeric(8,6) not null default 0.094500,
  pct_iess_patronal numeric(8,6) not null default 0.111500,
  pct_fondo_reserva numeric(8,6) not null default 0.083333,
  updated_at timestamptz not null default now()
);

-- SBU 2026 = 482 (Acuerdo MDT-2025-195). SBU 2027 = 500 fue ANUNCIADO el 23-nov-2026:
-- confirmar con el acuerdo ministerial publicado antes de calcular enero de 2027.
insert into public.parametros_anuales (anio, sbu) values (2026, 482.00), (2027, 500.00)
on conflict (anio) do nothing;

create table if not exists public.centros_costo (
  id uuid primary key default gen_random_uuid(),
  codigo text unique not null,
  nombre text not null,
  project_id uuid references public.projects(id) on delete set null,  -- opcional: centro de costo = proyecto
  presupuesto_mensual numeric(12,2) not null default 0 check (presupuesto_mensual >= 0),
  activo boolean not null default true
);

insert into public.centros_costo (codigo, nombre) values
  ('CC-OPE-01', 'Operaciones y campo'),
  ('CC-COM-01', 'Comercial'),
  ('CC-ADM-01', 'Administración')
on conflict (codigo) do nothing;

create table if not exists public.modelos_contratacion (
  id uuid primary key default gen_random_uuid(),
  rubro text not null check (rubro in ('tecnico', 'comercial', 'administrativo', 'general')),
  codigo text unique not null,
  nombre text not null,
  tipo_pago text not null check (tipo_pago in ('dependencia', 'servicios')),
  frecuencia_pago text not null default 'mensual' check (frecuencia_pago in ('semanal', 'quincenal', 'mensual')),
  -- Solo aritmética con estas variables: sbu, sueldo_base, valor_hora, pct_comision, jornal_diario,
  -- tarifa_unidad, dias_trabajados, horas_dictadas, produccion_cobrada, unidades_ejecutadas; min()/max().
  formula_base text not null check (length(formula_base) <= 300 and formula_base ~ '^[A-Za-z0-9_+*/(),.\s-]+$'),
  aplica_iess boolean not null default true,
  aplica_beneficios boolean not null default true,
  -- Códigos de ejemplo: deben coincidir con el plan de cuentas que use tu contador.
  cuenta_gasto_codigo text not null,
  cuenta_gasto_nombre text not null,
  activo boolean not null default true
);

insert into public.modelos_contratacion
  (rubro, codigo, nombre, tipo_pago, frecuencia_pago, formula_base, aplica_iess, aplica_beneficios, cuenta_gasto_codigo, cuenta_gasto_nombre)
values
  ('tecnico', 'TEC_JORNAL', 'Técnico de campo por jornal diario', 'dependencia', 'quincenal',
     'dias_trabajados * jornal_diario', true, true, '530101', 'Mano de obra directa - técnicos'),
  ('tecnico', 'TEC_DESTAJO', 'Técnico a destajo (por unidad instalada)', 'dependencia', 'quincenal',
     'unidades_ejecutadas * tarifa_unidad', true, true, '530102', 'Mano de obra directa - destajo'),
  ('tecnico', 'TEC_CONTRATISTA', 'Contratista / instalador externo', 'servicios', 'quincenal',
     'unidades_ejecutadas * tarifa_unidad', false, false, '530103', 'Subcontratos y servicios técnicos'),
  ('comercial', 'COM_MIXTO', 'Comercial sueldo base + comisión', 'dependencia', 'mensual',
     '((sueldo_base / 30) * dias_trabajados) + (produccion_cobrada * (pct_comision / 100))', true, true, '520101', 'Sueldos y comisiones comerciales'),
  ('comercial', 'COM_COMISION', 'Comercial solo comisión (servicios)', 'servicios', 'mensual',
     'produccion_cobrada * (pct_comision / 100)', false, false, '520102', 'Comisiones por ventas'),
  ('administrativo', 'ADM_FIJO', 'Administrativo sueldo fijo', 'dependencia', 'mensual',
     '(sueldo_base / 30) * dias_trabajados', true, true, '510101', 'Sueldos administrativos')
on conflict (codigo) do nothing;

create table if not exists public.colaboradores (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid unique references public.profiles(id) on delete set null,  -- si ya es usuario del sistema
  rubro text not null check (rubro in ('tecnico', 'comercial', 'administrativo')),
  identificacion text unique not null,
  nombre_completo text not null,
  email text,
  telefono text,
  fecha_ingreso date,                       -- para el fondo de reserva (desde los 12 meses)
  centro_costo_id uuid references public.centros_costo(id),
  modelo_id uuid not null references public.modelos_contratacion(id),
  sueldo_base numeric(12,2) not null default 0 check (sueldo_base >= 0),
  valor_hora numeric(12,2) not null default 0 check (valor_hora >= 0),
  pct_comision numeric(6,2) not null default 0 check (pct_comision between 0 and 100),
  jornal_diario numeric(12,2) not null default 0 check (jornal_diario >= 0),
  tarifa_unidad numeric(12,2) not null default 0 check (tarifa_unidad >= 0),
  datos_extra jsonb not null default '{}'::jsonb,
  banco_nombre text,
  cuenta_bancaria text,
  estado text not null default 'activo' check (estado in ('activo', 'inactivo')),
  created_at timestamptz not null default now()
);

create table if not exists public.novedades_periodo (
  id uuid primary key default gen_random_uuid(),
  colaborador_id uuid not null references public.colaboradores(id) on delete cascade,
  periodo text not null check (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  dias_trabajados numeric(6,2) not null default 30 check (dias_trabajados between 0 and 31),
  horas_dictadas numeric(10,2) not null default 0,
  horas_suplementarias numeric(10,2) not null default 0,
  horas_extraordinarias numeric(10,2) not null default 0,
  produccion_cobrada numeric(12,2) not null default 0,
  unidades_ejecutadas numeric(12,2) not null default 0,
  bonos numeric(12,2) not null default 0,
  anticipos numeric(12,2) not null default 0,
  prestamos_iess numeric(12,2) not null default 0,
  retencion_ir numeric(12,2) not null default 0,
  otros_descuentos numeric(12,2) not null default 0,
  estado text not null default 'borrador' check (estado in ('borrador', 'aprobado')),
  created_at timestamptz not null default now(),
  unique (colaborador_id, periodo)
);

create table if not exists public.roles_pago (
  id uuid primary key default gen_random_uuid(),
  colaborador_id uuid not null references public.colaboradores(id),
  centro_costo_id uuid references public.centros_costo(id),
  periodo text not null check (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  ingresos_gravables numeric(12,2) not null default 0,
  ingresos_no_gravables numeric(12,2) not null default 0,
  aporte_iess_personal numeric(12,2) not null default 0,
  aporte_iess_patronal numeric(12,2) not null default 0,
  decimo_tercero numeric(12,2) not null default 0,
  decimo_cuarto numeric(12,2) not null default 0,
  fondo_reserva numeric(12,2) not null default 0,
  retencion_ir numeric(12,2) not null default 0,
  anticipos numeric(12,2) not null default 0,
  prestamos_iess numeric(12,2) not null default 0,
  otros_descuentos numeric(12,2) not null default 0,
  total_egresos numeric(12,2) not null default 0,
  liquido_a_pagar numeric(12,2) not null default 0 check (liquido_a_pagar >= 0),
  estado_pago text not null default 'pendiente' check (estado_pago in ('pendiente', 'pagado')),
  fecha_pago date,
  created_at timestamptz not null default now(),
  unique (colaborador_id, periodo)
);

create table if not exists public.asientos_contables (
  id uuid primary key default gen_random_uuid(),
  periodo text not null unique check (periodo ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  glosa text not null,
  fecha_asiento date not null default current_date,
  estado text not null default 'cuadrado' check (estado in ('borrador', 'cuadrado', 'contabilizado')),
  created_at timestamptz not null default now()
);

create table if not exists public.asientos_detalle (
  id uuid primary key default gen_random_uuid(),
  asiento_id uuid not null references public.asientos_contables(id) on delete cascade,
  cuenta_codigo text not null,
  cuenta_nombre text not null,
  debe numeric(12,2) not null default 0,
  haber numeric(12,2) not null default 0,
  check (debe >= 0 and haber >= 0),
  check (not (debe > 0 and haber > 0))
);
create index if not exists asientos_detalle_asiento_idx on public.asientos_detalle(asiento_id);
create index if not exists roles_pago_periodo_idx on public.roles_pago(periodo);
create index if not exists novedades_periodo_idx on public.novedades_periodo(periodo);

-- Debe = Haber garantizado por la base de datos (se comprueba al cerrar la transacción) ---------
create or replace function private.verificar_asiento_cuadrado() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_asiento uuid := coalesce(new.asiento_id, old.asiento_id);
  v_debe numeric(14,2);
  v_haber numeric(14,2);
begin
  select coalesce(sum(debe), 0), coalesce(sum(haber), 0) into v_debe, v_haber
  from public.asientos_detalle where asiento_id = v_asiento;
  if exists (select 1 from public.asientos_contables where id = v_asiento) and v_debe <> v_haber then
    raise exception 'El asiento % no cuadra: debe % <> haber %', v_asiento, v_debe, v_haber
      using errcode = '23514';
  end if;
  return null;
end $$;

drop trigger if exists asientos_detalle_cuadre on public.asientos_detalle;
create constraint trigger asientos_detalle_cuadre
  after insert or update or delete on public.asientos_detalle
  deferrable initially deferred
  for each row execute function private.verificar_asiento_cuadrado();

-- RLS ---------------------------------------------------------------------------------------------
alter table public.parametros_anuales   enable row level security;
alter table public.centros_costo        enable row level security;
alter table public.modelos_contratacion enable row level security;
alter table public.colaboradores        enable row level security;
alter table public.novedades_periodo    enable row level security;
alter table public.roles_pago           enable row level security;
alter table public.asientos_contables   enable row level security;
alter table public.asientos_detalle     enable row level security;

do $$
declare t text;
begin
  foreach t in array array['parametros_anuales','centros_costo','modelos_contratacion','colaboradores',
                           'novedades_periodo','roles_pago','asientos_contables','asientos_detalle']
  loop
    execute format('drop policy if exists admin_all on public.%I', t);
    execute format('drop policy if exists finance_all on public.%I', t);
    execute format($p$create policy admin_all on public.%I for all
      using ((select private.user_role()) = 'admin'::app_role)
      with check ((select private.user_role()) = 'admin'::app_role)$p$, t);
    execute format($p$create policy finance_all on public.%I for all
      using ((select private.user_role()) = 'finance'::app_role)
      with check ((select private.user_role()) = 'finance'::app_role)$p$, t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- Cada colaborador lee SOLO su propio rol de pago y su propia ficha (necesita profile_id enlazado).
drop policy if exists own_read on public.roles_pago;
create policy own_read on public.roles_pago for select to authenticated
  using (exists (select 1 from public.colaboradores c
                 where c.id = roles_pago.colaborador_id and c.profile_id = (select auth.uid())));

drop policy if exists own_read on public.colaboradores;
create policy own_read on public.colaboradores for select to authenticated
  using (profile_id = (select auth.uid()));

-- PM puede ver centros de costo y modelos (no datos de personas ni de pagos).
drop policy if exists pm_read on public.centros_costo;
create policy pm_read on public.centros_costo for select to authenticated
  using ((select private.user_role()) = 'pm'::app_role);

-- Auditoría (misma función que usan tus demás tablas) ------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['parametros_anuales','centros_costo','modelos_contratacion','colaboradores',
                           'novedades_periodo','roles_pago','asientos_contables','asientos_detalle']
  loop
    execute format('drop trigger if exists audit_%1$s on public.%1$I', t);
    execute format('create trigger audit_%1$s after insert or update or delete on public.%1$I
                    for each row execute function private.audit_row()', t);
  end loop;
end $$;

-- Guardado atómico del asiento de un período (reemplaza el borrador anterior; no toca uno contabilizado).
-- SECURITY INVOKER: se ejecuta con los permisos de quien llama, o sea que solo admin/finance pueden usarla.
create or replace function public.guardar_asiento_nomina(p_periodo text, p_glosa text, p_lineas jsonb)
returns uuid
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_id uuid;
  v_estado text;
begin
  select estado into v_estado from public.asientos_contables where periodo = p_periodo;
  if v_estado = 'contabilizado' then
    raise exception 'El asiento de % ya está contabilizado y no se puede reemplazar', p_periodo;
  end if;

  delete from public.asientos_contables where periodo = p_periodo;
  insert into public.asientos_contables (periodo, glosa) values (p_periodo, p_glosa) returning id into v_id;

  insert into public.asientos_detalle (asiento_id, cuenta_codigo, cuenta_nombre, debe, haber)
  select v_id, l->>'cuenta_codigo', l->>'cuenta_nombre', (l->>'debe')::numeric, (l->>'haber')::numeric
  from jsonb_array_elements(p_lineas) as l;

  return v_id;
end $$;

revoke all on function public.guardar_asiento_nomina(text, text, jsonb) from public, anon;
grant execute on function public.guardar_asiento_nomina(text, text, jsonb) to authenticated;
