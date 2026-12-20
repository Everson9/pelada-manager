-- Supabase Advisor: Function Search Path Mutable
-- Pin the resolution path for every function the Advisor identified.
alter function public.notif_recipients(uuid, uuid) set search_path = public;
alter function public.trg_reset_encerramento_warning() set search_path = public;
alter function public.is_pelada_pro(uuid) set search_path = public;
alter function public.is_member_pro(uuid) set search_path = public;
