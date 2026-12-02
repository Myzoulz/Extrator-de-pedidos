alter table extrator.trabalhos
  add column ciclo integer not null default 1 check (ciclo > 0),
  add column falhou_em timestamptz;

create table extrator.trabalho_eventos (
  id bigint generated always as identity primary key,
  trabalho_id uuid not null references extrator.trabalhos (id),
  ciclo integer not null check (ciclo > 0),
  tentativa integer not null check (tentativa >= 0),
  evento text not null check (evento in (
    'reservado', 'reserva_expirada', 'retry_agendado', 'pausa_provedor',
    'concluido', 'falha', 'falha_anterior', 'reprocessado'
  )),
  registrado_em timestamptz not null,
  motivo_falha text,
  proxima_tentativa_em timestamptz
);

create index trabalho_eventos_trabalho_idx on extrator.trabalho_eventos (trabalho_id, id);
create index trabalhos_falhas_idx on extrator.trabalhos (falhou_em desc nulls last, id)
  where estado = 'falha';

insert into extrator.trabalho_eventos
  (trabalho_id, ciclo, tentativa, evento, registrado_em, motivo_falha)
select id, ciclo, tentativas, 'falha_anterior', clock_timestamp(), motivo_falha
from extrator.trabalhos where estado = 'falha';

create function extrator.registrar_evento_trabalho()
returns trigger language plpgsql as $$
declare
  instante timestamptz := clock_timestamp();
  tipo text;
  tentativa_evento integer := new.tentativas;
begin
  if old.estado = 'processando' and (
    (new.estado = 'processando' and new.reserva_token is distinct from old.reserva_token)
    or (new.estado = 'falha' and old.reserva_expira_em <= instante
        and new.motivo_falha = 'tentativas_esgotadas')
  ) then
    insert into extrator.trabalho_eventos
      (trabalho_id, ciclo, tentativa, evento, registrado_em)
    values (old.id, old.ciclo, old.tentativas, 'reserva_expirada', instante);
  end if;

  if new.ciclo > old.ciclo then
    tipo := 'reprocessado';
  elsif new.estado = 'processando' and new.reserva_token is distinct from old.reserva_token then
    tipo := 'reservado';
  elsif old.estado = 'processando' and new.estado = 'pendente' then
    tipo := case when new.tentativas < old.tentativas then 'pausa_provedor' else 'retry_agendado' end;
    tentativa_evento := old.tentativas;
  elsif old.estado <> new.estado and new.estado in ('concluido', 'falha') then
    tipo := new.estado;
  end if;

  if new.estado = 'falha' and old.estado <> 'falha' then
    new.falhou_em := instante;
  elsif new.estado <> 'falha' then
    new.falhou_em := null;
  end if;

  if tipo is not null then
    insert into extrator.trabalho_eventos
      (trabalho_id, ciclo, tentativa, evento, registrado_em, motivo_falha, proxima_tentativa_em)
    values
      (new.id, new.ciclo, tentativa_evento, tipo, instante, new.motivo_falha,
       case when tipo = 'retry_agendado' then new.proxima_tentativa_em end);
  end if;
  return new;
end;
$$;

create trigger trabalhos_registrar_evento
  before update on extrator.trabalhos
  for each row execute function extrator.registrar_evento_trabalho();
