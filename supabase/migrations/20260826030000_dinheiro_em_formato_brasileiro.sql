-- Dinheiro nas notificações estava saindo em formato americano.
--
-- As notificações financeiras formatam valor com to_char(v, 'FM999G999G990D00').
-- Na máscara do Postgres, `D` e `G` são LOCALE-DEPENDENTES, e o lc_numeric desta
-- base é en_US.UTF-8. Resultado: `D` virou ponto e `G` virou vírgula, os dois
-- trocados em relação ao português.
--
-- Em valor pequeno o estrago é só feio ("+R$ 15.00"). Passando de mil, os dois
-- separadores aparecem trocados — R$ 1.005,00 chega ao jogador como
-- "R$ 1,005.00", que um brasileiro lê como um real e cinco, ou não lê.
--
-- Achado no UAT de 25/08, na notificação da baixa do A4.
--
-- A correção não é trocar a máscara caso a caso: é ter UM lugar que formata
-- dinheiro, e mandar todo mundo passar por ele. `.` e `,` literais na máscara do
-- to_char são locale-INDEPENDENTES (só `D`/`G` consultam o locale), então
-- formatamos em americano de forma determinística e trocamos os dois no fim.

create or replace function fmt_brl(v numeric)
returns text
language sql
immutable
set search_path = public
as $$
  select translate(to_char(coalesce(v, 0), 'FM9,999,999,990.00'), '.,', ',.');
$$;

comment on function fmt_brl(numeric) is
  'Formata dinheiro em pt-BR sem depender de lc_numeric. Toda notificação que fala de R$ tem que passar por aqui.';

-- Reescreve as chamadas nas funções VIVAS, em vez de recolar o corpo delas aqui.
-- Duas razões: o corpo vivo já divergiu do repositório em outras funções desta
-- base, e recolar à mão é justamente onde se perde uma linha sem perceber.
-- Aqui só a chamada de formatação muda; o resto do corpo é preservado byte a byte.
do $$
declare
  r record;
  v_novo text;
  v_restantes int;
begin
  for r in
    select p.oid, p.proname, pg_get_functiondef(p.oid) as def
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind = 'f'
       and pg_get_functiondef(p.oid) like '%990D00%'
  loop
    v_novo := regexp_replace(
      r.def,
      'to_char\(\s*([^,()]+(?:\([^()]*\))?[^,()]*)\s*,\s*''FM999G999G990D00''\s*\)',
      'fmt_brl(\1)',
      'g'
    );
    if v_novo = r.def then
      raise exception 'não consegui reescrever a formatação em %', r.proname;
    end if;
    execute v_novo;
    raise notice 'formatação de dinheiro corrigida em %', r.proname;
  end loop;

  -- Guarda: se sobrou alguma, a migration falha em vez de passar pela metade.
  select count(*) into v_restantes
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f'
     and pg_get_functiondef(p.oid) like '%990D00%';
  if v_restantes > 0 then
    raise exception 'ainda restam % funções formatando dinheiro com máscara de locale', v_restantes;
  end if;
end;
$$;
