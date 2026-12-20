-- Cancelar não deve cortar o acesso Pro na hora pra quem já pagou o
-- período — mesma lógica de Netflix/Spotify: cancela, mas continua ativo
-- até a data que já foi paga. Pedido do dono (2026-08-18), achado
-- testando o checkout Asaas de verdade: sem isso, cancelar no dia 13 de
-- um mês pago perde 24 dias já pagos sem reembolso nenhum.
--
-- `asaas-cancel-subscription` já preserva `current_period_end` ao marcar
-- `status='canceled'` (só atualiza o status) — só faltava o predicado
-- honrar isso. `past_due` continua de fora de propósito: cobrança
-- falhada não é "já paguei", é o oposto.
create or replace function is_pelada_pro(p_pelada_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions
    where scope = 'pelada' and scope_id = p_pelada_id
      and (
        (status in ('trialing', 'active') and (current_period_end is null or current_period_end > now()))
        or (status = 'canceled' and current_period_end > now())
      )
  );
$$;

create or replace function is_member_pro(p_user_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from subscriptions
    where scope = 'member' and scope_id = p_user_id
      and (
        (status in ('trialing', 'active') and (current_period_end is null or current_period_end > now()))
        or (status = 'canceled' and current_period_end > now())
      )
  );
$$;
