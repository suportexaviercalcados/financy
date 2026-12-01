-- Painel de decisão da tela de Vendas: resumo do período e do período anterior, série por dia/semana/mês,
-- ranking de vendedores, canais, formas de pagamento e produtos, e cancelamentos.
-- Agregado no banco porque a lista da tela é limitada em linhas. Sem security definer: vale a RLS de quem chama.
set search_path = public, extensions;

create or replace function fn_painel_vendas(p_org uuid, p_empresas uuid[], p_ini date, p_fim date, p_ant_ini date, p_ant_fim date, p_gran text default 'day')
returns jsonb language sql stable as $$
  with v as (
    select x.* from vendas x
     where x.organizacao_id = p_org and (p_empresas is null or x.empresa_id = any(p_empresas))
       and x.data_venda between least(p_ant_ini, p_ini) and p_fim
  ),
  atual as (select * from v where status = 'concluida' and data_venda between p_ini and p_fim),
  per(chave, ini, fim) as (values ('atual', p_ini, p_fim), ('anterior', p_ant_ini, p_ant_fim)),
  res as (
    select per.chave, jsonb_build_object(
             'n', count(v.id), 'total', coalesce(sum(v.valor_total), 0), 'cmv', coalesce(sum(v.cmv), 0),
             'custos', coalesce(sum(v.valor_taxas_pagamento + v.valor_taxa_marketplace + v.valor_comissao + v.custo_frete), 0),
             'cmv_incompleto', count(v.id) filter (where v.cmv_incompleto)) as r
      from per left join v on v.status = 'concluida' and v.data_venda between per.ini and per.fim
     group by per.chave
  )
  select jsonb_build_object(
    'atual',    (select r from res where chave = 'atual'),
    'anterior', (select r from res where chave = 'anterior'),
    'canceladas', (select jsonb_build_object('n', count(*), 'total', coalesce(sum(valor_total), 0))
                     from v where status = 'cancelada' and data_venda between p_ini and p_fim),
    'serie', (select coalesce(jsonb_agg(jsonb_build_object('ini', g::date, 'n', coalesce(s.n, 0), 'total', coalesce(s.total, 0)) order by g), '[]')
                from generate_series(date_trunc(p_gran, p_ini::timestamp), p_fim::timestamp, ('1 ' || p_gran)::interval) g
                left join (select date_trunc(p_gran, data_venda::timestamp) as d, count(*) as n, sum(valor_total) as total from atual group by 1) s on s.d = g
               where p_gran in ('day', 'week', 'month')),
    -- cadastros duplicados do Bling ligados ao mesmo login somam como uma pessoa só
    'vendedores', (select coalesce(jsonb_agg(r), '[]') from (
                     select coalesce(m.interno_id::text, a.vendedor_externo) as id,
                            coalesce(max(m.external_nome), 'Vendedor ' || max(a.vendedor_externo)) as nome,
                            array_agg(distinct a.vendedor_externo) filter (where a.vendedor_externo is not null) as externos,
                            count(*) as qtd, sum(a.valor_total) as valor
                       from atual a
                       left join lateral (select im.interno_id, im.external_nome
                                            from integracao_mapeamentos im join integracoes i on i.id = im.integracao_id
                                           where im.organizacao_id = p_org and im.tipo = 'vendedor' and im.external_id = a.vendedor_externo
                                             and i.empresa_id = a.empresa_id limit 1) m on true
                      group by 1 order by 5 desc limit 8) r),
    'canais', (select coalesce(jsonb_agg(r), '[]') from (
                 select a.canal_id as id, c.nome, count(*) as qtd, sum(a.valor_total) as valor
                   from atual a join canais_venda c on c.id = a.canal_id group by 1, 2 order by 4 desc limit 8) r),
    'formas', (select coalesce(jsonb_agg(r), '[]') from (
                 select f.id, f.nome, count(*) as qtd, sum(p.valor) as valor
                   from atual a join venda_pagamentos p on p.venda_id = a.id join formas_pagamento f on f.id = p.forma_pagamento_id
                  group by 1, 2 order by 4 desc limit 8) r),
    -- ponytail: junta os tamanhos do mesmo modelo/cor cortando o sufixo "Tamanho:NN" que o Bling põe na descrição;
    -- se o cadastro ganhar produto pai, agrupar por ele
    'produtos', (select coalesce(jsonb_agg(r), '[]') from (
                   select null::text as id, regexp_replace(i.descricao, '\s*Tamanho:\s*\S+\s*$', '', 'i') as nome,
                          sum(i.quantidade) as qtd, sum(i.quantidade * i.preco_unitario - i.desconto) as valor
                     from atual a join venda_itens i on i.venda_id = a.id group by 2 order by 4 desc limit 8) r)
  );
$$;

revoke execute on function fn_painel_vendas(uuid, uuid[], date, date, date, date, text) from public, anon;
grant execute on function fn_painel_vendas(uuid, uuid[], date, date, date, date, text) to authenticated;
