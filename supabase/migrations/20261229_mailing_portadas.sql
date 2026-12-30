-- (2026-12-29) Mailing: portadas de los videos de las plantillas.
-- Reclamo de Ariel: «no se ve la imagen del video, se ve solamente esta imagen
-- vacía».
--
-- Bucket `mailing`: las imágenes que van dentro de los correos. Es PÚBLICO
-- porque el correo se abre fuera de la plataforma, sin sesión: quien lo recibe
-- tiene que poder ver la imagen. Solo guarda portadas de videos que ya se
-- comparten con los clientes; nadie más que el servidor (service_role) puede
-- subir, y solo JPG de hasta 2 MB. Aditiva e idempotente.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mailing', 'mailing', true, 2097152, array['image/jpeg'])
on conflict (id) do nothing;
