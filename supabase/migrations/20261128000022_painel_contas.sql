-- Painel de decisão de Contas a pagar / a receber: totais em aberto, vencido, pago no período, vencimentos das
-- próximas 8 semanas (segunda a domingo), maiores contatos e categorias, e saldo em caixa (só em "pagar").
-- Agregado no banco porque a lista da tela é limitada em linhas e os totais precisam ser exatos.
-- Sem security definer: vale a RLS de quem chama.
set search_path = public, extensions;

create or replace function fn_painel_contas(p_org uuid, p_empresas uuid[], p_tipo tipo_titulo, p_ini date, p_fim date, p_hoje date default current_date)
returns jsonb language sql stable as $$
  with ab as (
    select t.valor - t.valor_pago as saldo, t.data_vencimento as venc, t.contato_id, t.categoria_id
      from titulos t
     where t.organizacao_id = p_org and t.tipo = p_tipo and t.status in ('aberto', 'parcial')
       and (p_empresas is null or t.empresa_id = any(p_empresas))
  ),
  sem as (
    select g as n, date_trunc('week', p_hoje)::date + g * 7 as ini, date_trunc('week', p_hoje)::date + g * 7 + 6 as fim
      from generate_series(0, 7) g
  ),
  tot as (select coalesce(sum(saldo), 0) as valor, count(*) as qtd, venc from ab group by venc)
  select jsonb_build_object(
    'aberto',    (select jsonb_build_object('valor', coalesce(sum(valor), 0), 'qtd', coalesce(sum(qtd), 0)) from tot),
    'vencido',   (select jsonb_build_object('valor', coalesce(sum(valor), 0), 'qtd', coalesce(sum(qtd), 0)) from tot where venc < p_hoje),
    'hoje',      (select jsonb_build_object('valor', coalesce(sum(valor), 0), 'qtd', coalesce(sum(qtd), 0)) from tot where venc = p_hoje),
    'sete_dias', (select jsonb_build_object('valor', coalesce(sum(valor), 0), 'qtd', coalesce(sum(qtd), 0)) from tot where venc between p_hoje and p_hoje + 6),
    'depois',    (select jsonb_build_object('valor', coalesce(sum(valor), 0), 'qtd', coalesce(sum(qtd), 0)) from tot where venc > (select max(fim) from sem)),
    'pago',      (select jsonb_build_object('valor', coalesce(sum(b.valor_total), 0), 'qtd', count(*))
                    from baixas b join titulos t on t.id = b.titulo_id
                   where b.organizacao_id = p_org and t.tipo = p_tipo and b.data_pagamento between p_ini and p_fim
                     and (p_empresas is null or t.empresa_id = any(p_empresas))),
    -- a semana atual conta só de hoje em diante: o que venceu antes está em "vencido"
    'semanas',   (select jsonb_agg(jsonb_build_object('ini', greatest(s.ini, p_hoje), 'fim', s.fim,
                                   'valor', (select coalesce(sum(valor), 0) from tot where venc between greatest(s.ini, p_hoje) and s.fim),
                                   'qtd',   (select coalesce(sum(qtd), 0)   from tot where venc between greatest(s.ini, p_hoje) and s.fim)) order by s.n)
                    from sem s),
    'contatos',  (select coalesce(jsonb_agg(r), '[]') from (
                    select ab.contato_id as id, coalesce(c.nome, 'Sem contato') as nome, sum(ab.saldo) as valor,
                           coalesce(sum(ab.saldo) filter (where ab.venc < p_hoje), 0) as vencido, count(*) as qtd
                      from ab left join contatos c on c.id = ab.contato_id
                     group by 1, 2 order by 3 desc limit 6) r),
    'categorias',(select coalesce(jsonb_agg(r), '[]') from (
                    select ab.categoria_id as id, coalesce(pc.nome, 'Sem categoria') as nome, sum(ab.saldo) as valor,
                           coalesce(sum(ab.saldo) filter (where ab.venc < p_hoje), 0) as vencido, count(*) as qtd
                      from ab left join plano_contas pc on pc.id = ab.categoria_id
                     group by 1, 2 order by 3 desc limit 6) r),
    'caixa',     case when p_tipo = 'pagar' then (select coalesce(sum(saldo), 0) from fn_saldos_contas(p_org, p_empresas, p_hoje)) end
  );
$$;

revoke execute on function fn_painel_contas(uuid, uuid[], tipo_titulo, date, date, date) from public, anon;
grant execute on function fn_painel_contas(uuid, uuid[], tipo_titulo, date, date, date) to authenticated;
