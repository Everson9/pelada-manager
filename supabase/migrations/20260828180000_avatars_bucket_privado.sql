-- A foto de perfil deixa de ser servida por URL pública.
--
-- A política de privacidade promete, desde 27/08, que "seu perfil não fica
-- visível para qualquer pessoa cadastrada na plataforma: apenas você e quem
-- participa de alguma pelada junto com você conseguem vê-lo". O bucket
-- `avatars` era `public = true` com um `select` sem nenhuma restrição
-- (20260722060000): qualquer pessoa com o link abria a foto de perfil e a foto
-- de carta, sem conta, sem sessão, sem ser da pelada. Promessa e prática não
-- batiam — gap crítico #2 de `.lgpd/gaps.md`.
--
-- A decisão foi cumprir a promessa em vez de rebaixá-la: bucket privado, e a
-- leitura passa a valer a MESMA regra da tabela `profiles` — o dono da foto e
-- quem divide pelada com ele (`shares_pelada_with`). O app deixa de guardar
-- URL pública e passa a guardar o CAMINHO do arquivo, assinando-o na leitura.
--
-- O bucket `pelada-crests` continua público de propósito: brasão de pelada é
-- identidade de grupo, não dado pessoal.

update storage.buckets set public = false where id = 'avatars';

drop policy if exists "avatar images are publicly accessible" on storage.objects;

-- A pasta é o id do dono (`<user_id>/avatar.jpg`), como já era na escrita.
create policy "avatar visivel ao dono e a quem divide pelada"
  on storage.objects for select
  using (
    bucket_id = 'avatars'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or shares_pelada_with(((storage.foldername(name))[1])::uuid)
    )
  );

-- As colunas passam a guardar o caminho, não a URL. Converte o que já existe:
-- tira o prefixo público e o cache-buster (`?t=...`) que o upload anexava.
update profiles
   set foto_url = split_part(
         regexp_replace(foto_url, '^https?://[^/]+/storage/v1/object/public/avatars/', ''),
         '?', 1)
 where foto_url like 'http%/storage/v1/object/public/avatars/%';

update profiles
   set foto_carta_url = split_part(
         regexp_replace(foto_carta_url, '^https?://[^/]+/storage/v1/object/public/avatars/', ''),
         '?', 1)
 where foto_carta_url like 'http%/storage/v1/object/public/avatars/%';

-- Foto que não estiver nesse formato (nenhuma hoje) fica como está: URL de
-- outro lugar continua funcionando, e o app trata valor com "http" como URL
-- pronta. Sem isso, uma linha estranha viraria caminho inválido e a pessoa
-- perderia a foto sem entender por quê.
