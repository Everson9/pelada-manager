export type UsageStatus = 'healthy' | 'warning' | 'danger' | 'unknown';

export function usageStatus(used: number, limit: number | null): UsageStatus {
  if (!Number.isFinite(used) || limit === null || !Number.isFinite(limit) || limit <= 0) return 'unknown';
  const ratio = used / limit;
  if (ratio >= 0.8) return 'danger';
  if (ratio >= 0.5) return 'warning';
  return 'healthy';
}

export function usagePercent(used: number, limit: number | null): number {
  if (limit === null || !Number.isFinite(limit) || limit <= 0) return 0;
  return Math.min(100, Math.max(0, Math.round((used / limit) * 100)));
}

export function formatUsage(value: number, unit: string): string {
  if (unit === 'bytes') {
    if (value >= 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
    return `${Math.max(0, value / (1024 * 1024)).toFixed(value >= 10 * 1024 * 1024 ? 0 : 1)} MB`;
  }
  return new Intl.NumberFormat('pt-BR').format(Math.round(value));
}

export function formatRelativeDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'data indisponível';
  return date.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}
