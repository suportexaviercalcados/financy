-- Verificação diária de saúde: procura falhas na sincronização com o Bling e dados inconsistentes,
-- e avisa pelo sininho (tabela alertas, tipo 'saude'). Só detecta e avisa: não altera nenhum dado.
-- Roda na rotina diária (06:00 BRT) e no botão "Verificar agora" do sininho.
create or replace function fn_verificar_saude(p_org uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  -- pg_cron chama sem usuário; pelo app, só quem pode escrever na organização
  if auth.uid() is not null and not fn_can_write(p_org) then raise exception 'Acesso restrito.'; end if;

  with recentes as (   -- vendas ativas dos últimos 60 dias
    select v.* from vendas v where v.organizacao_id = p_org and v.status = 'concluida' and v.data_venda >= current_date - 60
  ), achados(codigo, severidade, titulo, mensagem, periodo) as (
    -- Bling: conexão caída
    select 'bling_conexao', 'critico', 'Bling sem conexão',
           case status when 'reautorizar' then 'Reconecte o Bling em Configurações > Integrações.' else 'A sincronização com o Bling parou.' end
             || coalesce(' Erro: ' || left(ultimo_erro, 200), ''), 'dia'
      from integracoes where organizacao_id = p_org and status in ('erro', 'reautorizar')
    union all
    -- Bling: conectado mas sem concluir nenhuma sincronização (o normal é a cada 25 minutos)
    select 'bling_parado', 'critico', 'Bling sem sincronizar há ' || round(extract(epoch from now() - max(ultima_sincronizacao)) / 3600) || ' horas',
           'A integração está conectada, mas nenhuma sincronização foi concluída desde ' || to_char(max(ultima_sincronizacao) at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || '.', 'dia'
      from integracoes where organizacao_id = p_org and status = 'conectado' and ultima_sincronizacao < now() - interval '3 hours'
    having count(*) > 0
    union all
    -- Bling: sincronizações que esgotaram as tentativas
    select 'bling_jobs', 'critico', count(*) || ' sincronização(ões) do Bling falharam nas últimas 24h',
           'Recursos: ' || string_agg(distinct recurso, ', ') || '. Último erro: ' || left(max(erro), 200), 'dia'
      from sync_jobs where organizacao_id = p_org and status = 'erro' and finished_at > now() - interval '24 hours'
    having count(*) > 0
    union all
    -- Bling: fila parada
    select 'bling_fila', 'aviso', count(*) || ' sincronização(ões) do Bling paradas na fila',
           'Aguardando há mais de 3 horas: ' || string_agg(distinct recurso, ', ') || '.', 'dia'
      from sync_jobs where organizacao_id = p_org and status in ('pendente', 'executando') and created_at < now() - interval '3 hours'
    having count(*) > 0
    union all
    -- Bling: registros que não entraram (agrupados por tipo de erro, com um exemplo de cada)
    select 'bling_erros', 'aviso', sum(e.n) || ' erro(s) na importação do Bling nas últimas 24h',
           string_agg(e.n || '× ' || e.exemplo, E'\n' order by e.n desc), 'dia'
      from (select count(*) as n, max(left(mensagem, 160)) as exemplo from sync_logs
             where organizacao_id = p_org and nivel = 'erro' and created_at > now() - interval '24 hours'
             group by regexp_replace(left(mensagem, 160), '\d+', '#', 'g') order by 1 desc limit 5) e
    having sum(e.n) > 0
    union all
    -- Rotinas agendadas do servidor com falha. Só contagem e nome: a mensagem de erro é da plataforma
    -- inteira e pode citar dados de outra organização.
    select 'rotinas', 'critico', count(*) || ' falha(s) nas rotinas automáticas nas últimas 24h',
           'Rotina(s): ' || string_agg(distinct j.jobname, ', ') || '.', 'dia'
      from cron.job_run_details d join cron.job j using (jobid)
     where j.jobname like 'financy-%' and d.status = 'failed' and d.start_time > now() - interval '24 hours'
    having count(*) > 0
    union all
    -- Vendas: cancelada no Bling e ainda ativa aqui (continua contando no faturamento e na meta)
    select 'vendas_canceladas_bling', 'aviso', count(*) || ' venda(s) cancelada(s) no Bling continuam ativas',
           'Pedido(s) ' || array_to_string((array_agg(coalesce(numero, 's/n') order by data_venda desc))[1:8], ', ')
             || '. Estorne os recebimentos baixados e cancele a venda.', 'dia'
      from recentes where origem = 'bling' and situacao_externa = 2
    having count(*) > 0
    union all
    -- Vendas: formas de pagamento não fecham com o total
    select 'vendas_pagamento', 'aviso', count(*) || ' venda(s) com pagamento diferente do total',
           'Pedido(s) ' || array_to_string((array_agg(coalesce(numero, 's/n') order by data_venda desc))[1:8], ', ') || '.', 'dia'
      from recentes v
     where v.valor_total is distinct from (select coalesce(sum(p.valor), 0) from venda_pagamentos p where p.venda_id = v.id)
    having count(*) > 0
    union all
    -- Vendas: sem nenhum item
    select 'vendas_sem_itens', 'aviso', count(*) || ' venda(s) sem itens',
           'Pedido(s) ' || array_to_string((array_agg(coalesce(numero, 's/n') order by data_venda desc))[1:8], ', ') || '.', 'dia'
      from recentes v where not exists (select 1 from venda_itens i where i.venda_id = v.id)
    having count(*) > 0
    union all
    -- Vendas canceladas que deixaram recebível em aberto (inflam o contas a receber)
    select 'cancelada_com_titulo', 'aviso', count(*) || ' recebível(is) em aberto de venda cancelada',
           'Somam R$ ' || fn_num_br(sum(t.valor - t.valor_pago)) || '. Pedido(s) '
             || array_to_string((array_agg(distinct coalesce(v.numero, 's/n')))[1:8], ', ') || '.', 'dia'
      from titulos t join vendas v on v.id = t.venda_id
     where t.organizacao_id = p_org and t.status in ('aberto', 'parcial') and v.status = 'cancelada'
    having count(*) > 0
    union all
    -- Contas: valor pago não bate com as baixas, ou status incoerente com o valor pago
    select 'titulos_baixas', 'critico', count(*) || ' conta(s) com valor pago inconsistente',
           'O valor pago não confere com as baixas registradas. Ex.: ' || array_to_string((array_agg(left(t.descricao, 40) order by t.data_vencimento desc))[1:5], '; ') || '.', 'dia'
      from titulos t
     where t.organizacao_id = p_org and t.status <> 'cancelado'
       -- liquidado_pre_corte: quitado antes da data de corte do caixa, sem baixa por desenho
       and ((not coalesce(t.liquidado_pre_corte, false) and t.valor_pago <> (select coalesce(sum(b.valor_principal), 0) from baixas b where b.titulo_id = t.id))
         or t.valor_pago > t.valor
         or (t.status = 'pago' and t.valor_pago < t.valor)
         or (t.status = 'aberto' and t.valor_pago > 0)
         or (t.status = 'parcial' and t.valor_pago = 0))
    having count(*) > 0
    union all
    -- Metas: vendas do mês sem vendedor (não contam na meta de ninguém). Aviso semanal.
    select 'vendas_sem_vendedor', 'info', count(*) || ' venda(s) do mês sem vendedor no Bling',
           'Somam R$ ' || fn_num_br(sum(valor_total)) || ' e não contam na meta de ninguém.', 'semana'
      from recentes where origem = 'bling' and vendedor_externo is null and data_venda >= date_trunc('month', current_date)
    having count(*) > 0
    union all
    -- Metas: vendedor do Bling com venda no mês e sem login vinculado. Aviso semanal.
    select 'vendedor_sem_login', 'aviso', count(*) || ' vendedor(es) do Bling com vendas e sem login',
           string_agg(coalesce(m.external_nome, m.external_id), ', ') || '. Vincule em Vendedores para contar na meta.', 'semana'
      from integracao_mapeamentos m
     where m.organizacao_id = p_org and m.tipo = 'vendedor' and m.interno_id is null
       and exists (select 1 from recentes v where v.vendedor_externo = m.external_id and v.data_venda >= date_trunc('month', current_date))
    having count(*) > 0
  )
  insert into alertas (organizacao_id, tipo, severidade, titulo, mensagem, chave)
  select p_org, 'saude', severidade, titulo, mensagem,
         'saude:' || codigo || ':' || case periodo when 'semana' then to_char(current_date, 'IYYY-IW') else current_date::text end
    from achados
  on conflict do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function fn_verificar_saude(uuid) from public, anon;
grant execute on function fn_verificar_saude(uuid) to authenticated;

-- Rotina diária: além dos alertas financeiros, roda a verificação de saúde
create or replace function fn_rotina_diaria() returns void language plpgsql security definer set search_path = public as $$
declare o uuid;
begin
  perform fn_gerar_recorrencias(current_date + 365);
  for o in select id from organizacoes where status = 'ativa' loop
    begin
      perform fn_gerar_alertas(o);
    exception when others then
      insert into sync_logs (organizacao_id, nivel, mensagem, detalhes) values (o, 'erro', 'Falha ao gerar alertas', jsonb_build_object('erro', sqlerrm));
    end;
    begin
      perform fn_verificar_saude(o);
    exception when others then
      insert into sync_logs (organizacao_id, nivel, mensagem, detalhes) values (o, 'erro', 'Falha na verificação de saúde', jsonb_build_object('erro', sqlerrm));
    end;
  end loop;
end $$;
revoke execute on function fn_rotina_diaria() from public, anon, authenticated;
