-- Card image presentation is independent from the account avatar.
-- Keeping only framing settings avoids duplicating each uploaded photo.
alter table profiles
  add column if not exists card_photo_enabled boolean not null default true,
  add column if not exists card_photo_scale numeric not null default 1
    check (card_photo_scale between 1 and 2.2),
  add column if not exists card_photo_position_x numeric not null default 0
    check (card_photo_position_x between -36 and 36),
  add column if not exists card_photo_position_y numeric not null default 0
    check (card_photo_position_y between -36 and 36);
