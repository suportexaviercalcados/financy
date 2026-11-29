// Painel de decisão de Contas a pagar / a receber (dados de fn_painel_contas).
import { brl, data } from './format'

export interface Faixa { valor: number; qtd: number }
export interface Semana extends Faixa { ini: string; fim: string }
export interface Ranking { id: string | null; nome: string; valor: number; vencido: number; qtd: number }
export interface PainelContasDados {
  aberto: Faixa; vencido: Faixa; hoje: Faixa; sete_dias: Faixa; depois: Faixa; pago: Faixa
  semanas: Semana[]; contatos: Ranking[]; categorias: Ranking[]; caixa: number | null
}

const centavos = (v: number) => Math.round(v * 100) / 100

/** Quanto sobra do caixa de hoje depois de pagar o atrasado e, acumulando, cada semana. Não considera entradas futuras. */
export function caixaApos(caixa: number, vencido: number, semanas: { valor: number }[]) {
  let s = centavos(Number(caixa) - Number(vencido))
  return { atrasado: s, semanas: semanas.map(w => (s = centavos(s - Number(w.valor)))) }
}

/** Frase do card "Saldo em caixa": até onde o dinheiro de hoje cobre as contas a pagar. */
export function cobertura(caixa: number, vencido: number, semanas: Semana[]): { ok: boolean; texto: string } {
  const a = caixaApos(caixa, vencido, semanas)
  if (a.atrasado < 0) return { ok: false, texto: `Faltam ${brl(-a.atrasado)} para quitar o atrasado` }
  const i = a.semanas.findIndex(v => v < 0)
  if (i === -1) return { ok: true, texto: semanas.length ? `Cobre tudo até ${data(semanas[semanas.length - 1].fim)}` : 'Sem contas em aberto' }
  if (i === 0) return { ok: false, texto: `Faltam ${brl(-a.semanas[0])} para fechar esta semana` }
  return { ok: false, texto: `Cobre até ${data(semanas[i - 1].fim)}; falta a partir de ${data(semanas[i].ini)}` }
}
