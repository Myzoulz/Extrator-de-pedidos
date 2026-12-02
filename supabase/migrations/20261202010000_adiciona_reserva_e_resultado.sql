alter table extrator.trabalhos
  add column reserva_token uuid,
  add column reserva_expira_em timestamptz,
  add column pedido jsonb,
  add column motivo_falha text,
  add constraint trabalhos_reserva_completa
    check ((reserva_token is null) = (reserva_expira_em is null)),
  add constraint trabalhos_reserva_em_processamento
    check (reserva_token is null or estado = 'processando'),
  add constraint trabalhos_resultado_concluido
    check (pedido is null or estado = 'concluido'),
  add constraint trabalhos_motivo_em_falha
    check (motivo_falha is null or estado = 'falha');

create index trabalhos_fila_idx on extrator.trabalhos (criado_em, id)
  where estado in ('pendente', 'processando');
