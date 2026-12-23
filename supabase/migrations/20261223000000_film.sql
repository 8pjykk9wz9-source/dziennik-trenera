-- Film do ćwiczenia: podopieczny dostaje link razem z nazwą i opisem. Reszta funkcji bez zmian.
-- „create or replace” z tą samą sygnaturą zostawia dotychczasowe uprawnienia.
create or replace function public.podopieczny(k text, d text default null) returns jsonb language plpgsql stable security definer set search_path = '' as $$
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
      'name', coalesce(nullif(trim(e.data->>'shown'), ''), e.data->>'name'), 'how', nullif(trim(e.data->>'how'), ''), 'video', nullif(trim(e.data->>'video'), ''),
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
