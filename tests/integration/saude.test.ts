/** Verificação diária de saúde (fn_verificar_saude): acha falhas do Bling e dados inconsistentes e avisa no sininho. */
import { describe, it, expect } from 'vitest'
import { admin, novaOrganizacao, novaConta, novoCanal, novoUsuario, ok, hoje } from './helpers'

describe('fn_verificar_saude', () => {
  it('organização sem problema não gera alerta; com problema, um alerta por checagem e sem repetir no mesmo dia', async () => {
    const o = await novaOrganizacao()
    expect(ok(await o.client.rpc('fn_verificar_saude', { p_org: o.orgId }))).toBe(0)

    const conta = await novaConta(o, 'Banco', 5000, '2026-01-01')
    const canal = await novoCanal(o, 'Loja')
    ok(await o.client.from('canal_taxas').insert({ organizacao_id: o.orgId, forma_pagamento_id: o.forma('pix'), conta_bancaria_id: conta }))
    // Bling caiu, dois pedidos não entraram, e uma venda cancelada lá continua ativa aqui (e sem vendedor)
    ok(await admin.from('integracoes').insert({ organizacao_id: o.orgId, empresa_id: o.empresaId, status: 'reautorizar', ultimo_erro: 'Invalid refresh token' }))
    ok(await admin.from('sync_logs').insert(['Pedido 10: Informe ao menos uma forma de pagamento.', 'Pedido 11: Informe ao menos uma forma de pagamento.']
      .map(mensagem => ({ organizacao_id: o.orgId, nivel: 'erro', mensagem }))))
    const venda = ok(await o.client.rpc('fn_registrar_venda', { p: {
      organizacao_id: o.orgId, empresa_id: o.empresaId, canal_id: canal, data_venda: hoje(), numero: '777',
      itens: [{ descricao: 'Tênis', quantidade: 1, preco_unitario: 100 }], pagamentos: [{ forma_pagamento_id: o.forma('pix'), valor: 100 }],
    } })) as string
    ok(await admin.from('vendas').update({ origem: 'bling', external_id: 'x777', situacao_externa: 2 }).eq('id', venda))

    expect(ok(await o.client.rpc('fn_verificar_saude', { p_org: o.orgId }))).toBe(4)
    const alertas = ok(await o.client.from('alertas').select('chave, severidade, titulo, mensagem').eq('organizacao_id', o.orgId).eq('tipo', 'saude')) as any[]
    const por = Object.fromEntries(alertas.map(a => [a.chave.split(':')[1], a]))
    expect(Object.keys(por).sort()).toEqual(['bling_conexao', 'bling_erros', 'vendas_canceladas_bling', 'vendas_sem_vendedor'])
    expect([por.bling_conexao.severidade, por.bling_conexao.mensagem]).toEqual(['critico', 'Reconecte o Bling em Configurações > Integrações. Erro: Invalid refresh token'])
    expect([por.bling_erros.titulo, por.bling_erros.mensagem]).toEqual(['2 erro(s) na importação do Bling nas últimas 24h', '2× Pedido 11: Informe ao menos uma forma de pagamento.'])
    expect(por.vendas_canceladas_bling.mensagem).toContain('777')

    expect(ok(await o.client.rpc('fn_verificar_saude', { p_org: o.orgId }))).toBe(0)   // mesma chave no dia: não duplica

    const fora = await novoUsuario('fora')
    expect((await fora.client.rpc('fn_verificar_saude', { p_org: o.orgId })).error?.message).toContain('Acesso restrito')
  })
})
