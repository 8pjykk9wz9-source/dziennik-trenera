-- Każdy wiersz to jeden dokument trenera: podopieczny, ćwiczenie, plan albo trening.
create sequence public.docs_seq;
create table public.docs (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  col text not null check (col in ('clients', 'exercises', 'plans', 'sessions')),
  id text not null check (length(id) between 1 and 64),
  data jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 1000000),
  seq bigint not null,
  primary key (user_id, col, id)
);
create index docs_user_seq on public.docs (user_id, seq);

-- Trener widzi i zmienia tylko swoje dane. Kasowania nie ma: usunięcie to znacznik w dokumencie.
alter table public.docs enable row level security;
create policy "swoje: odczyt" on public.docs for select to authenticated using (user_id = (select auth.uid()));
create policy "swoje: dodanie" on public.docs for insert to authenticated with check (user_id = (select auth.uid()));
create policy "swoje: zmiana" on public.docs for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.docs from anon, authenticated;
revoke all on sequence public.docs_seq from anon, authenticated;
grant select, insert, update on public.docs to authenticated;
grant usage on sequence public.docs_seq to authenticated;

-- Zapis z kontrolą wersji: "base" to numer wersji, którą telefon znał. Gdy w chmurze jest inna,
-- nic nie nadpisujemy, tylko oddajemy ją telefonowi, a on łączy obie i próbuje ponownie.
create function public.push(docs jsonb) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  uid uuid := auth.uid(); d jsonb; cur record; n bigint; res jsonb := '[]';
begin
  if uid is null then raise exception 'brak logowania' using errcode = '42501'; end if;
  -- Zapisy jednego trenera idą po kolei, więc numery wersji rosną w kolejności zatwierdzania.
  perform pg_advisory_xact_lock(hashtextextended(uid::text, 0));
  for d in select value from jsonb_array_elements(docs) loop
    select t.seq, t.data into cur from public.docs t where t.user_id = uid and t.col = d->>'col' and t.id = d->'data'->>'id';
    if found and cur.seq <> coalesce((d->>'base')::bigint, 0) then
      res := res || jsonb_build_object('ok', false, 'col', d->>'col', 'seq', cur.seq, 'data', cur.data);
    else
      n := nextval('public.docs_seq');
      insert into public.docs (user_id, col, id, data, seq) values (uid, d->>'col', d->'data'->>'id', d->'data', n)
        on conflict (user_id, col, id) do update set data = excluded.data, seq = excluded.seq;
      res := res || jsonb_build_object('ok', true, 'col', d->>'col', 'seq', n, 'id', d->'data'->>'id', 'at', d->'data'->'updatedAt');
    end if;
  end loop;
  return res;
end $$;
create function public.pull(after bigint, lim int) returns jsonb language sql stable security invoker set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('col', t.col, 'seq', t.seq, 'data', t.data) order by t.seq), '[]')
  from (select col, seq, data from public.docs where user_id = (select auth.uid()) and seq > after order by seq limit least(lim, 500)) t
$$;
revoke all on function public.push(jsonb), public.pull(bigint, int) from public, anon;
grant execute on function public.push(jsonb), public.pull(bigint, int) to authenticated;
