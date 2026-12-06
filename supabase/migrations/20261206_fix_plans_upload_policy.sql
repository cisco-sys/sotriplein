-- NO APLICADA. Revisar y ejecutar en el SQL Editor de Supabase (proyecto sotriplein).
--
-- Problema: la política storage "plans_pm_upload" compara la carpeta de la ruta con
-- (storage.foldername(p.name))[1], pero p.name es el NOMBRE DEL PROYECTO, no la ruta del archivo.
-- Resultado: ningún PM puede subir planos (solo admin, por la política plans_admin).
-- Corrección: usar la ruta del objeto (objects.name). Se conservan roles y comando de la política.

alter policy plans_pm_upload on storage.objects
with check (
  bucket_id = 'plans'
  and (select private.user_role()) = 'pm'::public.app_role
  and exists (
    select 1
    from public.projects p
    where p.id::text = (storage.foldername(objects.name))[1]
      and private.manages_project(p.id)
  )
);
