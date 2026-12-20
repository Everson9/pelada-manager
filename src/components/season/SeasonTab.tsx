import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';

import { BottomSheetModal } from '@/src/components/BottomSheetModal';
import { confirmAction } from '@/src/lib/confirm';
import {
  brToISO,
  currentSeason,
  formatPeriod,
  futureSeasons,
  isoToBR,
  pastSeasons,
  plural,
  type Season,
} from '@/src/lib/seasonCalendar';
import { countRoundsOutsideCalendar, todayISO, useSeasons } from '@/src/state/seasons';
import { colors, radii, spacing } from '@/src/theme/colors';
import { SeasonRetrospective } from './SeasonRetrospective';
import { SeasonWizard } from './SeasonWizard';
import { fontSizes } from '@/src/theme/typography';

function showError(message: string) {
  confirmAction('Não deu', message, 'OK', () => {});
}

/** Aba "Temporada" das Configurações da Pelada.
 *
 *  Diferente de todas as outras abas, esta NÃO é rascunho: cada ação chama a
 *  RPC na hora e recarrega do servidor, igual ao upload do brasão. Por isso
 *  ela não contribui com nada pro `draftByTab` do modal — se contribuísse,
 *  acenderia o ponto de "alteração não salva" por uma mudança que já está
 *  gravada, e o aviso de descartar passaria a mentir (ADM-08 da spec).
 *
 *  A vista base NUNCA cresce, não importa quanto tempo a pelada exista: só a
 *  temporada corrente fica sempre visível. Futuras e encerradas são um resumo
 *  ("N temporadas") que abre uma folha própria — senão uma pelada de anos
 *  acumula temporada encerrada atrás de temporada encerrada empurrando o
 *  rodapé de "Salvar" pra baixo da tela. Assistente e edição também viraram
 *  folha, pelo mesmo motivo. Erro de ação vira alerta, não bloco que fica. */
export function SeasonTab({ peladaId, canManage }: { peladaId: string; canManage: boolean }) {
  const { seasons, loading, error, planSeasons, saveSeason, deleteSeason, finishSeason, restampHistory, previewRestampCount, refresh } =
    useSeasons(peladaId);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [futureSheetOpen, setFutureSheetOpen] = useState(false);
  const [pastSheetOpen, setPastSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Season | null>(null);
  const [editName, setEditName] = useState('');
  const [editStarts, setEditStarts] = useState('');
  const [editEnds, setEditEnds] = useState('');
  const [busy, setBusy] = useState(false);
  const [orphanRounds, setOrphanRounds] = useState(0);

  const today = todayISO();
  const current = currentSeason(seasons, today);
  const past = pastSeasons(seasons, today);
  const future = futureSeasons(seasons, today);

  const loadOrphans = useCallback(async () => {
    setOrphanRounds(await countRoundsOutsideCalendar(peladaId));
  }, [peladaId]);

  useEffect(() => {
    void loadOrphans();
  }, [loadOrphans, seasons]);

  function startEditing(season: Season) {
    setFutureSheetOpen(false);
    setEditing(season);
    setEditName(season.name);
    setEditStarts(isoToBR(season.startsOn));
    setEditEnds(season.endsOn ? isoToBR(season.endsOn) : '');
  }

  async function submitEdit() {
    if (!editing || busy) return;
    const startsOn = brToISO(editStarts);
    const endsOn = editEnds.trim() ? brToISO(editEnds) : null;
    if (!startsOn || (editEnds.trim() && !endsOn)) {
      showError('Data inválida — use DD/MM/AAAA.');
      return;
    }
    setBusy(true);
    const result = await saveSeason({ seasonId: editing.id, name: editName, startsOn, endsOn });
    setBusy(false);
    if (result.error) {
      showError(result.error);
      return;
    }
    setEditing(null);
    // Mexer nas datas não recarimba histórico sozinho: a rodada guarda a
    // temporada em que foi finalizada, e reescrever isso em silêncio mudaria
    // o campeão de uma temporada passada sem ninguém pedir (REGRA-02b).
    if (result.roundsWouldMove > 0) askRestamp(result.roundsWouldMove);
  }

  function askRestamp(rounds: number) {
    confirmAction(
      'Aplicar às rodadas já finalizadas?',
      `${plural(rounds, 'rodada passa', 'rodadas passam')} a contar em outra temporada com esse calendário. Sem aplicar, ${rounds === 1 ? 'ela continua' : 'elas continuam'} onde ${rounds === 1 ? 'está' : 'estão'}.`,
      'Aplicar',
      async () => {
        const result = await restampHistory();
        if (result.error) showError(result.error);
        await Promise.all([refresh(), loadOrphans()]);
      }
    );
  }

  function askDelete(season: Season) {
    confirmAction(
      'Apagar temporada?',
      `Remove "${season.name}" do calendário. Só funciona quando ela não tem nenhuma rodada gravada — se tiver, o servidor recusa e diz quantas.`,
      'Apagar',
      async () => {
        setBusy(true);
        const deleteError = await deleteSeason(season.id);
        setBusy(false);
        if (deleteError) {
          showError(deleteError);
          return;
        }
        if (editing?.id === season.id) setEditing(null);
      },
      true
    );
  }

  function askFinish(season: Season) {
    confirmAction(
      'Encerrar agora?',
      `A temporada "${season.name}" terminaria em ${season.endsOn ? isoToBR(season.endsOn) : 'data aberta'}. Encerrando agora, a data de fim passa a ser hoje e o ranking dela fica congelado.`,
      'Encerrar',
      async () => {
        setBusy(true);
        const finishError = await finishSeason(season.id);
        setBusy(false);
        if (finishError) showError(finishError);
      },
      true
    );
  }

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.hint}>
        A temporada é definida por datas: a rodada entra automaticamente na temporada do calendário que contém o dia em
        que ela foi finalizada. Ninguém precisa lembrar de virar nada.
      </Text>

      {!!error && (
        <View style={styles.errorRow}>
          <Ionicons name="alert-circle" size={15} color={colors.danger} />
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      {orphanRounds > 0 && (
        <View style={styles.warnRow}>
          <Ionicons name="information-circle-outline" size={16} color={colors.gold} />
          <Text style={styles.warnText}>
            {plural(orphanRounds, 'rodada está', 'rodadas estão')} fora do calendário e {orphanRounds === 1 ? 'aparece' : 'aparecem'} só
            no histórico completo.
            {canManage ? ' Ajuste as datas e aplique o recarimbo para incluí-las.' : ''}
          </Text>
        </View>
      )}

      <SeasonRow
        label="AGORA"
        season={current}
        emptyText="Hoje não está dentro de nenhuma temporada."
        canManage={canManage}
        onEdit={startEditing}
        onFinish={askFinish}
        onDelete={askDelete}
      />

      {future.length > 0 && (
        <Pressable accessibilityRole="button" style={styles.summaryRow} onPress={() => setFutureSheetOpen(true)}>
          <Ionicons name="calendar-outline" size={16} color={colors.primary} />
          <Text style={styles.summaryText}>{plural(future.length, 'próxima temporada', 'próximas temporadas')}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </Pressable>
      )}

      {past.length > 0 && (
        <Pressable accessibilityRole="button" style={styles.summaryRow} onPress={() => setPastSheetOpen(true)}>
          <Ionicons name="trophy-outline" size={16} color={colors.gold} />
          <Text style={styles.summaryText}>{plural(past.length, 'temporada encerrada', 'temporadas encerradas')}</Text>
          <Ionicons name="chevron-forward" size={16} color={colors.textMuted} />
        </Pressable>
      )}

      {canManage && (
        <Pressable accessibilityRole="button" style={styles.action} onPress={() => setWizardOpen(true)}>
          <Ionicons name="calendar-outline" size={16} color={colors.primary} />
          <Text style={styles.actionText}>{seasons.length === 0 ? 'Montar calendário' : 'Adicionar temporadas'}</Text>
        </Pressable>
      )}

      <BottomSheetModal visible={futureSheetOpen} title="Próximas temporadas" onClose={() => setFutureSheetOpen(false)}>
        {future.map((season) => (
          <SeasonRow key={season.id} season={season} canManage={canManage} onEdit={startEditing} onDelete={askDelete} bare />
        ))}
      </BottomSheetModal>

      <BottomSheetModal visible={pastSheetOpen} title="Temporadas encerradas" onClose={() => setPastSheetOpen(false)}>
        <View style={{ gap: spacing.md, paddingBottom: spacing.sm }}>
          {past.map((season) => (
            <View key={season.id} style={{ gap: spacing.xs }}>
              <SeasonRetrospective season={season} />
              {canManage && (
                <Pressable accessibilityRole="button" style={styles.deleteRow} onPress={() => askDelete(season)}>
                  <Ionicons name="trash-outline" size={14} color={colors.danger} />
                  <Text style={styles.deleteRowText}>Apagar temporada</Text>
                </Pressable>
              )}
            </View>
          ))}
        </View>
      </BottomSheetModal>

      <BottomSheetModal
        visible={wizardOpen}
        title={seasons.length === 0 ? 'Montar calendário' : 'Adicionar temporadas'}
        onClose={() => setWizardOpen(false)}
      >
        <SeasonWizard
          existing={seasons}
          today={today}
          onCancel={() => setWizardOpen(false)}
          onConfirm={async (drafts) => {
            const planError = await planSeasons(drafts);
            if (planError) return planError;
            setWizardOpen(false);
            // Diferente de ajustar uma temporada existente, montar o
            // calendário do zero não tinha essa prévia: pelada com rodada
            // antiga e um calendário novo cobrindo aquelas datas ficava com a
            // rodada órfã até alguém entrar em "Ajustar" só pra disparar o
            // recarimbo.
            const rounds = await previewRestampCount();
            if (rounds > 0) askRestamp(rounds);
            return null;
          }}
        />
      </BottomSheetModal>

      <BottomSheetModal
        visible={!!editing}
        title={editing ? `Ajustar "${editing.name}"` : ''}
        onClose={() => setEditing(null)}
        scroll={false}
      >
        <TextInput
          style={styles.input}
          value={editName}
          onChangeText={setEditName}
          placeholder="Nome da temporada"
          placeholderTextColor={colors.textMuted}
        />
        <View style={styles.dateRow}>
          <TextInput
            style={styles.dateInput}
            value={editStarts}
            onChangeText={setEditStarts}
            placeholder="Início DD/MM/AAAA"
            placeholderTextColor={colors.textMuted}
            keyboardType="numbers-and-punctuation"
          />
          <TextInput
            style={styles.dateInput}
            value={editEnds}
            onChangeText={setEditEnds}
            placeholder="Fim DD/MM/AAAA"
            placeholderTextColor={colors.textMuted}
            keyboardType="numbers-and-punctuation"
          />
        </View>
        <Pressable accessibilityRole="button" style={[styles.primaryButton, busy && styles.primaryButtonDisabled]} onPress={submitEdit} disabled={busy}>
          {busy ? <ActivityIndicator size="small" color={colors.bg} /> : <Text style={styles.primaryButtonText}>Salvar temporada</Text>}
        </Pressable>
        {editing && (
          <Pressable accessibilityRole="button" style={styles.deleteRow} onPress={() => askDelete(editing)}>
            <Ionicons name="trash-outline" size={14} color={colors.danger} />
            <Text style={styles.deleteRowText}>Apagar temporada</Text>
          </Pressable>
        )}
      </BottomSheetModal>
    </View>
  );
}

function SeasonRow({
  season,
  label,
  emptyText,
  canManage,
  onEdit,
  onFinish,
  onDelete,
  bare = false,
}: {
  season: Season | null;
  label?: string;
  emptyText?: string;
  canManage: boolean;
  onEdit: (season: Season) => void;
  onFinish?: (season: Season) => void;
  onDelete?: (season: Season) => void;
  /** true dentro de uma folha, que já tem seu próprio fundo — evita cartão
   *  dentro de cartão. */
  bare?: boolean;
}) {
  if (!season) {
    return (
      <View style={bare ? styles.bareRow : styles.card}>
        {!!label && <Text style={styles.groupLabel}>{label}</Text>}
        <Text style={styles.emptyText}>{emptyText}</Text>
      </View>
    );
  }
  return (
    <View style={bare ? styles.bareRow : styles.card}>
      {!!label && <Text style={styles.groupLabel}>{label}</Text>}
      <Text style={styles.seasonName} numberOfLines={1}>
        {season.name}
      </Text>
      <Text style={styles.seasonPeriod}>{formatPeriod(season.startsOn, season.endsOn)}</Text>
      {canManage && (
        <View style={styles.rowActions}>
          <Pressable accessibilityRole="button" style={styles.action} onPress={() => onEdit(season)}>
            <Ionicons name="create-outline" size={15} color={colors.primary} />
            <Text style={styles.actionText}>Ajustar</Text>
          </Pressable>
          {!!onFinish && (
            <Pressable accessibilityRole="button" style={styles.action} onPress={() => onFinish(season)}>
              <Ionicons name="flag-outline" size={15} color={colors.gold} />
              <Text style={[styles.actionText, { color: colors.gold }]}>Encerrar agora</Text>
            </Pressable>
          )}
          {!!onDelete && (
            <Pressable accessibilityRole="button" style={styles.action} onPress={() => onDelete(season)}>
              <Ionicons name="trash-outline" size={15} color={colors.danger} />
              <Text style={[styles.actionText, { color: colors.danger }]}>Apagar</Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.sm },
  centered: { paddingVertical: spacing.xl, alignItems: 'center' },
  hint: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  card: {
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.md,
    gap: 2,
  },
  bareRow: { paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 2 },
  groupLabel: { color: colors.textMuted, fontSize: fontSizes.caption, fontWeight: '900', letterSpacing: 1.2 },
  seasonName: { color: colors.textPrimary, fontSize: fontSizes.body, fontWeight: '900', marginTop: 2 },
  seasonPeriod: { color: colors.textSecondary, fontSize: 12 },
  emptyText: { color: colors.textSecondary, fontSize: fontSizes.label, marginTop: 2 },
  rowActions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginTop: spacing.xs },
  action: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8 },
  actionText: { color: colors.primary, fontSize: fontSizes.label, fontWeight: '800' },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    backgroundColor: colors.surfaceRaised,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  summaryText: { flex: 1, color: colors.textPrimary, fontSize: fontSizes.label, fontWeight: '800' },
  warnRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 7,
    backgroundColor: colors.goldMuted,
    borderRadius: radii.md,
    padding: spacing.sm,
  },
  warnText: { color: colors.textSecondary, fontSize: 12, flex: 1, lineHeight: 17 },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  errorText: { color: colors.danger, fontSize: 12, flex: 1, lineHeight: 17 },
  input: {
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 12,
    paddingVertical: 11,
    color: colors.textPrimary,
    fontSize: 14,
    marginBottom: spacing.sm,
  },
  dateRow: { flexDirection: 'row', gap: spacing.xs, marginBottom: spacing.sm },
  dateInput: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 10,
    paddingVertical: 10,
    color: colors.textPrimary,
    fontSize: fontSizes.label,
  },
  primaryButton: { backgroundColor: colors.primary, borderRadius: radii.md, paddingVertical: 13, alignItems: 'center' },
  primaryButtonDisabled: { opacity: 0.6 },
  primaryButtonText: { color: colors.bg, fontSize: 14, fontWeight: '900' },
  deleteRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: spacing.sm },
  deleteRowText: { color: colors.danger, fontSize: 12, fontWeight: '800' },
});
