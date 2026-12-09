import test from "node:test";
import assert from "node:assert/strict";
import { evaluarFormulaSegura, FormulaError, validarFormula } from "../src/lib/nomina/formula";
import {
  calcularRolColaborador,
  round2,
  VARIABLES_FORMULA,
  type EntradaCalculoColaborador,
  type ModeloConfig,
  type ParametrosAnuales,
} from "../src/lib/nomina/calcularRol";
import {
  construirAsientoContable,
  exportarArchivoPagoBancario,
  type RolPagoRegistro,
} from "../src/lib/nomina/finanzasYContabilidad";

const P: ParametrosAnuales = {
  anio: 2026, sbu: 482, pct_iess_personal: 0.0945, pct_iess_patronal: 0.1115, pct_fondo_reserva: 0.083333,
};
const base = (o: Partial<EntradaCalculoColaborador> = {}): EntradaCalculoColaborador => ({
  sueldo_base: 0, valor_hora: 0, dias_trabajados: 30, horas_dictadas: 0,
  horas_suplementarias: 0, horas_extraordinarias: 0, bonos: 0, anticipos: 0,
  prestamos_iess: 0, retencion_ir: 0, otros_descuentos: 0, ...o,
});
const M = (formula: string, o: Partial<ModeloConfig> = {}): ModeloConfig => ({
  codigo: "T", tipo_pago: "dependencia", formula_base: formula, aplica_iess: true, aplica_beneficios: true, ...o,
});

test("fórmulas: aritmética y precedencia", () => {
  assert.equal(evaluarFormulaSegura("(sueldo_base / 30) * dias_trabajados", { sueldo_base: 900, dias_trabajados: 20 }), 600);
  assert.equal(evaluarFormulaSegura("2 + 3 * 4", {}), 14);
  assert.equal(evaluarFormulaSegura("-(2 + 3) * 2", {}), -10);
  assert.equal(evaluarFormulaSegura("min(10, 3 + 4)", {}), 7);
  assert.equal(evaluarFormulaSegura("produccion_cobrada * (pct_comision / 100)", { produccion_cobrada: 2000, pct_comision: 35 }), 700);
});

test("fórmulas: rechaza todo lo que no sea aritmética", () => {
  const malas = [
    "process.exit(1)", "constructor", "sueldo_base.constructor", "(1)(2)", "1; 2", "alert(1)",
    "fetch(1)", "this", "a ? 1 : 2", "`x`", "'x'", "1 +", "(1 + 2", "1 2", "desconocida * 2", "1 / 0", "", "   ",
    "__proto__", "toString()",
  ];
  for (const f of malas) {
    assert.throws(() => evaluarFormulaSegura(f, { sueldo_base: 1 }), FormulaError, `debía rechazar: ${f}`);
  }
});

test("fórmulas: variable desconocida no paga 0 en silencio", () => {
  assert.throws(() => calcularRolColaborador(P, M("sueldo_basee / 30"), base({ sueldo_base: 900 })), FormulaError);
  assert.equal(validarFormula("sueldo_base * 2", [...VARIABLES_FORMULA]), null);
  assert.match(validarFormula("sueldo_x * 2", [...VARIABLES_FORMULA]) ?? "", /Variable desconocida/);
});

test("rol dependencia: caso de referencia con $1000 mensuales", () => {
  const r = calcularRolColaborador(P, M("(sueldo_base / 30) * dias_trabajados"), base({ sueldo_base: 1000 }));
  assert.equal(r.ingresos_gravables, 1000);
  assert.equal(r.aporte_iess_personal, 94.5);
  assert.equal(r.aporte_iess_patronal, 111.5);
  assert.equal(r.decimo_tercero, 83.33);
  assert.equal(r.decimo_cuarto, 40.17);
  assert.equal(r.fondo_reserva, 83.33);
  assert.equal(r.liquido_a_pagar, 905.5);
});

test("fondo de reserva: no se paga con menos de 12 meses", () => {
  const nuevo = calcularRolColaborador(P, M("sueldo_base"), base({ sueldo_base: 1000, meses_antiguedad: 5 }));
  const viejo = calcularRolColaborador(P, M("sueldo_base"), base({ sueldo_base: 1000, meses_antiguedad: 14 }));
  assert.equal(nuevo.fondo_reserva, 0);
  assert.equal(viejo.fondo_reserva, 83.33);
});

test("servicios/honorarios: sin IESS ni beneficios", () => {
  const r = calcularRolColaborador(P, M("produccion_cobrada * (pct_comision / 100)", { tipo_pago: "servicios", aplica_iess: false, aplica_beneficios: false }),
    base({ produccion_cobrada: 2000, pct_comision: 35, retencion_ir: 70 }));
  assert.equal(r.ingresos_gravables, 700);
  assert.equal(r.aporte_iess_personal, 0);
  assert.equal(r.liquido_a_pagar, 630);
});

// --- propiedad: el asiento SIEMPRE cuadra -----------------------------------------------------
function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

test("asiento contable: Debe = Haber en 3000 períodos aleatorios (o error explícito)", () => {
  const rnd = rng(20261207);
  const money = (max: number) => round2(rnd() * max);
  let conAjuste = 0;
  let conNegativo = 0;
  for (let n = 0; n < 3000; n++) {
    const roles: RolPagoRegistro[] = [];
    const cuantos = 1 + Math.floor(rnd() * 12);
    for (let i = 0; i < cuantos; i++) {
      const servicios = rnd() < 0.3;
      const modelo = M("sueldo_base + produccion_cobrada * (pct_comision / 100)", {
        tipo_pago: servicios ? "servicios" : "dependencia", aplica_iess: !servicios, aplica_beneficios: !servicios && rnd() < 0.8,
      });
      const inp = base({
        sueldo_base: money(3000), pct_comision: money(40), produccion_cobrada: money(8000), dias_trabajados: 1 + Math.floor(rnd() * 30),
        horas_suplementarias: Math.floor(rnd() * 20), horas_extraordinarias: Math.floor(rnd() * 10),
        bonos: money(300), anticipos: money(200), prestamos_iess: money(100), retencion_ir: money(150), otros_descuentos: money(80),
        meses_antiguedad: Math.floor(rnd() * 30),
      });
      const c = calcularRolColaborador(P, modelo, inp);
      roles.push({
        id: `r${i}`, colaborador_id: `c${i}`, colaborador_nombre: `Colab ${i}`, identificacion: `${1000000000 + i}`,
        periodo: "2026-12", tipo_pago: modelo.tipo_pago,
        cuenta_gasto_codigo: ["510101", "520101", "530101"][i % 3], cuenta_gasto_nombre: "Gasto",
        ...c, estado_pago: "pendiente",
      });
    }
    const a = construirAsientoContable("2026-12", roles);
    if (roles.some((r) => r.liquido_a_pagar < 0)) {
      // descuentos > ingresos: nunca se contabiliza en silencio, se marca como error
      conNegativo++;
      assert.equal(a.cuadrado, false);
      assert.ok(a.errores.some((e) => e.includes("superan los ingresos")), `período ${n}: líquido negativo sin avisar`);
      continue;
    }
    assert.equal(a.cuadrado, true, `período ${n} no cuadra: debe=${a.total_debe} haber=${a.total_haber}`);
    assert.equal(round2(a.total_debe - a.total_haber), 0);
    if (a.ajuste_redondeo !== 0) conAjuste++;
    assert.ok(Math.abs(a.ajuste_redondeo) <= 0.05);
  }
  // Informativo: cuántos períodos necesitaron el ajuste por centavos
  console.log(`  períodos con ajuste de redondeo: ${conAjuste} de 3000; con líquido negativo (marcados): ${conNegativo}`);
});

test("asiento contable: el ajuste de redondeo se informa y nunca excede 5 centavos", () => {
  const rol: RolPagoRegistro = {
    id: "x", colaborador_id: "x", colaborador_nombre: "X", identificacion: "1", periodo: "2026-12", tipo_pago: "dependencia",
    cuenta_gasto_codigo: "510101", cuenta_gasto_nombre: "Gasto", ingresos_gravables: 100, ingresos_no_gravables: 0,
    aporte_iess_personal: 9.45, aporte_iess_patronal: 11.15, decimo_tercero: 0, decimo_cuarto: 0, fondo_reserva: 0,
    total_egresos: 9.45, liquido_a_pagar: 90.56, // 1 centavo de más a propósito
    estado_pago: "pendiente",
  };
  const a = construirAsientoContable("2026-12", [rol]);
  assert.equal(a.cuadrado, true);
  assert.equal(a.ajuste_redondeo, -0.01);
  const roto = construirAsientoContable("2026-12", [{ ...rol, liquido_a_pagar: 50 }]);
  assert.equal(roto.cuadrado, false, "un descuadre grande NO debe taparse");
});

test("archivo bancario: excluye sin cuenta y suma el total", () => {
  const mk = (id: string, cuenta: string | null, monto: number): RolPagoRegistro => ({
    id, colaborador_id: id, colaborador_nombre: `N ${id}`, identificacion: id, periodo: "2026-12", tipo_pago: "dependencia",
    cuenta_gasto_codigo: "1", cuenta_gasto_nombre: "g", banco_nombre: cuenta ? "Banco" : null, cuenta_bancaria: cuenta,
    ingresos_gravables: monto, ingresos_no_gravables: 0, aporte_iess_personal: 0, aporte_iess_patronal: 0, decimo_tercero: 0,
    decimo_cuarto: 0, fondo_reserva: 0, total_egresos: 0, liquido_a_pagar: monto, estado_pago: "pendiente",
  });
  const f = exportarArchivoPagoBancario("2026-12", [mk("1", "123", 100.1), mk("2", "456", 200.2), mk("3", null, 50)]);
  assert.equal(f.total_registros, 2);
  assert.equal(f.monto_total, 300.3);
  assert.deepEqual(f.excluidos_sin_cuenta, ["3 - N 3"]);
});

test("regresión: un honorario con préstamo IESS cargado por error ya no descuadra el asiento", () => {
  // En el paquete original el cálculo ignoraba el préstamo en servicios pero el asiento lo sumaba al IESS por pagar.
  const modelo = M("sueldo_base", { tipo_pago: "servicios", aplica_iess: false, aplica_beneficios: false });
  const c = calcularRolColaborador(P, modelo, base({ sueldo_base: 800, prestamos_iess: 120, retencion_ir: 20 }));
  assert.equal(c.prestamos_iess, 0);
  const rol: RolPagoRegistro = {
    id: "s", colaborador_id: "s", colaborador_nombre: "S", identificacion: "9", periodo: "2026-12", tipo_pago: "servicios",
    cuenta_gasto_codigo: "530103", cuenta_gasto_nombre: "Subcontratos", ...c, estado_pago: "pendiente",
  };
  const a = construirAsientoContable("2026-12", [rol]);
  assert.equal(a.cuadrado, true);
  assert.deepEqual(a.errores, []);
  // y si alguien arma el rol a mano con el dato inconsistente, se avisa en vez de taparlo
  const mal = construirAsientoContable("2026-12", [{ ...rol, prestamos_iess: 120 }]);
  assert.equal(mal.cuadrado, false);
  assert.ok(mal.errores.length > 0);
});
