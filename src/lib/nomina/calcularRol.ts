import { evaluarFormulaSegura } from "./formula";

export interface ParametrosAnuales {
  anio: number;
  sbu: number;
  pct_iess_personal: number;
  pct_iess_patronal: number;
  pct_fondo_reserva: number;
}

/** Rubros de Sotriplein: personal de campo, comercial y administrativo. */
export type RubroNegocio = "tecnico" | "comercial" | "administrativo";

/** Variables que puede usar una fórmula (lista blanca). */
export const VARIABLES_FORMULA = [
  "sbu",
  "sueldo_base",
  "valor_hora",
  "pct_comision",
  "jornal_diario",
  "tarifa_unidad",
  "dias_trabajados",
  "horas_dictadas",
  "produccion_cobrada",
  "unidades_ejecutadas",
] as const;

export interface ModeloConfig {
  codigo: string;
  rubro?: RubroNegocio | "general";
  tipo_pago: "dependencia" | "servicios";
  frecuencia_pago?: "semanal" | "quincenal" | "mensual";
  formula_base: string;
  aplica_iess: boolean;
  aplica_beneficios: boolean;
}

export interface EntradaCalculoColaborador {
  sueldo_base: number;
  valor_hora: number;
  pct_comision?: number;
  jornal_diario?: number;
  tarifa_unidad?: number;
  dias_trabajados: number;
  horas_dictadas: number;
  produccion_cobrada?: number;
  unidades_ejecutadas?: number;
  horas_suplementarias: number;
  horas_extraordinarias: number;
  bonos: number;
  anticipos: number;
  prestamos_iess: number;
  retencion_ir: number;
  otros_descuentos: number;
  /**
   * Meses de antigüedad con la empresa. El fondo de reserva se paga desde el 2.º año de trabajo,
   * por eso solo se calcula con 12 meses o más. Si no se informa se asume que ya lo cumple.
   */
  meses_antiguedad?: number;
}

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export interface ResultadoRol {
  ingresos_gravables: number;
  ingresos_no_gravables: number;
  aporte_iess_personal: number;
  aporte_iess_patronal: number;
  decimo_tercero: number;
  decimo_cuarto: number;
  fondo_reserva: number;
  /** Descuentos tal como se aplicaron (en servicios/honorarios no hay préstamos IESS). */
  retencion_ir: number;
  anticipos: number;
  prestamos_iess: number;
  otros_descuentos: number;
  total_egresos: number;
  liquido_a_pagar: number;
}

/** Lanza FormulaError si la fórmula del modelo es inválida: nunca devuelve 0 en silencio. */
export function calcularRolColaborador(
  params: ParametrosAnuales,
  modelo: ModeloConfig,
  input: EntradaCalculoColaborador,
): ResultadoRol {
  const ctx: Record<string, number> = {
    sbu: params.sbu,
    sueldo_base: input.sueldo_base,
    valor_hora: input.valor_hora,
    pct_comision: input.pct_comision ?? 0,
    jornal_diario: input.jornal_diario ?? 0,
    tarifa_unidad: input.tarifa_unidad ?? 0,
    dias_trabajados: input.dias_trabajados,
    horas_dictadas: input.horas_dictadas,
    produccion_cobrada: input.produccion_cobrada ?? 0,
    unidades_ejecutadas: input.unidades_ejecutadas ?? 0,
  };

  const baseCalculada = round2(evaluarFormulaSegura(modelo.formula_base, ctx));

  if (modelo.tipo_pago === "servicios" || !modelo.aplica_iess) {
    const totalIngresos = round2(baseCalculada + input.bonos);
    const totalEgresos = round2(input.retencion_ir + input.anticipos + input.otros_descuentos);
    return {
      ingresos_gravables: totalIngresos,
      ingresos_no_gravables: 0,
      aporte_iess_personal: 0,
      aporte_iess_patronal: 0,
      decimo_tercero: 0,
      decimo_cuarto: 0,
      fondo_reserva: 0,
      retencion_ir: input.retencion_ir,
      anticipos: input.anticipos,
      prestamos_iess: 0,
      otros_descuentos: input.otros_descuentos,
      total_egresos: totalEgresos,
      liquido_a_pagar: round2(totalIngresos - totalEgresos),
    };
  }

  const referenciaHora =
    input.sueldo_base > 0
      ? input.sueldo_base / 240
      : input.jornal_diario && input.jornal_diario > 0
        ? input.jornal_diario / 8
        : input.valor_hora;

  // Recargos: suplementarias +50 %, extraordinarias +100 %.
  const valorHorasSup = round2(referenciaHora * 1.5 * input.horas_suplementarias);
  const valorHorasExt = round2(referenciaHora * 2.0 * input.horas_extraordinarias);

  const ingresosGravables = round2(baseCalculada + valorHorasSup + valorHorasExt + input.bonos);
  const ingresosNoGravables = 0;

  const aporteIessPersonal = round2(ingresosGravables * params.pct_iess_personal);
  const aporteIessPatronal = round2(ingresosGravables * params.pct_iess_patronal);

  const decimoTercero = modelo.aplica_beneficios ? round2(ingresosGravables / 12) : 0;
  const decimoCuarto = modelo.aplica_beneficios
    ? round2((params.sbu / 12) * (input.dias_trabajados / 30))
    : 0;
  const cumpleAntiguedad = (input.meses_antiguedad ?? 12) >= 12;
  const fondoReserva =
    modelo.aplica_beneficios && cumpleAntiguedad
      ? round2(ingresosGravables * params.pct_fondo_reserva)
      : 0;

  const totalEgresos = round2(
    aporteIessPersonal +
      input.retencion_ir +
      input.anticipos +
      input.prestamos_iess +
      input.otros_descuentos,
  );

  return {
    ingresos_gravables: ingresosGravables,
    ingresos_no_gravables: ingresosNoGravables,
    aporte_iess_personal: aporteIessPersonal,
    aporte_iess_patronal: aporteIessPatronal,
    decimo_tercero: decimoTercero,
    decimo_cuarto: decimoCuarto,
    fondo_reserva: fondoReserva,
    retencion_ir: input.retencion_ir,
    anticipos: input.anticipos,
    prestamos_iess: input.prestamos_iess,
    otros_descuentos: input.otros_descuentos,
    total_egresos: totalEgresos,
    liquido_a_pagar: round2(ingresosGravables + ingresosNoGravables - totalEgresos),
  };
}
