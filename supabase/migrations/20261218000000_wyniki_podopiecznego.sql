-- Wyniki, które podopieczny zapisuje sam. Osobna skrzynka: podopieczny nie pisze do danych trenera.
-- Aplikacja trenera pobiera stąd wyniki i zamienia je w zwykły trening w historii.
create sequence public.wyniki_seq;
create table public.wyniki (
  user_id uuid not null references auth.users (id) on delete cascade,
  client_id text not null,
  id text not null check (id ~ '^[A-Za-z0-9-]{8,64}$'),
  data jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 60000),
  seq bigint not null,
  primary key (user_id, id)
);
create index wyniki_seq_idx on public.wyniki (user_id, seq);
alter table public.wyniki enable row level security;
revoke all on public.wyniki from anon, authenticated;
revoke all on sequence public.wyniki_seq from anon, authenticated;

-- Dostęp po kluczu z linku: wspólne dla odczytu i zapisu.
create function public.dostep_z_klucza(k text, out user_id uuid, out client_id text) language plpgsql stable security definer set search_path = '' as $$
begin
  select d.user_id, d.client_id into user_id, client_id from public.dostepy d
    where d.hash = encode(sha256(convert_to(coalesce(k, ''), 'UTF8')), 'hex') and d.revoked_at is null;
  if not found or not exists (select 1 from public.docs c where c.user_id = dostep_z_klucza.user_id and c.col = 'clients'
      and c.id = dostep_z_klucza.client_id and not coalesce((c.data->>'deleted')::boolean, false)) then
    raise exception 'link nie działa' using errcode = '28000';
  end if;
end $$;
revoke all on function public.dostep_z_klucza(text) from public, anon, authenticated;

-- Podopieczny zapisuje wyniki jednego treningu. Cały trening naraz: telefon wysyła swoją aktualną wersję.
create function public.podopieczny_zapisz(k text, w jsonb) returns bigint language plpgsql security definer set search_path = '' as $$
declare a record; n bigint; wid text := w->>'id'; old record;
begin
  select * into a from public.dostep_z_klucza(k);
  if jsonb_typeof(w) <> 'object' or wid is null or wid !~ '^[A-Za-z0-9-]{8,64}$' or jsonb_typeof(w->'planId') <> 'string'
      or jsonb_typeof(w->'startedAt') <> 'number' or jsonb_typeof(w->'blocks') <> 'array' or jsonb_typeof(w->'sets') <> 'object'
      or exists (select 1 from jsonb_array_elements(w->'blocks') b where jsonb_typeof(b) <> 'object' or jsonb_typeof(b->'items') <> 'array')
      or exists (select 1 from jsonb_array_elements(w->'blocks') b, jsonb_array_elements(b->'items') i where jsonb_typeof(i) <> 'object' or jsonb_typeof(i->'exId') <> 'string')
      or length(w::text) > 50000 then
    raise exception 'zły zapis' using errcode = '22023';
  end if;
  -- Ten sam numer co trening trenera: nie nadpisujemy go.
  if exists (select 1 from public.docs s where s.user_id = a.user_id and s.col = 'sessions' and s.id = wid and coalesce(s.data->>'from', '') <> 'client'
      and not coalesce((s.data->>'deleted')::boolean, false)) then
    raise exception 'zły zapis' using errcode = '22023';
  end if;
  select r.client_id into old from public.wyniki r where r.user_id = a.user_id and r.id = wid;
  if found and old.client_id <> a.client_id then raise exception 'zły zapis' using errcode = '22023'; end if;
  -- Nowy trening tylko z wysłanego planu. Zaczęty wcześniej da się dokończyć, nawet gdy trener cofnie wysłanie.
  if not found and not exists (select 1 from public.docs p where p.user_id = a.user_id and p.col = 'plans' and p.id = w->>'planId'
      and p.data->>'clientId' = a.client_id and jsonb_typeof(p.data->'sentAt') = 'number' and not coalesce((p.data->>'deleted')::boolean, false)) then
    raise exception 'trener cofnął ten trening' using errcode = 'P0001';
  end if;
  -- Ograniczenie na wypadek, gdyby link wpadł w niepowołane ręce: najwyżej 1000 treningów na podopiecznego.
  if not found and (select count(*) from public.wyniki r where r.user_id = a.user_id and r.client_id = a.client_id) >= 1000 then
    raise exception 'za dużo zapisów' using errcode = '22023';
  end if;
  -- Trening usunięty przez trenera z historii nie wraca.
  if exists (select 1 from public.docs s where s.user_id = a.user_id and s.col = 'sessions' and s.id = wid and coalesce((s.data->>'deleted')::boolean, false)) then
    raise exception 'trener usunął ten trening' using errcode = 'P0001';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(a.user_id::text, 1));
  n := nextval('public.wyniki_seq');
  insert into public.wyniki (user_id, client_id, id, data, seq) values (a.user_id, a.client_id, wid, w || jsonb_build_object('clientId', a.client_id), n)
    on conflict (user_id, id) do update set data = excluded.data, seq = excluded.seq;
  return n;
end $$;

-- Trener pobiera nowe wyniki swoich podopiecznych, po kolei.
create function public.wyniki_pobierz(after bigint, lim int) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('seq', t.seq, 'data', t.data) order by t.seq), '[]')
  from (select seq, data from public.wyniki where user_id = auth.uid() and seq > after order by seq limit least(greatest(lim, 1), 100)) t
$$;

-- Odczyt podopiecznego jak wcześniej, plus jego własne wyniki (żeby po zmianie telefonu widział, co zrobił)
-- i krok ciężaru, potrzebny do przycisków plus i minus.
create or replace function public.podopieczny(k text) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a record; plans jsonb; ex jsonb; nm text; mine jsonb;
begin
  select * into a from public.dostep_z_klucza(k);
  select split_part(trim(c.data->>'name'), ' ', 1) into nm from public.docs c where c.user_id = a.user_id and c.col = 'clients' and c.id = a.client_id;

  select coalesce(jsonb_agg(r.data order by r.seq), '[]') into mine from public.wyniki r
    where r.user_id = a.user_id and r.client_id = a.client_id
      and not exists (select 1 from public.docs s where s.user_id = a.user_id and s.col = 'sessions' and s.id = r.id and coalesce((s.data->>'deleted')::boolean, false));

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
      'measure', e.data->'measure', 'weight', e.data->'weight', 'unit', e.data->'unit', 'perSide', e.data->'perSide', 'step', e.data->'step')), '{}') into ex
  from public.docs e
  where e.user_id = a.user_id and e.col = 'exercises'
    and e.id in (select jsonb_array_elements(jsonb_array_elements(pl->'blocks')->'items')->>'exId' from jsonb_array_elements(plans) pl
                 -- ćwiczenia z planów, z których podopieczny robił treningi (tylko jego planów)
                 union select jsonb_array_elements(jsonb_array_elements(q.data->'blocks')->'items')->>'exId' from public.docs q
                   where q.user_id = a.user_id and q.col = 'plans' and q.data->>'clientId' = a.client_id and jsonb_typeof(q.data->'blocks') = 'array'
                     and q.id in (select m->>'planId' from jsonb_array_elements(mine) m));

  return jsonb_build_object('name', nm, 'plans', plans, 'ex', ex, 'mine', mine);
end $$;

revoke all on function public.podopieczny_zapisz(text, jsonb), public.wyniki_pobierz(bigint, int) from public, anon, authenticated;
grant execute on function public.podopieczny_zapisz(text, jsonb) to anon, authenticated;
grant execute on function public.wyniki_pobierz(bigint, int) to authenticated;
