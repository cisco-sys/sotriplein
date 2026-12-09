"use client";

import React, { useMemo, useState } from "react";
import {
  calcularRolColaborador,
  VARIABLES_FORMULA,
  type EntradaCalculoColaborador,
  type ModeloConfig,
  type ParametrosAnuales,
  type RubroNegocio,
} from "@/lib/nomina/calcularRol";
import { validarFormula } from "@/lib/nomina/formula";
import {
  construirAsientoContable,
  exportarArchivoPagoBancario,
  type AsientoContableGenerado,
  type RolPagoRegistro,
} from "@/lib/nomina/finanzasYContabilidad";
import type { ColaboradorNominaItem } from "@/lib/nomina/tipos";

/** Modelo de contratación tal como está en la base (tabla modelos_contratacion). */
export type ModeloDB = ModeloConfig & {
  id: string;
  nombre: string;
  cuenta_gasto_codigo: string;
  cuenta_gasto_nombre: string;
};

export interface DatosGuardarPeriodo {
  periodo: string;
  roles: RolPagoRegistro[];
  asiento: AsientoContableGenerado;
  novedades: { colaborador_id: string; entrada: EntradaCalculoColaborador }[];
}

interface Props {
  rubroDefault?: RubroNegocio;
  periodo: string;
  presupuestoMensual: number;
  saldoBancarioInicial: number;
  parametros: ParametrosAnuales;
  colaboradoresIniciales: ColaboradorNominaItem[];
  /** Modelos de contratación de la base. Si se pasan, el alta usa un modelo existente (recomendado). */
  modelos?: ModeloDB[];
  /** Guarda el colaborador en la base y devuelve el registro persistido (o null si falló). */
  onCrearColaborador?: (nuevo: ColaboradorNominaItem) => Promise<ColaboradorNominaItem | null>;
  /** Guarda novedades, roles y asiento del período. Devuelve un mensaje de error o null si todo salió bien. */
  onGuardarPeriodo?: (datos: DatosGuardarPeriodo) => Promise<string | null>;
  /** Marca como pagados los roles indicados. Devuelve un mensaje de error o null. */
  onMarcarPagados?: (colaboradorIds: string[]) => Promise<string | null>;
}

const fmtMoney = (v: number) =>
  new Intl.NumberFormat("es-EC", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(v);

const ETIQUETAS_RUBRO: Record<
  RubroNegocio,
  { titulo: string; corto: string; personaSingular: string; personaPlural: string; centroLabel: string }
> = {
  tecnico: {
    titulo: "Sotriplein · Personal técnico de campo",
    corto: "Técnicos",
    personaSingular: "Técnico",
    personaPlural: "Técnicos de campo",
    centroLabel: "Proyecto / frente",
  },
  comercial: {
    titulo: "Sotriplein · Equipo comercial y comisiones",
    corto: "Comercial",
    personaSingular: "Comercial",
    personaPlural: "Equipo comercial",
    centroLabel: "Zona / cartera",
  },
  administrativo: {
    titulo: "Sotriplein · Personal administrativo",
    corto: "Administrativo",
    personaSingular: "Administrativo",
    personaPlural: "Personal administrativo",
    centroLabel: "Área",
  },
};

export default function SuiteMultirubroCrmNomina({
  rubroDefault = "tecnico",
  periodo,
  presupuestoMensual,
  saldoBancarioInicial,
  parametros,
  colaboradoresIniciales,
  modelos = [],
  onCrearColaborador,
  onGuardarPeriodo,
  onMarcarPagados,
}: Props) {
  const [rubro, setRubro] = useState<RubroNegocio>(rubroDefault);
  const [pestana, setPestana] = useState<"crm" | "nomina" | "finanzas" | "contador">("crm");
  const [items, setItems] = useState<ColaboradorNominaItem[]>(colaboradoresIniciales);
  const [busqueda, setBusqueda] = useState("");
  const [seleccionadoId, setSeleccionadoId] = useState<string | null>(null);
  const [formatoBanco, setFormatoBanco] = useState<"csv" | "txt">("csv");
  const [soloPendientes, setSoloPendientes] = useState(true);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [modeloId, setModeloId] = useState("");

  // Alta rápida CRM
  const [nombre, setNombre] = useState("");
  const [identificacion, setIdentificacion] = useState("");
  const [centroCosto, setCentroCosto] = useState("");
  const [formulaBase, setFormulaBase] = useState("(sueldo_base / 30) * dias_trabajados");
  const [sueldoBase, setSueldoBase] = useState("0");
  const [valorHora, setValorHora] = useState("0");
  const [pctComision, setPctComision] = useState("0");
  const [jornalDiario, setJornalDiario] = useState("0");
  const [tarifaUnidad, setTarifaUnidad] = useState("0");
  const [aplicaIess, setAplicaIess] = useState(true);
  const [aplicaBeneficios, setAplicaBeneficios] = useState(true);
  const [banco, setBanco] = useState("");
  const [cuenta, setCuenta] = useState("");

  const meta = ETIQUETAS_RUBRO[rubro];

  const itemsRubro = useMemo(
    () =>
      items.filter(
        (c) =>
          c.rubro === rubro &&
          (c.nombre_completo.toLowerCase().includes(busqueda.toLowerCase()) ||
            c.identificacion.includes(busqueda))
      ),
    [items, rubro, busqueda]
  );

  // Un colaborador con fórmula inválida NO se calcula (ni entra a totales, banco ni asiento): se avisa.
  const { liquidaciones, erroresCalculo } = useMemo(() => {
    const ok: {
      col: ColaboradorNominaItem;
      calc: ReturnType<typeof calcularRolColaborador>;
      rolRegistro: RolPagoRegistro;
    }[] = [];
    const errs: string[] = [];
    for (const c of itemsRubro) {
      try {
        const calc = calcularRolColaborador(parametros, c.modelo, c.entrada);
        const rolRegistro: RolPagoRegistro = {
          id: `rol-${c.id}-${periodo}`,
          colaborador_id: c.id,
          colaborador_nombre: c.nombre_completo,
          identificacion: c.identificacion,
          centro_costo_nombre: c.centro_costo_nombre,
          banco_nombre: c.banco_nombre,
          cuenta_bancaria: c.cuenta_bancaria,
          periodo,
          tipo_pago: c.modelo.tipo_pago,
          cuenta_gasto_codigo: c.modelo.cuenta_gasto_codigo,
          cuenta_gasto_nombre: c.modelo.cuenta_gasto_nombre,
          ingresos_gravables: calc.ingresos_gravables,
          ingresos_no_gravables: calc.ingresos_no_gravables,
          aporte_iess_personal: calc.aporte_iess_personal,
          aporte_iess_patronal: calc.aporte_iess_patronal,
          decimo_tercero: calc.decimo_tercero,
          decimo_cuarto: calc.decimo_cuarto,
          fondo_reserva: calc.fondo_reserva,
          retencion_ir: calc.retencion_ir,
          anticipos: calc.anticipos,
          prestamos_iess: calc.prestamos_iess,
          otros_descuentos: calc.otros_descuentos,
          total_egresos: calc.total_egresos,
          liquido_a_pagar: calc.liquido_a_pagar,
          estado_pago: c.estado_pago,
        };
        ok.push({ col: c, calc, rolRegistro });
      } catch (e) {
        errs.push(`${c.nombre_completo}: ${e instanceof Error ? e.message : "no se pudo calcular"}`);
      }
    }
    return { liquidaciones: ok, erroresCalculo: errs };
  }, [itemsRubro, parametros, periodo]);

  const totales = useMemo(() => {
    let bruta = 0;
    let iessPersonal = 0;
    let iessPatronal = 0;
    let beneficios = 0;
    let liquido = 0;
    let pagado = 0;

    for (const l of liquidaciones) {
      bruta += l.calc.ingresos_gravables + l.calc.ingresos_no_gravables;
      iessPersonal += l.calc.aporte_iess_personal;
      iessPatronal += l.calc.aporte_iess_patronal;
      beneficios += l.calc.decimo_tercero + l.calc.decimo_cuarto + l.calc.fondo_reserva;
      liquido += l.calc.liquido_a_pagar;
      if (l.col.estado_pago === "pagado") pagado += l.calc.liquido_a_pagar;
    }

    const costoTotal = bruta + iessPatronal + beneficios;
    return {
      bruta,
      iessPersonal,
      iessPatronal,
      beneficios,
      liquido,
      pagado,
      pendiente: Math.max(0, liquido - pagado),
      costoTotal,
      presupuestoRestante: presupuestoMensual - costoTotal,
      cajaProyectada: saldoBancarioInicial - Math.max(0, liquido - pagado),
    };
  }, [liquidaciones, presupuestoMensual, saldoBancarioInicial]);

  const asiento = useMemo(
    () =>
      construirAsientoContable(
        periodo,
        liquidaciones.map((l) => l.rolRegistro)
      ),
    [periodo, liquidaciones]
  );

  const archivoBanco = useMemo(
    () =>
      exportarArchivoPagoBancario(
        periodo,
        liquidaciones.map((l) => l.rolRegistro),
        { formato: formatoBanco, soloPendientes }
      ),
    [periodo, liquidaciones, formatoBanco, soloPendientes]
  );

  const seleccionado = useMemo(
    () => liquidaciones.find((l) => l.col.id === seleccionadoId) ?? null,
    [liquidaciones, seleccionadoId]
  );

  const modelosRubro = useMemo(
    () => modelos.filter((m) => m.rubro === rubro || m.rubro === "general"),
    [modelos, rubro],
  );

  const handleCrear = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nombre.trim() || !identificacion.trim()) return;

    const usaModeloDB = modelos.length > 0;
    const modeloElegido = modelosRubro.find((m) => m.id === modeloId);
    if (usaModeloDB && !modeloElegido) {
      setMensaje("Elige un modelo de pago para este colaborador.");
      return;
    }
    if (!usaModeloDB) {
      const err = validarFormula(formulaBase, [...VARIABLES_FORMULA]);
      if (err) {
        setMensaje(`Fórmula no válida: ${err}`);
        return;
      }
    }

    const cuentasRubro: Record<RubroNegocio, { cod: string; nom: string }> = {
      tecnico: { cod: "530101", nom: "Mano de obra directa - técnicos" },
      comercial: { cod: "520101", nom: "Sueldos y comisiones comerciales" },
      administrativo: { cod: "510101", nom: "Sueldos administrativos" },
    };

    const nuevo: ColaboradorNominaItem = {
      id: `${rubro}-${Date.now()}`,
      rubro,
      identificacion: identificacion.trim(),
      nombre_completo: nombre.trim(),
      centro_costo_nombre: centroCosto.trim() || meta.centroLabel,
      banco_nombre: banco.trim(),
      cuenta_bancaria: cuenta.trim(),
      estado_pago: "pendiente",
      modelo: modeloElegido ?? {
        id: `mod-${rubro}-${Date.now()}`,
        codigo: `MOD_${rubro.toUpperCase()}`,
        rubro,
        nombre: aplicaIess ? "Relación de dependencia" : "Servicios / honorarios",
        tipo_pago: aplicaIess ? "dependencia" : "servicios",
        frecuencia_pago: rubro === "tecnico" ? "quincenal" : "mensual",
        formula_base: formulaBase,
        aplica_iess: aplicaIess,
        aplica_beneficios: aplicaIess && aplicaBeneficios,
        cuenta_gasto_codigo: cuentasRubro[rubro].cod,
        cuenta_gasto_nombre: cuentasRubro[rubro].nom,
      },
      entrada: {
        sueldo_base: parseFloat(sueldoBase) || 0,
        valor_hora: parseFloat(valorHora) || 0,
        pct_comision: parseFloat(pctComision) || 0,
        jornal_diario: parseFloat(jornalDiario) || 0,
        tarifa_unidad: parseFloat(tarifaUnidad) || 0,
        dias_trabajados: rubro === "tecnico" ? 15 : 30,
        horas_dictadas: 0,
        produccion_cobrada: 0,
        unidades_ejecutadas: 0,
        horas_suplementarias: 0,
        horas_extraordinarias: 0,
        bonos: 0,
        anticipos: 0,
        prestamos_iess: 0,
        retencion_ir: 0,
        otros_descuentos: 0,
      },
    };

    let guardado: ColaboradorNominaItem | null = nuevo;
    if (onCrearColaborador) {
      setGuardando(true);
      guardado = await onCrearColaborador(nuevo);
      setGuardando(false);
      if (!guardado) {
        setMensaje("No se pudo guardar el colaborador. Revisa que la cédula no esté repetida.");
        return;
      }
    }

    setItems((prev) => [guardado as ColaboradorNominaItem, ...prev]);
    setNombre("");
    setIdentificacion("");
    setCuenta("");
    setMensaje(`${meta.personaSingular} "${nuevo.nombre_completo}" agregado.`);
  };

  const handleGuardarPeriodo = async () => {
    if (!onGuardarPeriodo) return;
    if (erroresCalculo.length > 0 || !asiento.cuadrado) {
      setMensaje("Corrige los errores marcados antes de guardar el período.");
      return;
    }
    setGuardando(true);
    const err = await onGuardarPeriodo({
      periodo,
      roles: liquidaciones.map((l) => l.rolRegistro),
      asiento,
      novedades: liquidaciones.map((l) => ({ colaborador_id: l.col.id, entrada: l.col.entrada })),
    });
    setGuardando(false);
    setMensaje(err ? `No se guardó: ${err}` : `Período ${periodo} guardado: roles y asiento contable.`);
  };

  const handleDescargar = () => {
    const blob = new Blob([archivoBanco.contenido], { type: archivoBanco.mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = archivoBanco.filename;
    a.click();
    URL.revokeObjectURL(url);
    setMensaje(`Descargado ${archivoBanco.filename}`);
  };

  const handleMarcarPagados = async () => {
    const ids = new Set(
      liquidaciones
        .filter((l) => (soloPendientes ? l.col.estado_pago === "pendiente" : true))
        .filter((l) => Boolean(l.col.banco_nombre) && Boolean(l.col.cuenta_bancaria))
        .map((l) => l.col.id)
    );
    if (onMarcarPagados && ids.size > 0) {
      const err = await onMarcarPagados([...ids]);
      if (err) {
        setMensaje(`No se pudo marcar como pagados: ${err}`);
        return;
      }
    }
    setItems((prev) =>
      prev.map((c) => (ids.has(c.id) ? { ...c, estado_pago: "pagado" } : c))
    );
    setMensaje(`${ids.size} pago(s) marcados como pagados.`);
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">
                Período {periodo} · SBU {fmtMoney(parametros.sbu)}
              </p>
              <h1 className="text-xl font-bold text-slate-900 sm:text-2xl">{meta.titulo}</h1>
            </div>

            <div className="inline-flex rounded-xl bg-slate-100 p-1">
              {(["tecnico", "comercial", "administrativo"] as RubroNegocio[]).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => {
                    setRubro(r);
                    setSeleccionadoId(null);
                  }}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize transition ${
                    rubro === r ? "bg-white text-indigo-700 shadow-sm" : "text-slate-600"
                  }`}
                >
                  {ETIQUETAS_RUBRO[r].corto}
                </button>
              ))}
            </div>
          </div>

          <nav className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-4 sm:grid-cols-4">
            {[
              { id: "crm", label: `1. Personal · ${meta.corto}` },
              { id: "nomina", label: "2. Pagos y Fórmulas" },
              { id: "finanzas", label: "3. Finanzas y Banco" },
              { id: "contador", label: "4. Contador (Debe/Haber)" },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPestana(p.id as any)}
                className={`rounded-xl px-3 py-2.5 text-xs font-semibold transition sm:text-sm ${
                  pestana === p.id
                    ? "bg-indigo-600 text-white shadow-sm"
                    : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                }`}
              >
                {p.label}
              </button>
            ))}
          </nav>

          {mensaje && (
            <div className="flex items-center justify-between rounded-lg bg-indigo-50 px-4 py-2 text-xs font-medium text-indigo-900">
              <span>{mensaje}</span>
              <button type="button" onClick={() => setMensaje(null)} className="font-bold">
                ×
              </button>
            </div>
          )}
        </header>

        {pestana === "crm" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <form
              onSubmit={handleCrear}
              className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-4"
            >
              <h2 className="text-base font-bold">Nuevo {meta.personaSingular}</h2>
              <input
                type="text"
                required
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Nombre completo"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={identificacion}
                  onChange={(e) => setIdentificacion(e.target.value)}
                  placeholder="Cédula / RUC"
                  className="rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm"
                />
                <input
                  type="text"
                  value={centroCosto}
                  onChange={(e) => setCentroCosto(e.target.value)}
                  placeholder={meta.centroLabel}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="block">
                  <span className="text-slate-600">Sueldo Base ($)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={sueldoBase}
                    onChange={(e) => setSueldoBase(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">Valor Hora ($)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={valorHora}
                    onChange={(e) => setValorHora(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">% Comisión</span>
                  <input
                    type="number"
                    step="0.1"
                    value={pctComision}
                    onChange={(e) => setPctComision(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-slate-600">{rubro === "tecnico" ? "Jornal diario ($)" : "Tarifa por unidad ($)"}</span>
                  <input
                    type="number"
                    step="0.01"
                    value={rubro === "tecnico" ? jornalDiario : tarifaUnidad}
                    onChange={(e) =>
                      rubro === "tecnico"
                        ? setJornalDiario(e.target.value)
                        : setTarifaUnidad(e.target.value)
                    }
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  />
                </label>
              </div>

              {modelos.length > 0 ? (
                <label className="block text-xs">
                  <span className="font-medium text-slate-700">Modelo de pago</span>
                  <select
                    required
                    value={modeloId}
                    onChange={(e) => setModeloId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-sm"
                  >
                    <option value="">Elige un modelo...</option>
                    {modelosRubro.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.nombre}
                      </option>
                    ))}
                  </select>
                  {modeloId && (
                    <span className="mt-1 block font-mono text-slate-500">
                      {modelosRubro.find((m) => m.id === modeloId)?.formula_base}
                    </span>
                  )}
                </label>
              ) : (
                <>
              <label className="block text-xs">
                <span className="font-medium text-slate-700">Fórmula Base Configurable</span>
                <input
                  type="text"
                  value={formulaBase}
                  onChange={(e) => setFormulaBase(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-mono"
                />
              </label>

              <div className="flex flex-wrap gap-4 text-xs">
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={aplicaIess}
                    onChange={(e) => setAplicaIess(e.target.checked)}
                  />
                  Aplica IESS
                </label>
                <label className="flex items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={aplicaBeneficios}
                    disabled={!aplicaIess}
                    onChange={(e) => setAplicaBeneficios(e.target.checked)}
                  />
                  Décimos / Fondos
                </label>
              </div>

                </>
              )}

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={banco}
                  onChange={(e) => setBanco(e.target.value)}
                  placeholder="Banco"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="text"
                  value={cuenta}
                  onChange={(e) => setCuenta(e.target.value)}
                  placeholder="Cuenta bancaria"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono text-xs"
                />
              </div>

              <button
                type="submit"
                className="w-full rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                {guardando ? "Guardando..." : "Guardar colaborador"}
              </button>
            </form>

            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold">
                  {meta.personaPlural} ({itemsRubro.length})
                </h2>
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar por nombre o cédula..."
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
              </div>

              <div className="mt-4 overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="py-2 pr-3">{meta.personaSingular}</th>
                      <th className="py-2 px-3">{meta.centroLabel}</th>
                      <th className="py-2 px-3">Fórmula</th>
                      <th className="py-2 pl-3">Banco / Cuenta</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {itemsRubro.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50">
                        <td className="py-2.5 pr-3">
                          <p className="font-medium">{c.nombre_completo}</p>
                          <p className="font-mono text-xs text-slate-500">{c.identificacion}</p>
                        </td>
                        <td className="py-2.5 px-3 text-xs text-slate-600">
                          {c.centro_costo_nombre ?? "—"}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-xs text-indigo-700">
                          {c.modelo.formula_base}
                        </td>
                        <td className="py-2.5 pl-3 text-xs text-slate-600">
                          {c.banco_nombre ? `${c.banco_nombre} · ${c.cuenta_bancaria}` : "Sin cuenta"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {pestana === "nomina" && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <section
              className={`rounded-2xl border border-slate-200 bg-white p-5 shadow-sm ${
                seleccionado ? "lg:col-span-8" : "lg:col-span-12"
              }`}
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h2 className="text-base font-bold">Liquidación · {meta.personaPlural}</h2>
                <span className="font-mono text-base font-bold text-emerald-700">
                  Neto: {fmtMoney(totales.liquido)}
                </span>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="py-2 pr-3">{meta.personaSingular}</th>
                      <th className="py-2 px-3 text-right">Ingresos</th>
                      <th className="py-2 px-3 text-right">IESS</th>
                      <th className="py-2 px-3 text-right">Beneficios</th>
                      <th className="py-2 pl-3 text-right">Líquido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {liquidaciones.map(({ col, calc }) => (
                      <tr
                        key={col.id}
                        onClick={() => setSeleccionadoId(col.id)}
                        className="cursor-pointer hover:bg-slate-50"
                      >
                        <td className="py-2.5 pr-3 font-medium">{col.nombre_completo}</td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {fmtMoney(calc.ingresos_gravables)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-rose-700">
                          -{fmtMoney(calc.aporte_iess_personal)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-indigo-700">
                          +{fmtMoney(calc.decimo_tercero + calc.decimo_cuarto + calc.fondo_reserva)}
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono font-bold tabular-nums text-emerald-700">
                          {fmtMoney(calc.liquido_a_pagar)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            {seleccionado && (
              <aside className="space-y-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm lg:col-span-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                  <h3 className="text-sm font-bold">{seleccionado.col.nombre_completo}</h3>
                  <button
                    type="button"
                    onClick={() => setSeleccionadoId(null)}
                    className="text-xs text-slate-500"
                  >
                    Cerrar
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="block">
                    <span>Días / Jornales</span>
                    <input
                      type="number"
                      value={seleccionado.col.entrada.dias_trabajados}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value) || 0;
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === seleccionado.col.id
                              ? { ...x, entrada: { ...x.entrada, dias_trabajados: v } }
                              : x
                          )
                        );
                      }}
                      className="mt-1 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span>Horas / Unidades</span>
                    <input
                      type="number"
                      value={
                        rubro === "tecnico"
                          ? seleccionado.col.entrada.unidades_ejecutadas ?? 0
                          : seleccionado.col.entrada.horas_dictadas
                      }
                      onChange={(e) => {
                        const v = parseFloat(e.target.value) || 0;
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === seleccionado.col.id
                              ? {
                                  ...x,
                                  entrada:
                                    rubro === "tecnico"
                                      ? { ...x.entrada, unidades_ejecutadas: v }
                                      : { ...x.entrada, horas_dictadas: v },
                                }
                              : x
                          )
                        );
                      }}
                      className="mt-1 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span>Producción Cobrada ($)</span>
                    <input
                      type="number"
                      value={seleccionado.col.entrada.produccion_cobrada ?? 0}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value) || 0;
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === seleccionado.col.id
                              ? { ...x, entrada: { ...x.entrada, produccion_cobrada: v } }
                              : x
                          )
                        );
                      }}
                      className="mt-1 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                  <label className="block">
                    <span>Anticipos ($)</span>
                    <input
                      type="number"
                      value={seleccionado.col.entrada.anticipos}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value) || 0;
                        setItems((prev) =>
                          prev.map((x) =>
                            x.id === seleccionado.col.id
                              ? { ...x, entrada: { ...x.entrada, anticipos: v } }
                              : x
                          )
                        );
                      }}
                      className="mt-1 w-full rounded border border-slate-300 px-2 py-1 font-mono"
                    />
                  </label>
                </div>

                <label className="block text-xs">
                  <span>Fórmula Base</span>
                  <input
                    type="text"
                    value={seleccionado.col.modelo.formula_base}
                    onChange={(e) => {
                      const v = e.target.value;
                      setItems((prev) =>
                        prev.map((x) =>
                          x.id === seleccionado.col.id
                            ? { ...x, modelo: { ...x.modelo, formula_base: v } }
                            : x
                        )
                      );
                    }}
                    className="mt-1 w-full rounded border border-slate-300 bg-slate-50 px-2 py-1 font-mono"
                  />
                </label>
              </aside>
            )}
          </div>
        )}

        {pestana === "finanzas" && (
          <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Caja Proyectada</p>
                <p className="mt-1 font-mono text-xl font-bold">{fmtMoney(totales.cajaProyectada)}</p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Presupuesto Restante</p>
                <p className="mt-1 font-mono text-xl font-bold">
                  {fmtMoney(totales.presupuestoRestante)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 p-4">
                <p className="text-xs text-slate-500">Pendiente por Pagar</p>
                <p className="mt-1 font-mono text-xl font-bold text-emerald-700">
                  {fmtMoney(totales.pendiente)}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="flex items-center gap-3">
                <select
                  value={formatoBanco}
                  onChange={(e) => setFormatoBanco(e.target.value as any)}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                >
                  <option value="csv">CSV (;)</option>
                  <option value="txt">TXT (|)</option>
                </select>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={soloPendientes}
                    onChange={(e) => setSoloPendientes(e.target.checked)}
                  />
                  Solo pendientes
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleDescargar}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white"
                >
                  Descargar Archivo
                </button>
                <button
                  type="button"
                  onClick={handleMarcarPagados}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold"
                >
                  Marcar Pagados
                </button>
              </div>
            </div>

            <pre className="max-h-48 overflow-auto rounded-xl bg-slate-950 p-3 font-mono text-xs text-slate-100">
              {archivoBanco.contenido}
            </pre>
          </div>
        )}

        {pestana === "contador" && (
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-base font-bold">Asiento Contable · {periodo}</h2>
                <p className="text-xs text-slate-500">{asiento.glosa}</p>
              </div>
              <span
                className={`rounded-full px-3 py-1 text-xs font-semibold ${
                  asiento.cuadrado ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                }`}
              >
                {asiento.cuadrado ? "Cuadrado (Debe = Haber)" : "Descuadrado"}
              </span>
            </div>

            {(erroresCalculo.length > 0 || asiento.errores.length > 0) && (
              <ul className="mt-3 space-y-1 rounded-lg bg-rose-50 p-3 text-xs text-rose-800">
                {[...erroresCalculo, ...asiento.errores].map((m, i) => (
                  <li key={i}>• {m}</li>
                ))}
              </ul>
            )}
            {asiento.ajuste_redondeo !== 0 && (
              <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">
                Se ajustaron {fmtMoney(Math.abs(asiento.ajuste_redondeo))} en la línea de banco por redondeo de
                centavos.
              </p>
            )}
            {onGuardarPeriodo && (
              <button
                type="button"
                disabled={guardando || erroresCalculo.length > 0 || !asiento.cuadrado}
                onClick={handleGuardarPeriodo}
                className="mt-3 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                {guardando ? "Guardando..." : `Guardar período ${periodo}`}
              </button>
            )}

            <div className="mt-4 overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2 pr-3">Código</th>
                    <th className="py-2 px-3">Cuenta</th>
                    <th className="py-2 px-3 text-right">Debe</th>
                    <th className="py-2 pl-3 text-right">Haber</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {asiento.lineas.map((l, i) => (
                    <tr key={`${l.cuenta_codigo}-${i}`}>
                      <td className="py-2 pr-3 font-mono text-xs">{l.cuenta_codigo}</td>
                      <td className="py-2 px-3">{l.cuenta_nombre}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">
                        {l.debe > 0 ? fmtMoney(l.debe) : "—"}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono tabular-nums">
                        {l.haber > 0 ? fmtMoney(l.haber) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                    <td colSpan={2} className="py-2.5 px-3 text-right text-xs uppercase">
                      Totales
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {fmtMoney(asiento.total_debe)}
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono tabular-nums">
                      {fmtMoney(asiento.total_haber)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
