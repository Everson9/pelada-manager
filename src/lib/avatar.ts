import { supabase } from '@/src/lib/supabase';
import { assinarFoto } from '@/src/lib/fotoAssinada';

/** Uploads a picked image (local URI from expo-image-picker) to the PRIVATE
 *  'avatars' bucket at '<userId>/avatar.<ext>' (upsert — one photo per user,
 *  no orphaned old files).
 *
 *  Devolve duas coisas diferentes de propósito: `path`, que é o que vai para o
 *  banco desde `20260828180000`, e `url`, uma URL assinada na hora só para a
 *  tela mostrar a foto nova imediatamente, sem esperar o próximo pull. */
export async function uploadAvatar(userId: string, source: string | Blob): Promise<{ path?: string; url?: string; error?: string }> {
  try {
    const blob = typeof source === 'string' ? await (await fetch(source)).blob() : source;
    const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg');
    const path = `${userId}/avatar.${ext}`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, blob, { contentType: blob.type || 'image/jpeg', upsert: true });
    if (uploadError) return { error: 'Não foi possível enviar a foto.' };

    const url = await assinarFoto(path);
    return { path, url: url ?? undefined };
  } catch {
    return { error: 'Não foi possível enviar a foto.' };
  }
}
