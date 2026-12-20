-- Whether the goalkeeper stays pinned to a team for as long as it keeps
-- winning (default, matches the original behavior) or gets redrawn from the
-- goleiro pool after every match, win or lose. Organizer-configurable now.
alter table peladas add column if not exists goleiro_fixo boolean not null default true;
