-- Organizers also play. Existing owners/directoria become permanent members of
-- their pelada; new owners are added by the client in the same initial sync.
-- Diretoria is promoted from an existing member, so it remains a member too.
insert into members (pelada_id, user_id, name)
select
  relation.pelada_id,
  relation.user_id,
  coalesce(nullif(profile.apelido, ''), nullif(profile.full_name, ''), split_part(account.email, '@', 1), 'Organizador')
from (
  select id as pelada_id, owner_id as user_id from peladas where owner_id is not null
  union
  select pelada_id, user_id from pelada_organizers
) as relation
join auth.users as account on account.id = relation.user_id
left join profiles as profile on profile.id = relation.user_id
on conflict (pelada_id, user_id) where user_id is not null do nothing;
