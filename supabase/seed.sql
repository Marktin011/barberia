-- Datos iniciales editables desde el panel (servicios y horario habitual).
-- Se ejecuta una sola vez: no duplica si ya existen datos.
-- Los precios no se muestran a los clientes; solo se usan en el panel para estimar ingresos.
insert into public.services (name, description, duration_minutes, price_cents, sort_order)
select * from (values
  ('Corte de pelo',    'Tijera y máquina, con acabado de navaja en cuello y patillas.', 30, 1500, 10),
  ('Corte + barba',    'Corte completo y arreglo de barba con toalla caliente.',         60, 2500, 20),
  ('Arreglo de barba', 'Perfilado, recorte y cuidado de la barba con navaja.',           20, 1000, 30)
) as s(name, description, duration_minutes, price_cents, sort_order)
where not exists (select 1 from public.services);

-- Lunes a viernes 9:30–14:00 y 16:00–20:30 · sábados 9:30–14:00 · domingo cerrado.
insert into public.business_hours (weekday, opens_min, closes_min)
select * from (
  select d, 570, 840 from generate_series(1, 6) d
  union all
  select d, 960, 1230 from generate_series(1, 5) d
) h(weekday, opens_min, closes_min)
where not exists (select 1 from public.business_hours);
