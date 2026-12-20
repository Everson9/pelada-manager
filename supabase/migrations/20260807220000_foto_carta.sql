-- Foto da carta evolutiva (client-side background removal, @imgly/background-removal
-- rodando no navegador do próprio usuário — sem servidor/fila no banco). Campo
-- separado de profiles.foto_url (avatar/ícone) de propósito: um recorte com
-- artefato não deve nunca aparecer no ícone pequeno usado no resto do app.
-- Arquivo fica no mesmo bucket 'avatars' (path '<user_id>/carta.webp', RLS já
-- existente de 20260722060000_avatars_storage.sql cobre qualquer path dentro
-- da pasta do próprio usuário, sem precisar de policy nova).

alter table profiles add column if not exists foto_carta_url text;
