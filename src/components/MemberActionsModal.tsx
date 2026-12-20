import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useState } from 'react';
import { confirmAction } from '@/src/lib/confirm';
import { LeaveReasonModal } from './LeaveReasonModal';
import type { MemberTier, PlayerStatus } from '@/src/state/types';
import { colors, radii, spacing } from '@/src/theme/colors';
import { typography } from '@/src/theme/typography';

/** Sinal de que a chamadora recusou a mudança de status e já falou com o dono.
 *  Não pode ser string vazia: vazio é falsy, o modal leria como sucesso e
 *  seguiria para a pergunta da baixa da diária de alguém que não entrou. */
export const STATUS_CHANGE_HANDLED = '__status_change_handled__';

/** O rótulo do estado de espera acompanha o vocabulário da pelada: onde não se
 *  cobra, "Fila de espera" fala de um pagamento que não existe. */
const statusOptions = (aguardandoLabel: string): { status: PlayerStatus; label: string; color: string }[] => [
  { status: 'confirmou', label: aguardandoLabel, color: colors.teamA },
  { status: 'confirmado', label: 'Confirmado', color: colors.primary },
  { status: 'desistiu', label: 'Tô fora', color: colors.danger },
];

const GOL_OPTIONS: { dispensado: boolean; label: string; color: string }[] = [
  { dispensado: false, label: 'Disputa o gol', color: colors.primary },
  { dispensado: true, label: 'Joga na linha hoje', color: colors.teamA },
];

const TIER_OPTIONS: { tier: MemberTier; label: string; color: string }[] = [
  { tier: 'mensalista', label: 'Mensalista', color: colors.gold },
  { tier: 'diarista', label: 'Diarista', color: colors.teamA },
];

interface MemberActionsModalProps {
  visible: boolean;
  memberName: string;
  currentStatus: PlayerStatus | null;
  /** Only passed when the pelada's mensalistaMode is on — hides the tier row otherwise. */
  currentTier?: MemberTier;
  onClose: () => void;
  /** Devolve a mensagem de erro, `null` se gravou, ou `STATUS_CHANGE_HANDLED`
   *  quando a chamadora recusou a mudança e já avisou o dono por conta própria.
   *  Nesse caso o modal fecha calado: não empilha um "Não deu" por cima do
   *  aviso dela, e não segue para os passos de pós-confirmação. */
  onSetStatus?: (status: PlayerStatus, motivo?: string) => Promise<string | null>;
  onSetTier?: (tier: MemberTier) => Promise<string | null>;
  /** Só passado quando a pelada usa modo goleiro, o membro é goleiro e a cota
   *  de gol é maior que zero (GD-05) — fora disso a escolha não existe. */
  golDispensado?: boolean;
  onSetGolDispensado?: (dispensado: boolean) => Promise<string | null>;
  /** Como esta pelada chama o estado de espera. Ausente = "Fila de espera". */
  aguardandoLabel?: string;
  /** Só passado quando marcar "Confirmado" pode gerar uma baixa: pelada que
   *  cobra diária, membro diarista, e diária desta rodada ainda em aberto.
   *  Ausente = nada a perguntar, e o fluxo antigo segue igual. */
  diariaAPagar?: { valorLabel: string; onBaixa: () => Promise<string | null> };
  /** Só passado pra convidado — não aparece na lista de "Membros" (fica de
   *  fora dela de propósito), então esta é a única superfície onde dá pra
   *  tirá-lo antes de a diária ser baixada ou de expirar sozinho. Some do
   *  financeiro, do dia atual e de qualquer voto/estatística que ele já
   *  tenha recebido — mesmo efeito de "Remover membro" na lista normal. */
  onRemoveGuest?: () => void;
}

export function MemberActionsModal({
  visible,
  memberName,
  currentStatus,
  currentTier,
  onClose,
  onSetStatus,
  onSetTier,
  golDispensado,
  onSetGolDispensado,
  aguardandoLabel,
  diariaAPagar,
  onRemoveGuest,
}: MemberActionsModalProps) {
  const STATUS_OPTIONS = statusOptions(aguardandoLabel ?? 'Fila de espera');
  const [saving, setSaving] = useState(false);
  // Which button's spinner to actually show — `saving` alone disables every
  // button (still correct, blocks racing writes), but showing a spinner on
  // all of them at once reads as "everything is broken" instead of "this one
  // is working". Only the pressed option should visibly spin.
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const [leaveReasonOpen, setLeaveReasonOpen] = useState(false);

  async function commitStatus(status: PlayerStatus, motivo?: string) {
    if (!onSetStatus) return;
    setSaving(true);
    setPendingKey(`status:${status}`);
    const error = await onSetStatus(status, motivo);
    setSaving(false);
    setPendingKey(null);
    if (error === STATUS_CHANGE_HANDLED) {
      onClose();
      return;
    }
    if (error) {
      confirmAction('Não deu', error, 'OK', () => {});
      return;
    }
    // A baixa PERGUNTA, nunca lança sozinha (decisão do dono, 24/08): confirmar
    // presença e receber dinheiro são coisas diferentes, e um lançamento no
    // caixa que ninguém pediu vira estorno. Recusar é um caminho normal — a
    // pessoa fica confirmada devendo, e o Financeiro segue cobrando.
    if (status === 'confirmado' && diariaAPagar) {
      confirmAction(
        'Dar baixa na diária?',
        `${memberName} já está confirmado nesta rodada — isso não muda. A pergunta é só sobre o dinheiro: registrar o pagamento de ${diariaAPagar.valorLabel} agora?`,
        'Dar baixa',
        async () => {
          const baixaError = await diariaAPagar.onBaixa();
          if (baixaError) confirmAction('Não deu', baixaError, 'OK', () => {});
        },
        false,
        // Recusar é caminho normal, não desistência: sem rótulo próprio, o
        // "Cancelar" padrão faz parecer que a confirmação vai ser desfeita.
        'Deixar devendo'
      );
    }
    onClose();
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable accessibilityRole="button" style={styles.backdrop} onPress={onClose}>
        <Pressable accessibilityRole="button" style={styles.card} onPress={(e) => e.stopPropagation()}>
          <View pointerEvents="none" style={styles.accent} />
          <Text accessibilityRole="header" style={styles.title}>Gerenciar {memberName}</Text>
          {onSetStatus && (
            <>
          <Text style={styles.sectionLabel}>Status nesta rodada</Text>
          <View style={styles.statusRow}>
            {STATUS_OPTIONS.map((opt) => {
              const active = currentStatus === opt.status;
              return (
                <Pressable accessibilityRole="button"
                  key={opt.status}
                  disabled={saving}
                  style={[
                    styles.statusButton,
                    { borderColor: opt.color },
                    active && { backgroundColor: opt.color },
                  ]}
                  onPress={() => {
                    if (active) {
                      onClose();
                      return;
                    }
                    if (opt.status === 'desistiu') {
                      setLeaveReasonOpen(true);
                      return;
                    }
                    confirmAction(
                      'Confirmar alteração',
                      `Marcar ${memberName} como ${opt.label.toLowerCase()}?`,
                      'Confirmar',
                      () => commitStatus(opt.status)
                    );
                  }}
                >
                  {pendingKey === `status:${opt.status}` ? <ActivityIndicator size="small" color={colors.textPrimary} /> : <Text style={[styles.statusButtonText, active && styles.statusButtonTextActive]}>{opt.label}</Text>}
                </Pressable>
              );
            })}
          </View>
            </>
          )}

          {onSetTier && (
            <>
              <Text style={styles.sectionLabel}>Vínculo com esta pelada</Text>
              <Text style={styles.tierHint}>Mensalista vale para todas as rodadas; confirmar só informa se ele vai jogar nesta semana.</Text>
              <View style={styles.statusRow}>
                {TIER_OPTIONS.map((opt) => {
                  const active = currentTier === opt.tier;
                  return (
                    <Pressable accessibilityRole="button"
                      key={opt.tier}
                      disabled={saving}
                      style={[
                        styles.statusButton,
                        { borderColor: opt.color },
                        active && { backgroundColor: opt.color },
                      ]}
                      onPress={() => {
                        if (active) return;
                        confirmAction(
                          'Confirmar alteração',
                          `Marcar ${memberName} como ${opt.label.toLowerCase()}?`,
                          'Confirmar',
                          async () => {
                            setSaving(true);
                            setPendingKey(`tier:${opt.tier}`);
                            const error = await onSetTier(opt.tier);
                            setSaving(false);
                            setPendingKey(null);
                            if (error) confirmAction('Não deu', error, 'OK', () => {});
                          }
                        );
                      }}
                    >
                      {pendingKey === `tier:${opt.tier}` ? <ActivityIndicator size="small" color={colors.textPrimary} /> : <Text style={[styles.statusButtonText, active && styles.statusButtonTextActive]}>{opt.label}</Text>}
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          {onSetGolDispensado && (
            <>
              <Text style={styles.sectionLabel}>Função nesta rodada</Text>
              <Text style={styles.tierHint}>Vale só hoje — o cadastro continua dizendo que ele é goleiro. Quem sair da cota de gol libera a vaga pro próximo goleiro da fila.</Text>
              <View style={styles.statusRow}>
                {GOL_OPTIONS.map((opt) => {
                  const active = !!golDispensado === opt.dispensado;
                  return (
                    <Pressable accessibilityRole="button"
                      key={opt.label}
                      disabled={saving}
                      style={[
                        styles.statusButton,
                        { borderColor: opt.color },
                        active && { backgroundColor: opt.color },
                      ]}
                      onPress={() => {
                        if (active) return;
                        confirmAction(
                          'Confirmar alteração',
                          `${memberName} ${opt.dispensado ? 'joga na linha nesta rodada' : 'volta a disputar vaga de gol'}?`,
                          'Confirmar',
                          async () => {
                            setSaving(true);
                            setPendingKey(`gol:${opt.dispensado}`);
                            const error = await onSetGolDispensado(opt.dispensado);
                            setSaving(false);
                            setPendingKey(null);
                            if (error) confirmAction('Não deu', error, 'OK', () => {});
                          }
                        );
                      }}
                    >
                      {pendingKey === `gol:${opt.dispensado}` ? <ActivityIndicator size="small" color={colors.textPrimary} /> : <Text style={[styles.statusButtonText, active && styles.statusButtonTextActive]}>{opt.label}</Text>}
                    </Pressable>
                  );
                })}
              </View>
            </>
          )}

          {onRemoveGuest && (
            <Pressable accessibilityRole="button"
              style={styles.removeGuestButton}
              disabled={saving}
              onPress={() =>
                confirmAction(
                  'Remover convidado?',
                  `${memberName} sai da rodada de hoje, some do financeiro e qualquer nota que já tenha recebido no Tribunal é apagada. Rodada já arquivada antes de hoje pode manter o nome dele no histórico daquele dia — sem conta pra acessar, mas o registro passado não é reescrito.`,
                  'Remover',
                  () => {
                    onRemoveGuest();
                    onClose();
                  },
                  true
                )
              }
            >
              <Text style={styles.removeGuestButtonText}>Remover convidado</Text>
            </Pressable>
          )}

          <Pressable accessibilityRole="button" style={styles.cancelButton} disabled={saving} onPress={onClose}>
            <Text style={styles.cancelButtonText}>Cancelar</Text>
          </Pressable>
        </Pressable>
      </Pressable>
      <LeaveReasonModal
        visible={leaveReasonOpen}
        playerName={memberName}
        onClose={() => setLeaveReasonOpen(false)}
        onConfirm={(motivo) => {
          setLeaveReasonOpen(false);
          commitStatus('desistiu', motivo);
        }}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlay,
    justifyContent: 'center',
    padding: spacing.xl,
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: 10,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    overflow: 'hidden',
  },
  accent: { position: 'absolute', top: 0, left: 0, right: 0, height: 4, backgroundColor: colors.primary },
  title: { color: colors.textPrimary, fontFamily: typography.display, fontSize: 27, letterSpacing: 0.15, marginBottom: 4 },
  sectionLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '800', marginTop: 6, textTransform: 'uppercase' },
  tierHint: { color: colors.textMuted, fontSize: 12, lineHeight: 16, marginTop: -4 },
  statusRow: { flexDirection: 'row', gap: 6 },
  statusButton: {
    flex: 1,
    borderRadius: radii.md,
    paddingVertical: 10,
    borderWidth: 1,
    alignItems: 'center',
  },
  statusButtonText: { color: colors.textPrimary, fontSize: 12, fontWeight: '700' },
  statusButtonTextActive: { color: colors.bg, fontWeight: '900' },
  removeGuestButton: {
    marginTop: 4,
    borderRadius: radii.md,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: colors.danger,
    alignItems: 'center',
  },
  removeGuestButtonText: { color: colors.danger, fontSize: 12, fontWeight: '800' },
  cancelButton: { paddingVertical: 10, alignItems: 'center' },
  cancelButtonText: { color: colors.textSecondary, fontWeight: '700' },
});
