-- Gating do plano Pro no servidor — camada 4: limpeza do estado herdado.
--
-- Enquanto a cobrança automática rodou sem gate (até 20260815043000), ela
-- marcou `inadimplente_bloqueado = true` em membros de pelada FREE. Isso não
-- é um selo cosmético: `set_my_status` recusa confirmação de quem está com a
-- marca, então tem gente impedida de confirmar presença por uma automação
-- paga que nunca deveria ter rodado ali.
--
-- Depois deste update, nenhuma automação remarca essas linhas — o gate de
-- 20260815043000 já está aplicado.
--
-- `members.bloqueado` (bloqueio manual da diretoria) NÃO é tocado: é feature
-- free e decisão humana explícita.
update members m
   set inadimplente_bloqueado = false
 where m.inadimplente_bloqueado
   and not is_pelada_pro(m.pelada_id);
