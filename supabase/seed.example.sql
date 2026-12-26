-- Example: bootstrap your first admin user AFTER creating the user in
-- Supabase Dashboard -> Authentication -> Users -> Add user (Invite or Create).
-- Replace the placeholder UUID with the real auth.users.id from Supabase.
-- Do NOT commit real user emails or UUIDs.

insert into profiles (id, name, role)
values ('00000000-0000-0000-0000-000000000000', 'Example Admin', 'admin')
on conflict (id) do update set role = 'admin';
