/** Painel da tela de Vendas: resumo, comparação, série e rankings calculados no banco (fn_painel_vendas). */
import { describe, it, expect } from 'vitest'
import { admin, novaOrganizacao, novaConta, novoCanal, novoUsuario, ok, hoje, somaDias, n } from './helpers'

describe('fn_painel_vendas', () => {
  it('resume o período, compara com o anterior e monta os rankings', async () => {
    const o = await novaOrganizacao()
    const conta = await novaConta(o, 'Banco', 5000, '2026-01-01')
    const canal = await novoCanal(o, 'Loja')
    ok(await o.client.from('canal_taxas').insert({ organizacao_id: o.orgId, forma_pagamento_id: o.forma('pix'), conta_bancaria_id: conta }))
    const integ = ok(await o.client.from('integracoes').insert({ organizacao_id: o.orgId, empresa_id: o.empresaId }).select('id').single()) as any
    ok(await o.client.from('integracao_mapeamentos').insert({ organizacao_id: o.orgId, integracao_id: integ.id, tipo: 'vendedor', external_id: '111', external_nome: 'Ana Bling' }))
    const h = hoje()
    const venda = async (dia: string, descricao: string, preco: number, desconto: number, frete: number, vendedor: string | null, forma = 'pix') => {
      const id = ok(await o.client.rpc('fn_registrar_venda', { p: {
        organizacao_id: o.orgId, empresa_id: o.empresaId, canal_id: canal, data_venda: dia, desconto, frete_cobrado: frete,
        itens: [{ descricao, quantidade: 1, preco_unitario: preco }],
        pagamentos: [{ forma_pagamento_id: o.forma(forma), valor: preco - desconto + frete }],
      } })) as string
      if (vendedor) ok(await admin.from('vendas').update({ vendedor_externo: vendedor }).eq('id', id))
      return id
    }
    await venda(h, 'Tênis Azul Tamanho:41', 1000, 100, 50, '111')     // 950
    await venda(h, 'Tênis Azul Tamanho:42', 500, 0, 0, null)          // 500, sem vendedor
    await venda(somaDias(h, -2), 'Meia', 200, 0, 0, '111')            // período anterior
    const cancelada = await venda(h, 'Bota', 700, 0, 0, '111', 'boleto')
    ok(await o.client.rpc('fn_cancelar_venda', { p_venda: cancelada }))

    const args = { p_org: o.orgId, p_empresas: null, p_ini: somaDias(h, -1), p_fim: h, p_ant_ini: somaDias(h, -3), p_ant_fim: somaDias(h, -2), p_gran: 'day' }
    const p = ok(await o.client.rpc('fn_painel_vendas', args)) as any
    expect([n(p.atual.n), n(p.atual.total)]).toEqual([2, 1450])
    expect([n(p.anterior.n), n(p.anterior.total)]).toEqual([1, 200])
    expect([n(p.canceladas.n), n(p.canceladas.total)]).toEqual([1, 700])
    expect(p.serie.map((s: any) => [s.ini, n(s.n), n(s.total)])).toEqual([[somaDias(h, -1), 0, 0], [h, 2, 1450]])
    expect(p.vendedores.map((v: any) => [v.nome, n(v.valor), v.externos])).toEqual([['Ana Bling', 950, ['111']], [null, 500, null]])
    expect(p.canais.map((c: any) => [c.nome, n(c.qtd), n(c.valor)])).toEqual([['Loja', 2, 1450]])
    expect(p.formas.map((f: any) => n(f.valor))).toEqual([1450])
    expect(p.produtos.map((x: any) => [x.nome, n(x.qtd), n(x.valor)])).toEqual([['Tênis Azul', 2, 1500]])   // tamanhos somados

    // quem não é da organização não recebe nada (RLS)
    const fora = await novoUsuario('fora')
    const f = ok(await fora.client.rpc('fn_painel_vendas', args)) as any
    expect([n(f.atual.n), n(f.canceladas.n), f.serie.every((s: any) => n(s.total) === 0), f.vendedores]).toEqual([0, 0, true, []])
  })
})
