export interface RolPagoRegistro {
  id: string;
  colaborador_id: string;
  colaborador_nombre: string;
  identificacion: string;
  centro_costo_nombre?: string | null;
  banco_nombre?: string | null;
  cuenta_bancaria?: string | null;
  periodo: string;
  tipo_pago: "dependencia" | "servicios";
  cuenta_gasto_codigo: string;
  cuenta_gasto_nombre: string;
  ingresos_gravables: number;
  ingresos_no_gravables: number;
  aporte_iess_personal: number;
  aporte_iess_patronal: number;
  decimo_tercero: number;
  decimo_cuarto: number;
  fondo_reserva: number;
  retencion_ir?: number;
  anticipos?: number;
  prestamos_iess?: number;
  otros_descuentos?: number;
  total_egresos: number;
  liquido_a_pagar: number;
  estado_pago: "pendiente" | "pagado";
}

export interface LineaAsientoContable {
  cuenta_codigo: string;
  cuenta_nombre: string;
  debe: number;
  haber: number;
  referencia?: string;
}

export interface AsientoContableGenerado {
  periodo: string;
  glosa: string;
  total_debe: number;
  total_haber: number;
  cuadrado: boolean;
  /** Centavos que se movieron a la línea de banco para cuadrar por redondeo (|x| ≤ 0.05). 0 si no hubo. */
  ajuste_redondeo: number;
  /** Roles inconsistentes (egresos o líquido que no cuadran con sus componentes). Si hay, cuadrado = false. */
  errores: string[];
  lineas: LineaAsientoContable[];
}

export interface PlanCuentasNomina {
  aporte_patronal_debe: { codigo: string; nombre: string };
  provisiones_debe: { codigo: string; nombre: string };
  iess_por_pagar_haber: { codigo: string; nombre: string };
  retencion_ir_haber: { codigo: string; nombre: string };
  anticipos_cobrar_haber: { codigo: string; nombre: string };
  provisiones_por_pagar_haber: { codigo: string; nombre: string };
  banco_haber: { codigo: string; nombre: string };
}

export const PLAN_CUENTAS_DEFAULT: PlanCuentasNomina = {
  aporte_patronal_debe: { codigo: "510105", nombre: "Aporte Patronal IESS" },
  provisiones_debe: { codigo: "510110", nombre: "Provisiones Beneficios Sociales" },
  iess_por_pagar_haber: { codigo: "210301", nombre: "Aportes y Préstamos IESS por Pagar" },
  retencion_ir_haber: { codigo: "210302", nombre: "Retenciones en la Fuente IR por Pagar" },
  anticipos_cobrar_haber: { codigo: "110205", nombre: "Anticipos y Descuentos a Colaboradores" },
  provisiones_por_pagar_haber: { codigo: "210401", nombre: "Beneficios Sociales por Pagar" },
  banco_haber: { codigo: "110102", nombre: "Bancos - Cuenta Nómina" },
};

const round2 = (n: number): number =>
  Math.round((n + Number.EPSILON) * 100) / 100;

export function construirAsientoContable(
  periodo: string,
  roles: RolPagoRegistro[],
  plan: PlanCuentasNomina = PLAN_CUENTAS_DEFAULT
): AsientoContableGenerado {
  const errores: string[] = [];
  const gastosPorCuenta = new Map<
    string,
    { codigo: string; nombre: string; monto: number }
  >();

  let totalAportePatronal = 0;
  let totalProvisiones = 0;
  let totalIessPorPagar = 0;
  let totalRetencionIr = 0;
  let totalAnticiposYOtros = 0;
  let totalBanco = 0;

  for (const rol of roles) {
    const gastoRol = round2(rol.ingresos_gravables + rol.ingresos_no_gravables);
    const actualGasto = gastosPorCuenta.get(rol.cuenta_gasto_codigo);
    if (actualGasto) {
      actualGasto.monto = round2(actualGasto.monto + gastoRol);
    } else {
      gastosPorCuenta.set(rol.cuenta_gasto_codigo, {
        codigo: rol.cuenta_gasto_codigo,
        nombre: rol.cuenta_gasto_nombre,
        monto: gastoRol,
      });
    }

    const provisionRol = round2(
      rol.decimo_tercero + rol.decimo_cuarto + rol.fondo_reserva
    );
    totalAportePatronal = round2(
      totalAportePatronal + rol.aporte_iess_patronal
    );
    totalProvisiones = round2(totalProvisiones + provisionRol);

    const prestamosIess = rol.prestamos_iess ?? 0;
    const retencionIr = rol.retencion_ir ?? 0;
    const anticipos = rol.anticipos ?? 0;
    const otrosDesc = rol.otros_descuentos ?? 0;

    // Cada rol debe ser coherente consigo mismo; si no, se informa en vez de "adivinar" el reparto.
    const egresosEsperados = round2(
      rol.aporte_iess_personal + retencionIr + anticipos + prestamosIess + otrosDesc,
    );
    if (Math.abs(egresosEsperados - rol.total_egresos) > 0.01) {
      errores.push(
        `${rol.identificacion} - ${rol.colaborador_nombre}: los egresos (${rol.total_egresos.toFixed(2)}) no coinciden con sus componentes (${egresosEsperados.toFixed(2)})`,
      );
    }
    const liquidoEsperado = round2(gastoRol - rol.total_egresos);
    if (Math.abs(liquidoEsperado - rol.liquido_a_pagar) > 0.02) {
      errores.push(
        `${rol.identificacion} - ${rol.colaborador_nombre}: el líquido (${rol.liquido_a_pagar.toFixed(2)}) no coincide con ingresos - egresos (${liquidoEsperado.toFixed(2)})`,
      );
    }

    if (rol.liquido_a_pagar < 0) {
      errores.push(
        `${rol.identificacion} - ${rol.colaborador_nombre}: los descuentos superan los ingresos (líquido ${rol.liquido_a_pagar.toFixed(2)}). Reduce anticipos/descuentos o regístralo como cuenta por cobrar antes de contabilizar`,
      );
    }

    totalIessPorPagar = round2(
      totalIessPorPagar + rol.aporte_iess_personal + rol.aporte_iess_patronal + prestamosIess,
    );
    totalRetencionIr = round2(totalRetencionIr + retencionIr);
    totalAnticiposYOtros = round2(totalAnticiposYOtros + anticipos + otrosDesc);

    totalBanco = round2(totalBanco + rol.liquido_a_pagar);
  }

  const lineas: LineaAsientoContable[] = [];

  for (const g of gastosPorCuenta.values()) {
    if (g.monto > 0) {
      lineas.push({
        cuenta_codigo: g.codigo,
        cuenta_nombre: g.nombre,
        debe: g.monto,
        haber: 0,
        referencia: `Liquidación ${periodo}`,
      });
    }
  }

  if (totalAportePatronal > 0) {
    lineas.push({
      cuenta_codigo: plan.aporte_patronal_debe.codigo,
      cuenta_nombre: plan.aporte_patronal_debe.nombre,
      debe: totalAportePatronal,
      haber: 0,
      referencia: `Aporte patronal ${periodo}`,
    });
  }

  if (totalProvisiones > 0) {
    lineas.push({
      cuenta_codigo: plan.provisiones_debe.codigo,
      cuenta_nombre: plan.provisiones_debe.nombre,
      debe: totalProvisiones,
      haber: 0,
      referencia: `Provisiones ${periodo}`,
    });
  }

  if (totalIessPorPagar > 0) {
    lineas.push({
      cuenta_codigo: plan.iess_por_pagar_haber.codigo,
      cuenta_nombre: plan.iess_por_pagar_haber.nombre,
      debe: 0,
      haber: totalIessPorPagar,
      referencia: `IESS por pagar ${periodo}`,
    });
  }

  if (totalRetencionIr > 0) {
    lineas.push({
      cuenta_codigo: plan.retencion_ir_haber.codigo,
      cuenta_nombre: plan.retencion_ir_haber.nombre,
      debe: 0,
      haber: totalRetencionIr,
      referencia: `Retención IR ${periodo}`,
    });
  }

  if (totalAnticiposYOtros > 0) {
    lineas.push({
      cuenta_codigo: plan.anticipos_cobrar_haber.codigo,
      cuenta_nombre: plan.anticipos_cobrar_haber.nombre,
      debe: 0,
      haber: totalAnticiposYOtros,
      referencia: `Anticipos/descuentos ${periodo}`,
    });
  }

  if (totalProvisiones > 0) {
    lineas.push({
      cuenta_codigo: plan.provisiones_por_pagar_haber.codigo,
      cuenta_nombre: plan.provisiones_por_pagar_haber.nombre,
      debe: 0,
      haber: totalProvisiones,
      referencia: `Pasivo beneficios ${periodo}`,
    });
  }

  if (totalBanco > 0) {
    lineas.push({
      cuenta_codigo: plan.banco_haber.codigo,
      cuenta_nombre: plan.banco_haber.nombre,
      debe: 0,
      haber: totalBanco,
      referencia: `Pago neto ${periodo}`,
    });
  }

  let totalDebe = round2(lineas.reduce((acc, l) => acc + l.debe, 0));
  let totalHaber = round2(lineas.reduce((acc, l) => acc + l.haber, 0));
  const diferencia = round2(totalDebe - totalHaber);
  let ajusteRedondeo = 0;

  if (Math.abs(diferencia) > 0 && Math.abs(diferencia) <= 0.05 && lineas.length > 0) {
    const ultimaLineaBanco = [...lineas].reverse().find((l) => l.haber > 0);
    if (ultimaLineaBanco) {
      ultimaLineaBanco.haber = round2(ultimaLineaBanco.haber + diferencia);
      ajusteRedondeo = diferencia;
    }
    totalDebe = round2(lineas.reduce((acc, l) => acc + l.debe, 0));
    totalHaber = round2(lineas.reduce((acc, l) => acc + l.haber, 0));
  }

  return {
    periodo,
    glosa: `Asiento automático de pagos y beneficios - Período ${periodo}`,
    total_debe: totalDebe,
    total_haber: totalHaber,
    cuadrado: errores.length === 0 && round2(totalDebe - totalHaber) === 0,
    ajuste_redondeo: ajusteRedondeo,
    errores,
    lineas,
  };
}

export interface OpcionesExportacionBanco {
  formato?: "csv" | "txt";
  separador?: ";" | "," | "|";
  soloPendientes?: boolean;
  referenciaLote?: string;
}

export function exportarArchivoPagoBancario(
  periodo: string,
  roles: RolPagoRegistro[],
  opciones: OpcionesExportacionBanco = {}
) {
  const formato = opciones.formato ?? "csv";
  const sep = opciones.separador ?? (formato === "csv" ? ";" : "|");
  const soloPendientes = opciones.soloPendientes ?? true;
  const referencia = opciones.referenciaLote ?? `PAG-${periodo}`;

  const excluidosSinCuenta: string[] = [];
  const filasValidas: string[] = [];
  let montoTotal = 0;

  const candidatos = roles.filter((r) =>
    soloPendientes ? r.estado_pago === "pendiente" : true
  );

  for (const rol of candidatos) {
    const cuenta = (rol.cuenta_bancaria ?? "").trim();
    const banco = (rol.banco_nombre ?? "").trim();
    if (!cuenta || !banco || rol.liquido_a_pagar <= 0) {
      excluidosSinCuenta.push(`${rol.identificacion} - ${rol.colaborador_nombre}`);
      continue;
    }

    const monto = round2(rol.liquido_a_pagar);
    montoTotal = round2(montoTotal + monto);

    filasValidas.push(
      [
        rol.identificacion.trim(),
        rol.colaborador_nombre.trim().replace(/[\r\n]+/g, " "),
        banco,
        cuenta,
        monto.toFixed(2),
        referencia,
        periodo,
      ].join(sep)
    );
  }

  const encabezado = [
    "IDENTIFICACION",
    "BENEFICIARIO",
    "BANCO",
    "CUENTA_BANCARIA",
    "VALOR_A_PAGAR",
    "REFERENCIA",
    "PERIODO",
  ].join(sep);

  const pie = `TOTAL_REGISTROS${sep}${filasValidas.length}${sep}MONTO_TOTAL${sep}${montoTotal.toFixed(2)}`;
  const contenido = [encabezado, ...filasValidas, pie].join("\n");
  const extension = formato === "txt" ? "txt" : "csv";
  const mimeType =
    formato === "txt" ? "text/plain;charset=utf-8" : "text/csv;charset=utf-8";

  return {
    filename: `pago_colaboradores_${periodo}.${extension}`,
    mimeType,
    contenido,
    total_registros: filasValidas.length,
    monto_total: montoTotal,
    excluidos_sin_cuenta: excluidosSinCuenta,
  };
}
