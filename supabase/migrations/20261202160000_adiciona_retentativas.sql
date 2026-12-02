alter table extrator.trabalhos
  add column tentativas integer not null default 0 check (tentativas >= 0),
  add column proxima_tentativa_em timestamptz not null default now();
