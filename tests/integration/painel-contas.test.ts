/** Painel de Contas a pagar: totais, semanas e caixa calculados no banco (fn_painel_contas). */
import { describe, it, expect } from 'vitest'
import { novaOrganizacao, novaConta, novoUsuario, ok, hoje, somaDias, n } from './helpers'

describe('fn_painel_contas', () => {
  it('soma em aberto, vencido, semanas, pago no período e caixa', async () => {
    const o = await novaOrganizacao()
    const conta = await novaConta(o, 'Banco', 1000, '2026-01-01')
    const h = hoje()
    const titulo = async (valor: number, venc: string, cat = '5.2.1') => (ok(await o.client.from('titulos').insert({
      organizacao_id: o.orgId, empresa_id: o.empresaId, tipo: 'pagar', descricao: 'Conta', categoria_id: o.catCodigo(cat),
      valor, data_vencimento: venc, data_competencia: venc }).select('id').single()) as { id: string }).id
    await titulo(300, somaDias(h, -10))               // vencido
    await titulo(200, h, '5.2.2')                     // vence hoje
    await titulo(150, somaDias(h, 14))                // daqui a duas semanas
    await titulo(50, somaDias(h, 120))                // depois das 8 semanas
    const parcial = await titulo(400, somaDias(h, -3))
    ok(await o.client.rpc('fn_baixar_titulo', { p_titulo: parcial, p_conta: conta, p_data: h, p_valor_principal: 100 }))

    const p = ok(await o.client.rpc('fn_painel_contas', { p_org: o.orgId, p_empresas: null, p_tipo: 'pagar',
      p_ini: somaDias(h, -1), p_fim: somaDias(h, 1), p_hoje: h })) as any
    expect([n(p.aberto.valor), n(p.aberto.qtd)]).toEqual([1000, 5])          // 300 + 200 + 150 + 50 + (400 − 100)
    expect([n(p.vencido.valor), n(p.vencido.qtd)]).toEqual([600, 2])
    expect(n(p.hoje.valor)).toBe(200)
    expect(n(p.sete_dias.valor)).toBe(200)
    expect(n(p.depois.valor)).toBe(50)
    expect([n(p.pago.valor), n(p.pago.qtd)]).toEqual([100, 1])
    expect(n(p.caixa)).toBe(900)                                              // 1000 − 100 pagos
    expect(p.semanas).toHaveLength(8)
    expect(p.semanas[0].ini).toBe(h)                                          // a semana atual começa hoje
    expect(p.semanas.reduce((s: number, w: any) => s + n(w.valor), 0)).toBe(350)   // 200 (hoje) + 150
    expect(n(p.semanas[0].valor) + n(p.semanas[1].valor) + n(p.semanas[2].valor)).toBe(350)
    expect(p.categorias.map((c: any) => n(c.valor))).toEqual([800, 200])
    expect(n(p.categorias[0].vencido)).toBe(600)
    expect(p.contatos).toEqual([expect.objectContaining({ id: null, nome: 'Sem contato', qtd: 5 })])

    // quem não é da organização não recebe nada (RLS)
    const fora = await novoUsuario('fora')
    const f = ok(await fora.client.rpc('fn_painel_contas', { p_org: o.orgId, p_empresas: null, p_tipo: 'pagar', p_ini: h, p_fim: h, p_hoje: h })) as any
    expect([n(f.aberto.valor), n(f.pago.valor), n(f.caixa)]).toEqual([0, 0, 0])
  })
})
