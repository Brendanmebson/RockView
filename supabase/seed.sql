-- Optional starter data: the six districts.
insert into public.districts (name, district_number) values
  ('Festac District', 1),
  ('Ikeja District', 2),
  ('Lekki District', 3),
  ('Surulere District', 4),
  ('Victoria Island District', 5),
  ('Yaba District', 6)
on conflict (district_number) do nothing;

-- Promote your first admin (sign up through the app first, then run this in
-- the SQL editor; it works there because the editor has no signed-in user):
--   update public.profiles set role = 'admin',
--     district_id = null, area_supervisor_id = null, zonal_supervisor_id = null, cith_centre_id = null
--   where email = 'you@example.com';
