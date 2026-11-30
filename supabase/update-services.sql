-- Para una base de datos que YA tiene los 4 servicios de ejemplo: deja solo
-- «Corte de pelo», «Corte + barba» y «Arreglo de barba». Ejecuta en el SQL Editor de Supabase.
-- (También puedes hacerlo desde el panel: Servicios → Editar / Archivar.)
update public.services set name = 'Corte de pelo', sort_order = 10 where name = 'Corte clásico';
update public.services set sort_order = 20 where name = 'Corte + barba';
update public.services set sort_order = 30 where name = 'Arreglo de barba';
update public.services set is_active = false where name = 'Degradado';
