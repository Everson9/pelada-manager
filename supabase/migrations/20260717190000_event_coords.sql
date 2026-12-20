-- Optional coordinates attached when the organizer picks an address-search
-- suggestion for the event's local, instead of typing freeform text. Used to
-- get accurate weather + map/directions instead of the Recife-wide fallback.
alter table events add column if not exists lat double precision;
alter table events add column if not exists lon double precision;
