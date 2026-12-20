-- VERIFICAÇÃO — não altera nada. Só lê e reporta.
--
-- Caso 1 do beco sem saída: a conta legada tem e-mail falso, mas a pessoa criou
-- DEPOIS do corte uma conta nova com o e-mail real dela. No bloqueio de
-- 2026-09-10 ela vai digitar esse e-mail real e a Edge Function devolve
-- `email_taken` (index.ts:189), porque pertence a outra conta. Ela não tem
-- outro endereço pra oferecer e a única saída do modal é sair da conta — com
-- pelada, histórico e carta do lado de dentro. Não é perda de dado; é perda de
-- acesso que ela não resolve sozinha.
--
-- Não dá pra prever qual endereço a pessoa vai digitar. O que dá pra medir é o
-- tamanho da poça: quantas contas existem fora do programa (candidatas a
-- colisão) e se alguma delas parece ser a MESMA PESSOA de uma das pendentes.
-- Nome é o único sinal disponível — `profiles` não guarda telefone/CPF.
--
-- Nada de e-mail vai pro log: só domínio agregado e contagem. O programa de
-- migração legado nunca registra endereço nem token, e uma verificação não é
-- motivo pra abrir exceção.
do $$
declare
  v_pendentes int;
  v_fora_do_programa int;
  v_nome_colide int;
  r record;
begin
  select count(*) into v_pendentes
    from legacy_email_migrations where status <> 'completed';

  -- Contas criadas depois do corte de 2026-08-11: são as donas dos e-mails com
  -- que uma pendente pode colidir.
  select count(*) into v_fora_do_programa
    from auth.users u
   where not exists (select 1 from legacy_email_migrations m where m.user_id = u.id);

  -- Mesma pessoa em duas contas: nome igual (ignorando caixa e espaço extra)
  -- entre uma pendente e uma conta de fora do programa.
  select count(*) into v_nome_colide
    from legacy_email_migrations m
    join profiles pl on pl.id = m.user_id
   where m.status <> 'completed'
     and pl.full_name is not null
     and btrim(pl.full_name) <> ''
     and exists (
       select 1
         from profiles po
         join auth.users uo on uo.id = po.id
        where po.id <> pl.id
          and lower(btrim(po.full_name)) = lower(btrim(pl.full_name))
          and not exists (
            select 1 from legacy_email_migrations m2 where m2.user_id = uo.id)
     );

  raise notice '--- Colisao de e-mail no bloqueio legado ---';
  raise notice 'Pendentes: %', v_pendentes;
  raise notice 'Contas fora do programa (criadas apos o corte): %', v_fora_do_programa;
  raise notice 'Pendentes com nome igual a uma conta de fora: %  <- candidatas ao beco sem saida', v_nome_colide;

  -- Domínio dos endereços atuais das pendentes: diz se a caixa provavelmente
  -- existe (gmail/hotmail) ou se foi inventada no cadastro. Decide quantas vao
  -- precisar arranjar OUTRO endereco, e nao so confirmar o que ja tem.
  raise notice '--- Dominio atual das pendentes ---';
  for r in
    select split_part(u.email, '@', 2) as dominio, count(*) as n
      from legacy_email_migrations m
      join auth.users u on u.id = m.user_id
     where m.status <> 'completed'
     group by 1
     order by 2 desc, 1
  loop
    raise notice '  % -> %', r.dominio, r.n;
  end loop;
end $$;
