-- Fase 4: "Limpar notificações" needs a client-side delete path. The
-- original migration deliberately left delete out (only SECURITY DEFINER
-- triggers wrote rows) — this only lets a user delete their OWN rows, which
-- doesn't touch that trust boundary (no forging, no reading/deleting others').
create policy "delete own notifications" on notifications for delete
  using (user_id = auth.uid());
