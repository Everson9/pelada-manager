import { supabase } from '@/src/lib/supabase';
import * as ImageManipulator from 'expo-image-manipulator';

const MAX_SOURCE_BYTES = 5 * 1024 * 1024;
const MAX_FINAL_BYTES = 1024 * 1024;

/** Normalizes every crest to a lightweight 512px WebP before upload. */
export async function uploadPeladaCrest(peladaId: string, source: string): Promise<{ url?: string; error?: string }> {
  try {
    const original = await (await fetch(source)).blob();
    if (original.size > MAX_SOURCE_BYTES) return { error: 'Escolha uma imagem de até 5 MB.' };

    const normalized = await ImageManipulator.manipulateAsync(
      source,
      [{ resize: { width: 512 } }],
      { format: ImageManipulator.SaveFormat.WEBP, compress: 0.82 }
    );
    const blob = await (await fetch(normalized.uri)).blob();
    if (blob.size > MAX_FINAL_BYTES) return { error: 'O brasão ficou grande demais mesmo após otimização. Use uma imagem mais simples.' };

    const path = `${peladaId}/crest.webp`;
    const { error } = await supabase.storage.from('pelada-crests').upload(path, blob, { contentType: 'image/webp', upsert: true });
    if (error) return { error: 'Não foi possível enviar o brasão.' };
    const { data } = supabase.storage.from('pelada-crests').getPublicUrl(path);
    return { url: `${data.publicUrl}?t=${Date.now()}` };
  } catch { return { error: 'Não foi possível enviar o brasão.' }; }
}
