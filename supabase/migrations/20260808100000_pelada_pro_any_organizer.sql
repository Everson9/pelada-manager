-- Diretoria já tem os mesmos direitos de gestão que o dono em tudo mais
-- (roster, sorteio, config...) — a assinatura Pro de QUALQUER organizador
-- (dono OU diretoria) destrava as ferramentas pagas daquela pelada, não
-- só a do dono literal. Sem isso, um co-gestor que assinasse via a tela
-- de paywall via "não funcionou", quando na real funcionou (é Pro de
-- verdade) só que a checagem só olhava pra conta errada.
create or replace function is_pelada_pro(p_pelada_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select
    coalesce((select is_member_pro(owner_id) from peladas where id = p_pelada_id), false)
    or exists (
      select 1 from pelada_organizers po
      where po.pelada_id = p_pelada_id and is_member_pro(po.user_id)
    );
$$;
