-- A full rectangular profile photo clashes with the card frame. New and
-- existing cards start clean; the owner explicitly opts in after framing it.
alter table profiles alter column card_photo_enabled set default false;
update profiles set card_photo_enabled = false where card_photo_enabled = true;
