-- Remover um membro também desfaz o vínculo dele com o vendedor do Bling (interno_id não tem chave estrangeira,
-- o vínculo ficava apontando para um usuário que saiu) e registra a remoção na auditoria.
set search_path = public, extensions;

create or replace function fn_remover_membro(p_org uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare v_atual papel_membro;
begin
  if not fn_can_admin(p_org) then raise exception 'Sem permissão.'; end if;
  select papel into v_atual from membros where organizacao_id = p_org and user_id = p_user;
  if v_atual is null then return; end if;
  if v_atual = 'proprietario' then
    if not fn_is_owner(p_org) then raise exception 'Somente o proprietário pode remover outro proprietário.'; end if;
    if (select count(*) from membros where organizacao_id = p_org and papel = 'proprietario') = 1 then
      raise exception 'A organização precisa de ao menos um proprietário.';
    end if;
  end if;
  delete from membros where organizacao_id = p_org and user_id = p_user;
  update integracao_mapeamentos set interno_id = null, updated_at = now()
   where organizacao_id = p_org and tipo = 'vendedor' and interno_id = p_user;
  insert into audit_log (organizacao_id, tabela, registro_id, acao, antes)
  values (p_org, 'membros', p_user::text, 'remover_membro', jsonb_build_object('papel', v_atual));
end $$;
