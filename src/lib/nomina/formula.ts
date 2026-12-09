/**
 * Evaluador aritmético SEGURO para las fórmulas guardadas en modelos_contratacion.formula_base.
 *
 * Reemplaza al `new Function(...)` del paquete original: esas fórmulas viven en la base de datos y
 * las edita un usuario; ejecutarlas como código JavaScript en el navegador de quien las abre es
 * una puerta a ejecución de código. Aquí solo se aceptan números, variables de una lista blanca,
 * + - * / , paréntesis y min()/max(). Todo lo demás lanza FormulaError.
 * Una variable desconocida NO vale 0: lanza error, para no pagar 0 por una fórmula mal escrita.
 */
export class FormulaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FormulaError";
  }
}

type Token =
  | { t: "num"; v: number }
  | { t: "id"; v: string }
  | { t: "op"; v: "+" | "-" | "*" | "/" | "(" | ")" | "," };

function tokenizar(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) {
      i++;
    } else if (/[0-9.]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      const raw = src.slice(i, j);
      if (!/^\d+(\.\d+)?$|^\.\d+$/.test(raw)) throw new FormulaError(`Número inválido: "${raw}"`);
      out.push({ t: "num", v: Number(raw) });
      i = j;
    } else if (/[A-Za-z_]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ t: "id", v: src.slice(i, j) });
      i = j;
    } else if ("+-*/(),".includes(c)) {
      out.push({ t: "op", v: c as "+" | "-" | "*" | "/" | "(" | ")" | "," });
      i++;
    } else {
      throw new FormulaError(`Carácter no permitido: "${c}"`);
    }
  }
  return out;
}

const FUNCIONES: Record<string, (...a: number[]) => number> = {
  min: (...a) => Math.min(...a),
  max: (...a) => Math.max(...a),
};

export function evaluarFormulaSegura(formula: string, vars: Record<string, number>): number {
  const toks = tokenizar(formula);
  if (toks.length === 0) throw new FormulaError("La fórmula está vacía");
  let pos = 0;
  const peek = () => toks[pos];
  const isOp = (v: string) => peek()?.t === "op" && (peek() as { v: string }).v === v;

  function expr(): number {
    let v = term();
    while (isOp("+") || isOp("-")) {
      const op = (toks[pos++] as { v: string }).v;
      const r = term();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  }
  function term(): number {
    let v = unary();
    while (isOp("*") || isOp("/")) {
      const op = (toks[pos++] as { v: string }).v;
      const r = unary();
      if (op === "/" && r === 0) throw new FormulaError("División para cero");
      v = op === "*" ? v * r : v / r;
    }
    return v;
  }
  function unary(): number {
    if (isOp("-")) {
      pos++;
      return -unary();
    }
    if (isOp("+")) {
      pos++;
      return unary();
    }
    return primary();
  }
  function primary(): number {
    const tk = toks[pos++];
    if (!tk) throw new FormulaError("La fórmula termina de forma inesperada");
    if (tk.t === "num") return tk.v;
    if (tk.t === "id") {
      if (isOp("(")) {
        const fn = Object.prototype.hasOwnProperty.call(FUNCIONES, tk.v) ? FUNCIONES[tk.v] : null;
        if (!fn) throw new FormulaError(`Función no permitida: ${tk.v}`);
        pos++; // (
        const args: number[] = [expr()];
        while (isOp(",")) {
          pos++;
          args.push(expr());
        }
        if (!isOp(")")) throw new FormulaError("Falta cerrar paréntesis");
        pos++;
        return fn(...args);
      }
      if (!Object.prototype.hasOwnProperty.call(vars, tk.v)) {
        throw new FormulaError(`Variable desconocida: ${tk.v}`);
      }
      return vars[tk.v];
    }
    if (tk.v === "(") {
      const v = expr();
      if (!isOp(")")) throw new FormulaError("Falta cerrar paréntesis");
      pos++;
      return v;
    }
    throw new FormulaError(`Símbolo inesperado: "${tk.v}"`);
  }

  const res = expr();
  if (pos < toks.length) throw new FormulaError("Sobra texto al final de la fórmula");
  if (!Number.isFinite(res)) throw new FormulaError("El resultado no es un número válido");
  return res;
}

/** Para validar en el formulario sin calcular un pago real. */
export function validarFormula(formula: string, variables: string[]): string | null {
  try {
    const ctx = Object.fromEntries(variables.map((v) => [v, 1]));
    evaluarFormulaSegura(formula, ctx);
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : "Fórmula inválida";
  }
}
