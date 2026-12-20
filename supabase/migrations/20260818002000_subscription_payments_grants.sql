-- subscription_payments é escrito só pelo webhook (service role); authenticated só lê via RLS.
revoke insert, update, delete, truncate, references, trigger on subscription_payments from anon, authenticated;
