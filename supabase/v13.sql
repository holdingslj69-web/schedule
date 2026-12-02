-- Schedule v13 : accusé de réception de la DPAE joint au registre (espace de stockage privé, administrateurs uniquement).
-- Ré-exécutable sans risque.
alter table public.registre add column if not exists dpae_fichier text not null default '' check (char_length(dpae_fichier) <= 300);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('registre', 'registre', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
on conflict (id) do update set public = false, file_size_limit = 5242880;

-- Chemin du fichier = <id de la ligne du registre>/<nom du fichier>
create or replace function public.acces_registre_fichier(p_nom text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare rid uuid;
begin
  begin rid := split_part(p_nom, '/', 1)::uuid; exception when others then return false; end;
  return public.est_admin() and exists (select 1 from registre r where r.id = rid and r.owner_id = public.mon_etablissement());
end $$;
revoke all on function public.acces_registre_fichier(text) from public, anon;
grant execute on function public.acces_registre_fichier(text) to authenticated;

drop policy if exists "registre_fichier_lecture" on storage.objects;
create policy "registre_fichier_lecture" on storage.objects for select to authenticated
  using (bucket_id = 'registre' and public.acces_registre_fichier(name));
drop policy if exists "registre_fichier_depot" on storage.objects;
create policy "registre_fichier_depot" on storage.objects for insert to authenticated
  with check (bucket_id = 'registre' and public.acces_registre_fichier(name));
-- Pas de suppression : la preuve de la DPAE est conservée avec le registre.
