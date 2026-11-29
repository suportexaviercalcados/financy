import { describe, it, expect } from 'vitest'
import { caixaApos, cobertura, type Semana } from './contasPainel'

const sem = (valores: number[]): Semana[] => valores.map((valor, i) => ({ valor, qtd: 1, ini: `2026-12-${String(1 + i * 7).padStart(2, '0')}`, fim: `2026-12-${String(7 + i * 7).padStart(2, '0')}` }))

describe('painel de contas: caixa x a pagar', () => {
  it('desconta o atrasado e acumula semana a semana', () => {
    expect(caixaApos(1000, 300, sem([200, 600, 0]))).toEqual({ atrasado: 700, semanas: [500, -100, -100] })
    expect(caixaApos(0.3, 0.1, sem([0.2])).semanas).toEqual([0])   // sem resto de ponto flutuante
  })
  it('diz até onde o caixa cobre', () => {
    expect(cobertura(100, 300, sem([50]))).toEqual({ ok: false, texto: expect.stringContaining('quitar o atrasado') })
    expect(cobertura(1000, 300, sem([800, 10])).texto).toContain('fechar esta semana')
    expect(cobertura(1000, 300, sem([200, 600, 10])).texto).toBe('Cobre até 07/12/2026; falta a partir de 08/12/2026')
    expect(cobertura(1000, 300, sem([200, 100]))).toEqual({ ok: true, texto: 'Cobre tudo até 14/12/2026' })
  })
})
