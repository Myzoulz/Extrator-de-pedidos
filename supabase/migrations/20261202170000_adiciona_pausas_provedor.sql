create table extrator.pausas_provedor (
  provedor text primary key,
  motivo text not null check (motivo in ('cota_diaria', 'credencial_invalida')),
  pausado_em timestamptz not null default now(),
  retomar_em timestamptz,
  check ((motivo = 'credencial_invalida') = (retomar_em is null))
);
