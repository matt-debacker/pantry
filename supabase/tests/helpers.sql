-- Assertion helpers shared by the *-check.sql files. Included with \ir.

-- Expects `statement` to fail with an error containing `expected`.
create or replace function pg_temp.expect_error(statement text, expected text)
returns void language plpgsql as $$
begin
  execute statement;
  raise exception 'Expected "%" to fail with "%", but it succeeded', statement, expected;
exception
  when others then
    if sqlerrm like 'Expected "%' then raise; end if;
    if position(expected in sqlerrm) = 0 then
      raise exception 'Expected "%" to fail with "%", got "%"', statement, expected, sqlerrm;
    end if;
end;
$$;

-- Expects `statement` (an update or delete) to touch no rows.
create or replace function pg_temp.expect_no_rows(statement text)
returns void language plpgsql as $$
declare
  touched int;
begin
  execute statement;
  get diagnostics touched = row_count;
  assert touched = 0, format('Expected "%s" to touch no rows, touched %s', statement, touched);
end;
$$;

grant execute on all functions in schema pg_temp to authenticated, anon;
