const NUMBERED_PREFIX = /^\s*\d+[.)-]\s*/;
const BULLET_PREFIX = /^\s*[-*•]\s*/;
// O export de verdade do WhatsApp traz a DATA antes da hora
// ("12/08/2026 10:30 - João: vou" ou "[12/08/2026, 10:30:15] João: vou").
// Sem a parte da data, a linha inteira virava o nome do jogador.
const WHATSAPP_TIMESTAMP_PREFIX =
  /^\s*\[?(?:\d{1,2}\/\d{1,2}\/\d{2,4},?\s*)?\d{1,2}:\d{2}(:\d{2})?\s*(?:[AaPp]\.?[Mm]\.?)?\]?\s*[-–]?\s*/;
const WHATSAPP_SENDER_SUFFIX = /:\s*(eu vou|vou|presente|confirmado|sim|ok)\s*$/i;

export function parseRosterPaste(raw: string): string[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(cleanLine)
    .filter((name) => name.length > 0);
}

function cleanLine(line: string): string {
  let cleaned = line;
  cleaned = cleaned.replace(WHATSAPP_TIMESTAMP_PREFIX, '');
  cleaned = cleaned.replace(NUMBERED_PREFIX, '');
  cleaned = cleaned.replace(BULLET_PREFIX, '');
  cleaned = cleaned.replace(WHATSAPP_SENDER_SUFFIX, '');
  return cleaned.trim();
}
