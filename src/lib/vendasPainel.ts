// Painel de decisão da tela de Vendas (dados de fn_painel_vendas).
import { diffDias, fimMes, inicioMes, somaDias, somaMeses } from './format'

export interface ResumoVendas { n: number; total: number; cmv: number; custos: number; cmv_incompleto: number }
export interface ItemRanking { id: string | null; nome: string; qtd: number; valor: number; externos?: string[] | null }
export interface PainelVendasDados {
  atual: ResumoVendas; anterior: ResumoVendas; canceladas: { n: number; total: number }
  serie: { ini: string; n: number; total: number }[]
  vendedores: ItemRanking[]; canais: ItemRanking[]; formas: ItemRanking[]; produtos: ItemRanking[]
}
export type Granularidade = 'day' | 'week' | 'month'

/** Período de comparação: meses cheios comparam com os meses anteriores; qualquer outro intervalo, com o mesmo número de dias antes. */
export function periodoAnterior(ini: string, fim: string): { inicio: string; fim: string } {
  const antFim = somaDias(ini, -1)
  if (ini === inicioMes(ini) && fim === fimMes(fim)) {
    const meses = (Number(fim.slice(0, 4)) - Number(ini.slice(0, 4))) * 12 + Number(fim.slice(5, 7)) - Number(ini.slice(5, 7)) + 1
    return { inicio: somaMeses(ini, -meses), fim: antFim }
  }
  return { inicio: somaDias(ini, -(diffDias(ini, fim) + 1)), fim: antFim }
}

/** Tamanho de cada barra do gráfico: por dia até dois meses, por semana até um ano, depois por mês. */
export const granularidade = (ini: string, fim: string): Granularidade => {
  const dias = diffDias(ini, fim) + 1
  return dias <= 62 ? 'day' : dias <= 370 ? 'week' : 'month'
}

/** Intervalo de datas de uma barra, cortado para caber no período escolhido. */
export function intervaloDaBarra(ini: string, gran: Granularidade, periodo: { inicio: string; fim: string }): { de: string; ate: string } {
  const fim = gran === 'day' ? ini : gran === 'week' ? somaDias(ini, 6) : fimMes(ini)
  return { de: ini < periodo.inicio ? periodo.inicio : ini, ate: fim > periodo.fim ? periodo.fim : fim }
}

/** Lucro bruto: faturamento menos custo da mercadoria, taxas, comissões e frete pago. */
export const lucroBruto = (r: ResumoVendas) => Math.round((Number(r.total) - Number(r.cmv) - Number(r.custos)) * 100) / 100
export const ticketMedio = (r: ResumoVendas) => (Number(r.n) > 0 ? Number(r.total) / Number(r.n) : null)
