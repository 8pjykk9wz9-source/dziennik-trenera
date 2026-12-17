-- Zgoda i PIN podopiecznego. Link sam już nie wystarcza:
-- przy pierwszym otwarciu podopieczny zgadza się na przetwarzanie danych o zdrowiu i ustawia PIN.
-- Telefon, na którym to zrobił (albo wpisał PIN), dostaje własny klucz urządzenia i dalej PIN-u nie potrzebuje.
-- Po 5 błędnych PIN-ach link się blokuje. Wycofanie zgody wyłącza link.
alter table public.dostepy add column pin text, add column pin_salt text, add column proby int not null default 0,
  add column zgoda_at timestamptz, add column zgoda text, add column wycofana_at timestamptz;
create table public.urzadzenia (
  hash text primary key,
  dostep text not null references public.dostepy (hash) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.urzadzenia enable row level security;
revoke all on public.urzadzenia from anon, authenticated;

create function public.skrot(x text) returns text language sql immutable set search_path = '' as $$
  select encode(sha256(convert_to(coalesce(x, ''), 'UTF8')), 'hex')
$$;
create function public.losowy() returns text language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '')
$$;
create function public.nowe_urzadzenie(h text) returns text language plpgsql security definer set search_path = '' as $$
declare t text := public.losowy();
begin
  insert into public.urzadzenia (hash, dostep) values (public.skrot(t), h);
  return t;
end $$;

-- Link działa i ten telefon jest znany.
create function public.dostep_urzadzenie(k text, d text, out user_id uuid, out client_id text) language plpgsql stable security definer set search_path = '' as $$
begin
  select * into user_id, client_id from public.dostep_z_klucza(k);
  if not exists (select 1 from public.urzadzenia u where u.hash = public.skrot(d) and u.dostep = public.skrot(k)) then
    raise exception 'potrzebny PIN' using errcode = '28P01';
  end if;
end $$;

-- Pierwsze otwarcie: zgoda i PIN.
create function public.podopieczny_start(k text, pin text, zgoda text) returns text language plpgsql security definer set search_path = '' as $$
declare a record; s text := public.losowy();
begin
  select * into a from public.dostep_z_klucza(k);
  if coalesce(pin, '') !~ '^[0-9]{4,6}$' then raise exception 'PIN to 4 do 6 cyfr' using errcode = '22023'; end if;
  if coalesce(zgoda, '') !~ '^v[0-9]+$' then raise exception 'brak zgody' using errcode = '22023'; end if;
  update public.dostepy set pin = public.skrot(s || podopieczny_start.pin), pin_salt = s, zgoda_at = now(), zgoda = podopieczny_start.zgoda, proby = 0
    where hash = public.skrot(k) and dostepy.pin is null;
  if not found then raise exception 'PIN jest już ustawiony' using errcode = 'P0001'; end if;
  return public.nowe_urzadzenie(public.skrot(k));
end $$;

-- Nowy telefon: PIN. Zwraca klucz urządzenia albo liczbę pozostałych prób (błąd nie może cofnąć licznika).
-- Najpierw blokada wiersza, dopiero potem sprawdzenie: równoległe próby czekają w kolejce i widzą blokadę.
-- Licznik nie zeruje się po dobrym PIN-ie: link ma razem najwyżej 5 błędnych prób.
create function public.podopieczny_pin(k text, pin text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  select * into r from public.dostepy where hash = public.skrot(k) and revoked_at is null for update;
  if not found then raise exception 'link nie działa' using errcode = '28000'; end if;
  perform public.dostep_z_klucza(k);
  if r.pin is null then return jsonb_build_object('stan', 'nowy'); end if;
  if r.pin = public.skrot(r.pin_salt || coalesce(podopieczny_pin.pin, '')) then
    return jsonb_build_object('d', public.nowe_urzadzenie(r.hash));
  end if;
  update public.dostepy set proby = proby + 1, revoked_at = case when proby + 1 >= 5 then coalesce(revoked_at, now()) else revoked_at end where hash = r.hash;
  return jsonb_build_object('zostalo', greatest(0, 4 - r.proby));
end $$;

-- Podopieczny wycofuje zgodę: link przestaje działać, trener to widzi.
create function public.podopieczny_wycofaj(k text, d text) returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.dostep_urzadzenie(k, d);
  update public.dostepy set wycofana_at = now(), revoked_at = now() where hash = public.skrot(k);
end $$;

-- Trener widzi stan linku: zgoda, PIN, blokada, wycofanie.
create function public.dostep_stan(client text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('od', (extract(epoch from d.created_at) * 1000)::bigint, 'zgoda', (extract(epoch from d.zgoda_at) * 1000)::bigint,
    'pin', d.pin is not null, 'zablokowany', d.proby >= 5, 'wycofana', (extract(epoch from d.wycofana_at) * 1000)::bigint,
    'odebrany', (extract(epoch from d.revoked_at) * 1000)::bigint)
  from public.dostepy d where d.user_id = auth.uid() and d.client_id = client order by d.created_at desc limit 1
$$;

drop function public.podopieczny(text);
drop function public.podopieczny_zapisz(text, jsonb);

create function public.podopieczny_zapisz(k text, w jsonb, d text default null) returns bigint language plpgsql security definer set search_path = '' as $$
declare a record; n bigint; wid text := w->>'id'; old record;
begin
  select * into a from public.dostep_urzadzenie(k, d);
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

create function public.podopieczny(k text, d text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a record; plans jsonb; ex jsonb; nm text; mine jsonb; rany jsonb; dst record;
begin
  select * into a from public.dostep_z_klucza(k);
  select split_part(trim(c.data->>'name'), ' ', 1) into nm from public.docs c where c.user_id = a.user_id and c.col = 'clients' and c.id = a.client_id;
  select * into dst from public.dostepy where hash = public.skrot(k);
  -- Pierwsze otwarcie: najpierw zgoda i PIN. Nowe urządzenie: najpierw PIN. Do tego czasu tylko imię.
  if dst.pin is null then return jsonb_build_object('stan', 'nowy', 'name', nm); end if;
  if not exists (select 1 from public.urzadzenia u where u.hash = public.skrot(d) and u.dostep = dst.hash) then
    return jsonb_build_object('stan', 'pin', 'name', nm);
  end if;
  -- Aktywne kontuzje: tylko numer i opis, żeby zapytać o ból po treningu.
  select coalesce(jsonb_agg(jsonb_build_object('id', x->>'id', 'text', x->>'text') order by x->>'since'), '[]') into rany
  from public.docs c, jsonb_array_elements(case when jsonb_typeof(c.data->'injuries') = 'array' then c.data->'injuries' else '[]' end) x
  where c.user_id = a.user_id and c.col = 'clients' and c.id = a.client_id
    and x->>'status' = 'active' and not coalesce((x->>'gone')::boolean, false) and jsonb_typeof(x->'id') = 'string';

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

  return jsonb_build_object('stan', 'ok', 'name', nm, 'plans', plans, 'ex', ex, 'mine', mine, 'rany', rany, 'zgoda', (extract(epoch from dst.zgoda_at) * 1000)::bigint);
end $$;

revoke all on function public.skrot(text), public.losowy(), public.nowe_urzadzenie(text), public.dostep_urzadzenie(text, text),
  public.podopieczny_start(text, text, text), public.podopieczny_pin(text, text), public.podopieczny_wycofaj(text, text),
  public.dostep_stan(text), public.podopieczny(text, text), public.podopieczny_zapisz(text, jsonb, text) from public, anon, authenticated;
grant execute on function public.podopieczny_start(text, text, text), public.podopieczny_pin(text, text), public.podopieczny_wycofaj(text, text),
  public.podopieczny(text, text), public.podopieczny_zapisz(text, jsonb, text) to anon, authenticated;
grant execute on function public.dostep_stan(text) to authenticated;
