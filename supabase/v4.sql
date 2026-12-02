-- Schedule v4 : droits de la fonction serveur sur les tables.
-- Le projet a été créé sans « droits automatiques sur les nouvelles tables » :
-- il faut donc les donner explicitement au rôle de service (utilisé uniquement côté serveur).
grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
