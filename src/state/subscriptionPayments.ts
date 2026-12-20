import { useCallback, useEffect, useRef, useState } from 'react';
import { supabase } from '@/src/lib/supabase';

/** Uma linha do extrato — uma cobrança gerada pela Asaas pra essa
 *  assinatura, do jeito que o webhook (`asaas-webhook`) foi gravando os
 *  eventos PAYMENT_*. */
export interface SubscriptionPayment {
  id: string;
  value: number;
  netValue: number | null;
  status: string;
  billingType: string | null;
  dueDate: string | null;
  paymentDate: string | null;
  invoiceUrl: string | null;
}

interface PaymentRow {
  id: string;
  value: number;
  net_value: number | null;
  status: string;
  billing_type: string | null;
  due_date: string | null;
  payment_date: string | null;
  invoice_url: string | null;
}

function fromRow(row: PaymentRow): SubscriptionPayment {
  return {
    id: row.id,
    value: row.value,
    netValue: row.net_value,
    status: row.status,
    billingType: row.billing_type,
    dueDate: row.due_date,
    paymentDate: row.payment_date,
    invoiceUrl: row.invoice_url,
  };
}

/** Extrato de cobranças — read model separado do `AppState` (mesmo padrão de
 *  `useMural`/`useSeasons`): dado financeiro pessoal, não faz parte do
 *  snapshot offline-first da pelada. */
export function useSubscriptionPayments(scope: 'pelada' | 'member', scopeId: string | null) {
  const [payments, setPayments] = useState<SubscriptionPayment[]>([]);
  const [loading, setLoading] = useState(true);
  const alvoRef = useRef<string>(`${scope}:${scopeId ?? ''}`);
  alvoRef.current = `${scope}:${scopeId ?? ''}`;

  const refresh = useCallback(async () => {
    if (!scopeId) {
      setPayments([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    const pedidoPara = `${scope}:${scopeId}`;
    const { data } = await supabase
      .from('subscription_payments')
      .select('id, value, net_value, status, billing_type, due_date, payment_date, invoice_url')
      .eq('scope', scope)
      .eq('scope_id', scopeId)
      .order('due_date', { ascending: false });
    // Trocou de alvo enquanto a resposta viajava: extrato de OUTRA assinatura.
    if (alvoRef.current !== pedidoPara) return;
    setPayments(((data ?? []) as PaymentRow[]).map(fromRow));
    setLoading(false);
  }, [scope, scopeId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { payments, loading, refresh };
}
