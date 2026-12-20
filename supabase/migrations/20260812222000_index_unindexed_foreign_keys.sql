-- Supabase Advisor: Unindexed foreign keys
--
-- Create an index for every public foreign key whose referencing columns are
-- not already the leading columns of a valid, non-partial index. This is
-- idempotent and preserves existing indexes that have custom names.
do $$
declare
  foreign_key record;
  index_name text;
  created_count integer := 0;
begin
  for foreign_key in
    select
      constraint_record.conname as constraint_name,
      constraint_record.conrelid as table_oid,
      table_schema.nspname as schema_name,
      table_record.relname as table_name,
      constraint_record.conkey as column_numbers,
      string_agg(column_record.attname, '_' order by key_column.ordinality) as column_names
    from pg_constraint constraint_record
    join pg_class table_record on table_record.oid = constraint_record.conrelid
    join pg_namespace table_schema on table_schema.oid = table_record.relnamespace
    join lateral unnest(constraint_record.conkey) with ordinality as key_column(column_number, ordinality) on true
    join pg_attribute column_record
      on column_record.attrelid = constraint_record.conrelid
      and column_record.attnum = key_column.column_number
    where constraint_record.contype = 'f'
      and table_schema.nspname = 'public'
    group by constraint_record.conname, constraint_record.conrelid, table_schema.nspname,
             table_record.relname, constraint_record.conkey
  loop
    if not exists (
      select 1
      from pg_index existing_index
      where existing_index.indrelid = foreign_key.table_oid
        and existing_index.indisvalid
        and existing_index.indpred is null
        and (array(select unnest(existing_index.indkey::smallint[])))[1:cardinality(foreign_key.column_numbers)]
          = foreign_key.column_numbers
    ) then
      index_name := left(
        format('idx_%s_%s_fk', foreign_key.table_name, foreign_key.column_names),
        55
      ) || '_' || substring(md5(foreign_key.constraint_name) for 7);

      execute format(
        'create index %I on %I.%I (%s)',
        index_name,
        foreign_key.schema_name,
        foreign_key.table_name,
        (
          select string_agg(format('%I', attribute_record.attname), ', ' order by key_column.ordinality)
          from unnest(foreign_key.column_numbers) with ordinality as key_column(column_number, ordinality)
          join pg_attribute attribute_record
            on attribute_record.attrelid = foreign_key.table_oid
            and attribute_record.attnum = key_column.column_number
        )
      );
      created_count := created_count + 1;
    end if;
  end loop;

  raise notice 'Created % indexes for previously unindexed foreign keys.', created_count;
end;
$$;
