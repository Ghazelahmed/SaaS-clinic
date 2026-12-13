-- Run once in the Supabase SQL Editor. Creates the public bucket for clinic logos (PNG, JPG, WebP, max 2 MB).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('clinic-logos', 'clinic-logos', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;
