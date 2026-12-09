"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { EntradaCalculoColaborador, ParametrosAnuales, RubroNegocio } from "@/lib/nomina/calcularRol";
import type { ColaboradorNominaItem } from "@/lib/nomina/tipos";
import NominaFinanzas, { type DatosGuardarPeriodo, type ModeloDB } from "./NominaFinanzas";

/* eslint-disable @typescript-eslint/no-explicit-any */

function mesesEntre(desde: string | null | undefined, periodo: string): number | undefined {
  if (!desde) return undefined; // sin fecha de ingreso se asume que ya cumplió el año (ver README)
  const [y, m] = periodo.split("-").map(Number);
  const d = new Date(desde + "T00:00:00");
  return (y - d.getFullYear()) * 12 + (m - (d.getMonth() + 1));
}

export function NominaCargador({ periodo }: { periodo: string }) {
  const supabase = useMemo(() => createClient(), []);
  const [estado, setEstado] = useState<"cargando" | "listo" | "error">("cargando");
  const [error, setError] = useState<string | null>(null);
  const [datos, setDatos] = useState<{
    parametros: ParametrosAnuales;
    modelos: ModeloDB[];
    colaboradores: ColaboradorNominaItem[];
    presupuesto: number;
  } | null>(null);

  const cargar = useCallback(async () => {
    setEstado("cargando");
    const anio = Number(periodo.slice(0, 4));
    const [par, mod, col, nov, rol, cc] = await Promise.all([
      supabase.from("parametros_anuales").select("*").eq("anio", anio).maybeSingle(),
      supabase.from("modelos_contratacion").select("*").eq("activo", true).order("nombre"),
      supabase
        .from("colaboradores")
        .select("*, modelo:modelos_contratacion(*), centro:centros_costo(nombre)")
        .eq("estado", "activo")
        .order("nombre_completo"),
      supabase.from("novedades_periodo").select("*").eq("periodo", periodo),
      supabase.from("roles_pago").select("colaborador_id, estado_pago").eq("periodo", periodo),
      supabase.from("centros_costo").select("presupuesto_mensual").eq("activo", true),
    ]);

    const fallo = [par, mod, col, nov, rol, cc].find((r) => r.error);
    if (fallo?.error) {
      setError(
        /permission|policy|denied|JWT/i.test(fallo.error.message)
          ? "Tu usuario no tiene permiso para ver nómina (solo administración y finanzas)."
          : fallo.error.message,
      );
      setEstado("error");
      return;
    }
    if (!par.data) {
      setError(`Falta cargar los parámetros del año ${anio} (SBU y porcentajes IESS) en parametros_anuales.`);
      setEstado("error");
      return;
    }

    const novPor = new Map<string, any>((nov.data ?? []).map((n: any) => [n.colaborador_id, n]));
    const pagoPor = new Map<string, string>((rol.data ?? []).map((r: any) => [r.colaborador_id, r.estado_pago]));

    const colaboradores: ColaboradorNominaItem[] = (col.data ?? []).map((c: any) => {
      const n = novPor.get(c.id);
      const quincenal = c.modelo?.frecuencia_pago === "quincenal";
      const entrada: EntradaCalculoColaborador = {
        sueldo_base: Number(c.sueldo_base),
        valor_hora: Number(c.valor_hora),
        pct_comision: Number(c.pct_comision),
        jornal_diario: Number(c.jornal_diario),
        tarifa_unidad: Number(c.tarifa_unidad),
        dias_trabajados: Number(n?.dias_trabajados ?? (quincenal ? 15 : 30)),
        horas_dictadas: Number(n?.horas_dictadas ?? 0),
        produccion_cobrada: Number(n?.produccion_cobrada ?? 0),
        unidades_ejecutadas: Number(n?.unidades_ejecutadas ?? 0),
        horas_suplementarias: Number(n?.horas_suplementarias ?? 0),
        horas_extraordinarias: Number(n?.horas_extraordinarias ?? 0),
        bonos: Number(n?.bonos ?? 0),
        anticipos: Number(n?.anticipos ?? 0),
        prestamos_iess: Number(n?.prestamos_iess ?? 0),
        retencion_ir: Number(n?.retencion_ir ?? 0),
        otros_descuentos: Number(n?.otros_descuentos ?? 0),
        meses_antiguedad: mesesEntre(c.fecha_ingreso, periodo),
      };
      return {
        id: c.id,
        rubro: c.rubro as RubroNegocio,
        identificacion: c.identificacion,
        nombre_completo: c.nombre_completo,
        centro_costo_nombre: c.centro?.nombre ?? null,
        banco_nombre: c.banco_nombre,
        cuenta_bancaria: c.cuenta_bancaria,
        modelo: c.modelo,
        entrada,
        estado_pago: pagoPor.get(c.id) === "pagado" ? "pagado" : "pendiente",
      };
    });

    setDatos({
      parametros: {
        anio,
        sbu: Number(par.data.sbu),
        pct_iess_personal: Number(par.data.pct_iess_personal),
        pct_iess_patronal: Number(par.data.pct_iess_patronal),
        pct_fondo_reserva: Number(par.data.pct_fondo_reserva),
      },
      modelos: (mod.data ?? []) as ModeloDB[],
      colaboradores,
      presupuesto: (cc.data ?? []).reduce((a: number, x: any) => a + Number(x.presupuesto_mensual), 0),
    });
    setEstado("listo");
  }, [supabase, periodo]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function crearColaborador(nuevo: ColaboradorNominaItem) {
    const e = nuevo.entrada;
    const { data, error } = await supabase
      .from("colaboradores")
      .insert({
        rubro: nuevo.rubro,
        identificacion: nuevo.identificacion,
        nombre_completo: nuevo.nombre_completo,
        modelo_id: nuevo.modelo.id,
        sueldo_base: e.sueldo_base,
        valor_hora: e.valor_hora,
        pct_comision: e.pct_comision ?? 0,
        jornal_diario: e.jornal_diario ?? 0,
        tarifa_unidad: e.tarifa_unidad ?? 0,
        banco_nombre: nuevo.banco_nombre || null,
        cuenta_bancaria: nuevo.cuenta_bancaria || null,
      })
      .select("id")
      .single();
    if (error || !data) return null;
    return { ...nuevo, id: data.id as string };
  }

  async function guardarPeriodo(d: DatosGuardarPeriodo): Promise<string | null> {
    // 1) Novedades del período
    const nov = await supabase.from("novedades_periodo").upsert(
      d.novedades.map((n) => ({
        colaborador_id: n.colaborador_id,
        periodo: d.periodo,
        dias_trabajados: n.entrada.dias_trabajados,
        horas_dictadas: n.entrada.horas_dictadas,
        horas_suplementarias: n.entrada.horas_suplementarias,
        horas_extraordinarias: n.entrada.horas_extraordinarias,
        produccion_cobrada: n.entrada.produccion_cobrada ?? 0,
        unidades_ejecutadas: n.entrada.unidades_ejecutadas ?? 0,
        bonos: n.entrada.bonos,
        anticipos: n.entrada.anticipos,
        prestamos_iess: n.entrada.prestamos_iess,
        retencion_ir: n.entrada.retencion_ir,
        otros_descuentos: n.entrada.otros_descuentos,
      })),
      { onConflict: "colaborador_id,periodo" },
    );
    if (nov.error) return nov.error.message;

    // 2) Roles: no se recalculan los que ya están pagados
    const yaPagados = await supabase
      .from("roles_pago")
      .select("colaborador_id")
      .eq("periodo", d.periodo)
      .eq("estado_pago", "pagado");
    if (yaPagados.error) return yaPagados.error.message;
    const pagados = new Set((yaPagados.data ?? []).map((r: any) => r.colaborador_id));
    const roles = d.roles.filter((r) => !pagados.has(r.colaborador_id));
    if (roles.length > 0) {
      const up = await supabase.from("roles_pago").upsert(
        roles.map((r) => ({
          colaborador_id: r.colaborador_id,
          periodo: r.periodo,
          ingresos_gravables: r.ingresos_gravables,
          ingresos_no_gravables: r.ingresos_no_gravables,
          aporte_iess_personal: r.aporte_iess_personal,
          aporte_iess_patronal: r.aporte_iess_patronal,
          decimo_tercero: r.decimo_tercero,
          decimo_cuarto: r.decimo_cuarto,
          fondo_reserva: r.fondo_reserva,
          retencion_ir: r.retencion_ir ?? 0,
          anticipos: r.anticipos ?? 0,
          prestamos_iess: r.prestamos_iess ?? 0,
          otros_descuentos: r.otros_descuentos ?? 0,
          total_egresos: r.total_egresos,
          liquido_a_pagar: r.liquido_a_pagar,
        })),
        { onConflict: "colaborador_id,periodo" },
      );
      if (up.error) return up.error.message;
    }

    // 3) Asiento contable (atómico en la base; Debe = Haber lo exige un trigger)
    const as = await supabase.rpc("guardar_asiento_nomina", {
      p_periodo: d.periodo,
      p_glosa: d.asiento.glosa,
      p_lineas: d.asiento.lineas.map((l) => ({
        cuenta_codigo: l.cuenta_codigo,
        cuenta_nombre: l.cuenta_nombre,
        debe: l.debe,
        haber: l.haber,
      })),
    });
    if (as.error) return as.error.message;
    return pagados.size > 0
      ? `Se guardó, pero ${pagados.size} rol(es) ya pagados no se modificaron.`
      : null;
  }

  async function marcarPagados(ids: string[]): Promise<string | null> {
    const hoy = new Date().toISOString().slice(0, 10);
    const { data, error } = await supabase
      .from("roles_pago")
      .update({ estado_pago: "pagado", fecha_pago: hoy })
      .eq("periodo", periodo)
      .in("colaborador_id", ids)
      .select("id");
    if (error) return error.message;
    if (!data || data.length < ids.length) {
      return "Guarda primero el período (pestaña Contador) para poder marcar los pagos.";
    }
    return null;
  }

  if (estado === "cargando") return <p className="p-6 text-sm text-slate-500">Cargando nómina…</p>;
  if (estado === "error" || !datos) {
    return (
      <div className="mx-auto max-w-xl p-6">
        <p className="font-medium">No se pudo abrir la nómina</p>
        <p className="mt-1 text-sm text-slate-600">{error}</p>
      </div>
    );
  }

  return (
    <NominaFinanzas
      key={periodo}
      periodo={periodo}
      parametros={datos.parametros}
      presupuestoMensual={datos.presupuesto}
      saldoBancarioInicial={0}
      colaboradoresIniciales={datos.colaboradores}
      modelos={datos.modelos}
      onCrearColaborador={crearColaborador}
      onGuardarPeriodo={guardarPeriodo}
      onMarcarPagados={marcarPagados}
    />
  );
}
