import { supabase } from '@/src/lib/supabase';
import { assinarFoto } from '@/src/lib/fotoAssinada';

/** Uploads the background-removed card photo (already webp — see
 *  backgroundRemoval.ts) to the same 'avatars' bucket used for the profile
 *  icon, but at a different fixed path ('<userId>/carta.webp', upsert — one
 *  file per user, no orphaned old files, mirrors avatar.ts). Kept separate
 *  from the profile icon on purpose: a cutout artifact here should never leak
 *  into the small avatar shown everywhere else in the app. */
export async function uploadCardPhoto(userId: string, blob: Blob): Promise<{ path?: string; url?: string; error?: string }> {
  try {
    const path = `${userId}/carta.webp`;

    const { error: uploadError } = await supabase.storage
      .from('avatars')
      .upload(path, blob, { contentType: 'image/webp', upsert: true });
    if (uploadError) return { error: 'Não foi possível enviar a foto da carta.' };

    const url = await assinarFoto(path);
    return { path, url: url ?? undefined };
  } catch {
    return { error: 'Não foi possível enviar a foto da carta.' };
  }
}
