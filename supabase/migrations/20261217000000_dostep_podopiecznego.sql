-- Osobisty link podopiecznego. Ta tabela trzyma tylko skrót klucza (sha256). Sam klucz jest w profilu podopiecznego
-- trenera (public.docs, chroniony jak reszta jego danych), żeby trener mógł wysłać ten sam link z drugiego urządzenia.
-- Jeden podopieczny ma najwyżej jeden działający link: nowy unieważnia stary.
create table public.dostepy (
  hash text primary key check (hash ~ '^[0-9a-f]{64}$'),
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
create index dostepy_klient on public.dostepy (user_id, client_id) where revoked_at is null;
-- Nikt nie czyta tej tabeli wprost. Wszystko idzie przez funkcje niżej.
alter table public.dostepy enable row level security;
revoke all on public.dostepy from anon, authenticated;

-- Trener daje dostęp swojemu podopiecznemu.
create function public.dostep_daj(client text, h text) returns bigint language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'brak logowania' using errcode = '42501'; end if;
  if not exists (select 1 from public.docs d where d.user_id = uid and d.col = 'clients' and d.id = client and not coalesce((d.data->>'deleted')::boolean, false)) then
    raise exception 'nie ma takiego podopiecznego w chmurze' using errcode = 'P0002';
  end if;
  update public.dostepy set revoked_at = now() where user_id = uid and client_id = client and revoked_at is null;
  insert into public.dostepy (hash, user_id, client_id) values (h, uid, client);
  return (extract(epoch from now()) * 1000)::bigint; -- czas serwera, żeby zegary urządzeń nie myliły kolejności
end $$;

-- Trener odbiera dostęp: stary link przestaje działać od razu.
create function public.dostep_odbierz(client text) returns bigint language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'brak logowania' using errcode = '42501'; end if;
  update public.dostepy set revoked_at = now() where user_id = auth.uid() and client_id = client and revoked_at is null;
  return (extract(epoch from now()) * 1000)::bigint;
end $$;

-- Podopieczny po kluczu z linku dostaje tylko: swoje imię, treningi, które trener mu wysłał, i opis użytych ćwiczeń.
-- Bez telefonu, e-maila, notatek, kontuzji, historii i danych innych osób.
create function public.podopieczny(k text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a record; plans jsonb; ex jsonb; nm text;
begin
  select d.user_id, d.client_id into a from public.dostepy d
    where d.hash = encode(sha256(convert_to(coalesce(k, ''), 'UTF8')), 'hex') and d.revoked_at is null;
  if not found then raise exception 'link nie działa' using errcode = '28000'; end if;
  select split_part(trim(c.data->>'name'), ' ', 1) into nm from public.docs c
    where c.user_id = a.user_id and c.col = 'clients' and c.id = a.client_id and not coalesce((c.data->>'deleted')::boolean, false);
  if not found then raise exception 'link nie działa' using errcode = '28000'; end if;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', p.data->>'id', 'name', p.data->>'name', 'title', p.data->>'title', 'sentAt', p.data->'sentAt',
      'doneAt', (select min((s.data->>'startedAt')::numeric::bigint) from public.docs s where s.user_id = a.user_id and s.col = 'sessions' and jsonb_typeof(s.data->'startedAt') = 'number'
                 and s.data->>'planId' = p.data->>'id' and s.data->>'clientId' = a.client_id and not coalesce((s.data->>'deleted')::boolean, false)),
      'blocks', (select coalesce(jsonb_agg(jsonb_build_object('section', b->'section', 'sets', b->'sets', 'rest', b->'rest',
          'items', (select coalesce(jsonb_agg(jsonb_build_object('exId', i->'exId', 'amount', i->'amount', 'secs', i->'secs', 'load', i->'load', 'goal', i->'goal', 'note', i->'note') order by io), '[]')
                    from jsonb_array_elements(b->'items') with ordinality as x(i, io))) order by bo), '[]')
        from jsonb_array_elements(p.data->'blocks') with ordinality as y(b, bo))
    ) order by (p.data->>'sentAt')::numeric desc), '[]') into plans
  from public.docs p
  where p.user_id = a.user_id and p.col = 'plans' and p.data->>'clientId' = a.client_id
    and jsonb_typeof(p.data->'sentAt') = 'number' and jsonb_typeof(p.data->'blocks') = 'array' and not coalesce((p.data->>'deleted')::boolean, false);

  select coalesce(jsonb_object_agg(e.id, jsonb_build_object(
      'name', coalesce(nullif(trim(e.data->>'shown'), ''), e.data->>'name'), 'how', nullif(trim(e.data->>'how'), ''),
      'measure', e.data->'measure', 'weight', e.data->'weight', 'unit', e.data->'unit', 'perSide', e.data->'perSide')), '{}') into ex
  from public.docs e
  where e.user_id = a.user_id and e.col = 'exercises'
    and e.id in (select jsonb_array_elements(jsonb_array_elements(pl->'blocks')->'items')->>'exId' from jsonb_array_elements(plans) pl);

  return jsonb_build_object('name', nm, 'plans', plans, 'ex', ex);
end $$;

revoke all on function public.dostep_daj(text, text), public.dostep_odbierz(text), public.podopieczny(text) from public, anon, authenticated;
grant execute on function public.dostep_daj(text, text), public.dostep_odbierz(text) to authenticated;
grant execute on function public.podopieczny(text) to anon, authenticated;
