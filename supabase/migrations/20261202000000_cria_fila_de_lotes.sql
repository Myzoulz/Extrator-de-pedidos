create schema extrator;

create table extrator.lotes (
  id uuid primary key default gen_random_uuid(),
  criado_em timestamptz not null default now()
);

create table extrator.trabalhos (
  id uuid primary key default gen_random_uuid(),
  origem varchar(100) not null check (btrim(origem) <> ''),
  id_mensagem varchar(255) not null check (btrim(id_mensagem) <> ''),
  texto text not null check (char_length(btrim(texto)) between 1 and 4000),
  estado text not null default 'pendente'
    check (estado in ('pendente', 'processando', 'concluido', 'falha')),
  criado_em timestamptz not null default now(),
  constraint trabalhos_mensagem_unica unique (origem, id_mensagem)
);

create table extrator.lote_trabalhos (
  lote_id uuid not null references extrator.lotes (id) on delete cascade,
  trabalho_id uuid not null references extrator.trabalhos (id),
  posicao integer not null check (posicao > 0),
  primary key (lote_id, trabalho_id),
  unique (lote_id, posicao)
);
