-- Schedule v9 : réglages du point mort (CA nécessaire). Ré-exécutable sans risque.
alter table public.reglages add column if not exists charges_fixes numeric(10,2) not null default 0;   -- par mois, hors personnel
alter table public.reglages add column if not exists taux_matiere numeric(5,2) not null default 30;   -- % du CA HT
alter table public.reglages add column if not exists taux_variables numeric(5,2) not null default 5;  -- % du CA HT (commissions CB, emballages…)
alter table public.reglages add column if not exists tva_moyenne numeric(5,2) not null default 10;    -- pour afficher le CA TTC
