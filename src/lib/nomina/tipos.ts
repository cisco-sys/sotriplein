import type { EntradaCalculoColaborador, ModeloConfig, RubroNegocio } from "./calcularRol";

export interface ColaboradorNominaItem {
  id: string;
  rubro: RubroNegocio;
  identificacion: string;
  nombre_completo: string;
  centro_costo_nombre?: string | null;
  banco_nombre?: string | null;
  cuenta_bancaria?: string | null;
  modelo: ModeloConfig & {
    id: string;
    nombre: string;
    cuenta_gasto_codigo: string;
    cuenta_gasto_nombre: string;
  };
  entrada: EntradaCalculoColaborador;
  estado_pago: "pendiente" | "pagado";
}
