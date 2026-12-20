import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { colors, radii, spacing } from '@/src/theme/colors';
import { fontSizes } from '@/src/theme/typography';

export const ADMIN_PAGE_SIZE = 20;

type AdminListProps = {
  title: string;
  total: number;
  /** Zero-based, so `page * ADMIN_PAGE_SIZE` is the offset the RPC wants. */
  page: number;
  loading: boolean;
  error: boolean;
  /** Shown when there is genuinely nothing recorded. */
  emptyText: string;
  /** A filter is narrowing the list right now. Changes the empty message: "no
   *  results for this filter" and "nothing recorded at all" look identical on
   *  screen but mean opposite things, and confusing them costs an
   *  investigation into data that was there the whole time. */
  filtered: boolean;
  compact: boolean;
  filters?: ReactNode;
  onPageChange: (page: number) => void;
  children: ReactNode;
};

/**
 * One card, one long list, one pagination footer. Every long list in /admin
 * uses this — three lists paginated three different ways would drift, and the
 * admin would have to relearn each one.
 */
export function AdminList({ title, total, page, loading, error, emptyText, filtered, compact, filters, onPageChange, children }: AdminListProps) {
  const pageCount = Math.max(1, Math.ceil(total / ADMIN_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const first = total === 0 ? 0 : currentPage * ADMIN_PAGE_SIZE + 1;
  const last = Math.min(total, (currentPage + 1) * ADMIN_PAGE_SIZE);

  return (
    <View style={styles.card}>
      <View style={styles.head}>
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {total > 0 && <Text style={styles.total}>{total}</Text>}
      </View>
      {filters && <View style={[styles.filters, compact && styles.filtersCompact]}>{filters}</View>}
      {loading ? (
        <ActivityIndicator color={colors.primary} />
      ) : error ? (
        <Text style={styles.error}>Não foi possível carregar esta seção.</Text>
      ) : total === 0 ? (
        <Text style={styles.empty}>{filtered ? 'Nenhum resultado para este filtro. Sem filtro, pode haver dados.' : emptyText}</Text>
      ) : (
        <>
          {children}
          {pageCount > 1 && (
            <View style={styles.footer}>
              <PageButton label="‹" disabled={currentPage === 0} onPress={() => onPageChange(currentPage - 1)} />
              <Text style={styles.range}>{compact ? `${currentPage + 1}/${pageCount}` : `${first}–${last} de ${total} · página ${currentPage + 1} de ${pageCount}`}</Text>
              <PageButton label="›" disabled={currentPage >= pageCount - 1} onPress={() => onPageChange(currentPage + 1)} />
            </View>
          )}
        </>
      )}
    </View>
  );
}

function PageButton({ label, disabled, onPress }: { label: string; disabled: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.pageButton, disabled && styles.pageButtonDisabled]}>
      <Text style={[styles.pageButtonText, disabled && styles.pageButtonTextDisabled]}>{label}</Text>
    </Pressable>
  );
}

/** `null` is the "all" option — the RPCs treat a null filter as no filter. */
// `boolean` além de `string` porque os filtros de situação ("Abertos" /
// "Resolvidos") são de duas pontas: virar isso em `'aberto' | 'resolvido'` só
// pra caber no genérico obrigaria a traduzir o valor de volta em toda chamada.
export function AdminChips<T extends string | boolean>({ label, value, options, onChange }: {
  label: string;
  value: T | null;
  options: { value: T | null; label: string }[];
  onChange: (value: T | null) => void;
}) {
  return (
    <View style={styles.chipGroup}>
      <Text style={styles.chipLabel}>{label}</Text>
      <View style={styles.chipRow}>
        {options.map((option) => {
          const active = option.value === value;
          return (
            <Pressable key={option.label} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => onChange(option.value)} style={[styles.chip, active && styles.chipActive]}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function AdminSearch({ value, placeholder, onChange }: { value: string; placeholder: string; onChange: (value: string) => void }) {
  return (
    <View style={styles.chipGroup}>
      <Text style={styles.chipLabel}>Buscar</Text>
      <TextInput
        style={styles.search}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.md, padding: spacing.md },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.md },
  title: { color: colors.primary, fontSize: 12, fontWeight: '900', letterSpacing: .6, textTransform: 'uppercase' },
  total: { color: colors.textMuted, fontSize: 12, fontWeight: '800' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, marginBottom: spacing.sm },
  filtersCompact: { flexDirection: 'column', gap: spacing.sm },
  chipGroup: { gap: 5, minWidth: 0 },
  chipLabel: { color: colors.textMuted, fontSize: fontSizes.overline, fontWeight: '900', letterSpacing: .5, textTransform: 'uppercase' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  chip: { backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 5 },
  chipActive: { backgroundColor: colors.primaryMuted, borderColor: colors.primary },
  chipText: { color: colors.textSecondary, fontSize: fontSizes.caption, fontWeight: '800' },
  chipTextActive: { color: colors.primary },
  search: { color: colors.textPrimary, backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, fontSize: fontSizes.label, minWidth: 180, paddingHorizontal: spacing.sm, paddingVertical: 7 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, marginTop: spacing.sm, paddingTop: spacing.md },
  range: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  pageButton: { backgroundColor: colors.surfaceRaised, borderColor: colors.border, borderWidth: 1, borderRadius: radii.sm, minWidth: 40, alignItems: 'center', paddingVertical: 6 },
  pageButtonDisabled: { opacity: .4 },
  pageButtonText: { color: colors.primary, fontSize: 16, fontWeight: '900', lineHeight: 20 },
  pageButtonTextDisabled: { color: colors.textMuted },
  empty: { color: colors.textMuted, fontSize: fontSizes.label, lineHeight: 18 },
  error: { color: colors.danger, fontSize: fontSizes.label },
});
