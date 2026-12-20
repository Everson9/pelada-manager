-- Gating do plano Pro no servidor — camada 1b: upload do brasão.
--
-- O brasão personalizado é Pelada Pro (PaywallCard já ocupa o lugar do
-- controle em PeladaSettingsModal), mas a policy de storage exigia só
-- organizador. Passa a exigir assinatura ativa.
--
-- A policy de leitura ("pelada crests are public") NÃO é tocada: o bucket é
-- público de propósito e um brasão já enviado continua sendo servido mesmo
-- se a pelada sair do plano — mesma regra de "congela, não apaga" das
-- tabelas.
--
-- O `for all` original também cobria SELECT, mas ali isso é inofensivo: a
-- leitura já é liberada pra todo mundo pela outra policy, então recriar só
-- como escrita não tira acesso de ninguém.
drop policy if exists "organizers manage pelada crests" on storage.objects;
create policy "organizers insert pelada crests" on storage.objects for insert
  with check (
    bucket_id = 'pelada-crests'
    and is_pelada_organizer((storage.foldername(name))[1]::uuid)
    and is_pelada_pro((storage.foldername(name))[1]::uuid)
  );
create policy "organizers update pelada crests" on storage.objects for update
  using (
    bucket_id = 'pelada-crests'
    and is_pelada_organizer((storage.foldername(name))[1]::uuid)
    and is_pelada_pro((storage.foldername(name))[1]::uuid)
  )
  with check (
    bucket_id = 'pelada-crests'
    and is_pelada_organizer((storage.foldername(name))[1]::uuid)
    and is_pelada_pro((storage.foldername(name))[1]::uuid)
  );
create policy "organizers delete pelada crests" on storage.objects for delete
  using (
    bucket_id = 'pelada-crests'
    and is_pelada_organizer((storage.foldername(name))[1]::uuid)
    and is_pelada_pro((storage.foldername(name))[1]::uuid)
  );
