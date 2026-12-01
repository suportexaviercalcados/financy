import { describe, it, expect } from 'vitest'
import { granularidade, intervaloDaBarra, lucroBruto, periodoAnterior, ticketMedio } from './vendasPainel'

describe('painel de vendas', () => {
  it('compara mês cheio com o mês anterior e intervalo solto com os mesmos dias antes', () => {
    expect(periodoAnterior('2026-11-01', '2026-11-30')).toEqual({ inicio: '2026-10-01', fim: '2026-10-31' })
    expect(periodoAnterior('2026-03-01', '2026-03-31')).toEqual({ inicio: '2026-02-01', fim: '2026-02-28' })
    expect(periodoAnterior('2026-10-01', '2026-12-31')).toEqual({ inicio: '2026-07-01', fim: '2026-09-30' })   // trimestre
    expect(periodoAnterior('2026-11-10', '2026-11-16')).toEqual({ inicio: '2026-11-03', fim: '2026-11-09' })   // 7 dias
    expect(periodoAnterior('2026-11-30', '2026-11-30')).toEqual({ inicio: '2026-11-29', fim: '2026-11-29' })
  })
  it('escolhe o tamanho da barra e o intervalo dela dentro do período', () => {
    expect([granularidade('2026-11-01', '2026-11-30'), granularidade('2026-01-01', '2026-06-30'), granularidade('2025-01-01', '2026-12-31')]).toEqual(['day', 'week', 'month'])
    const p = { inicio: '2026-01-01', fim: '2026-06-30' }
    expect(intervaloDaBarra('2025-12-29', 'week', p)).toEqual({ de: '2026-01-01', ate: '2026-01-04' })   // semana que começa antes do período
    expect(intervaloDaBarra('2026-06-29', 'week', p)).toEqual({ de: '2026-06-29', ate: '2026-06-30' })
    expect(intervaloDaBarra('2026-02-01', 'month', p)).toEqual({ de: '2026-02-01', ate: '2026-02-28' })
    expect(intervaloDaBarra('2026-03-05', 'day', p)).toEqual({ de: '2026-03-05', ate: '2026-03-05' })
  })
  it('lucro bruto e ticket médio', () => {
    expect(lucroBruto({ n: 3, total: 1000, cmv: 400.1, custos: 99.9, cmv_incompleto: 0 })).toBe(500)
    expect(ticketMedio({ n: 4, total: 1000, cmv: 0, custos: 0, cmv_incompleto: 0 })).toBe(250)
    expect(ticketMedio({ n: 0, total: 0, cmv: 0, custos: 0, cmv_incompleto: 0 })).toBeNull()
  })
})
