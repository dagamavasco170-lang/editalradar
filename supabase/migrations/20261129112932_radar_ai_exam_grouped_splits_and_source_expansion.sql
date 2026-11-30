-- Register verified official exam/key pairs from FGV and correct same-contest leakage.
-- Global project authorization remains in radar_ai_training_authorizations.
-- This migration records official source endpoints; it does not claim the PDFs are already ingested.

with new_sources as (
  select *
  from (values
    (
      'FGV',
      'DATAPREV — Analista de Tecnologia da Informação — Administração e Governança — Tipo 1',
      2026,
      'Administração e Governança',
      'Analista de Tecnologia da Informação — Administração e Governança — Tipo 1',
      'https://conhecimento.fgv.br/concursos/dataprev26',
      'https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf',
      'https://conhecimento.fgv.br/sites/default/files/concursos/18.11-gabarito-definitivo_ajustado.pdf',
      'Prova objetiva oficial FGV, tipo 1, com 70 questões. O gabarito definitivo reúne múltiplos cargos/tipos; a ingestão deve parear o bloco exato de Administração e Governança antes da publicação.'
    ),
    (
      'FGV',
      'TCE-PE — Analista de Controle Externo — Contas Públicas — Tipo 1 (31/08/2025)',
      2025,
      'Contas Públicas',
      'Analista de Controle Externo — Contas Públicas — Tipo 1 — Turno Manhã',
      'https://conhecimento.fgv.br/concursos/tcepe',
      'https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf',
      'https://conhecimento.fgv.br/sites/default/files/concursos/gabarito_definitivo_tce-pe_retificado-17.07.2026.pdf',
      'Prova objetiva oficial FGV do dia 31/08/2025. O gabarito definitivo retificado contém blocos para vários cargos e tipos; a ingestão deve validar o bloco Analista de Controle Externo — Contas Públicas — 1 — Turno Manhã.'
    ),
    (
      'FGV',
      'CPNU 2 — Bloco Temático 1 — Seguridade Social — Tipo 1',
      2025,
      'Seguridade Social — Saúde, Assistência Social e Previdência Social',
      'Nível Superior — Bloco Temático 1 — Tipo 1 — Prova Branca',
      'https://conhecimento.fgv.br/cpnu2',
      'https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf',
      'https://conhecimento.fgv.br/sites/default/files/concursos/cpnu_gabarito_oficial_definitivo_retificado_21.11.2025.pdf',
      'Prova objetiva oficial FGV, bloco 1, tipo 1, com 90 questões. O gabarito definitivo retificado contém vários blocos e tipos; a ingestão deve parear exatamente Bloco Temático 1 — Tipo 1.'
    )
  ) as v(board,exam_name,exam_year,discipline,role_name,source_url,exam_url,answer_key_url,notes)
)
insert into public.study_exam_sources (
  board,exam_name,exam_year,discipline,role_name,source_url,exam_url,answer_key_url,notes,
  published,question_reuse_status,question_reuse_basis,question_reuse_proof_url,
  question_reuse_rights_holder,question_reuse_restrictions,question_reuse_review_notes
)
select
  s.board,s.exam_name,s.exam_year,s.discipline,s.role_name,s.source_url,s.exam_url,s.answer_key_url,s.notes,
  true,'approved','official_publication',s.source_url,'FGV',
  'A ingestão deve excluir documentos acessórios, resultados e provas discursivas; publicar apenas questões objetivas com correspondência exata entre caderno e gabarito. Itens que dependam de obra de terceiro, imagem, gráfico ou anexo seguem os filtros de quarentena já existentes.',
  'Fonte oficial FGV e vínculos diretos para caderno e gabarito definitivo verificados. O projeto utiliza a autorização global registrada pelo responsável; nenhuma identidade de revisor individual foi atribuída.'
from new_sources s
where not exists (
  select 1 from public.study_exam_sources existing
  where existing.board=s.board and existing.exam_name=s.exam_name and existing.exam_year=s.exam_year
);

-- All 554 currently curated imports are the same contest (PCPR/FGV 2026).
-- Put the whole contest in train until at least two more independent exams are ingested.
update public.radar_ai_training_examples e
set dataset_split='train',
    metadata=coalesce(e.metadata,'{}'::jsonb) ||
      jsonb_build_object(
        'exam_group_key','fgv|policia-civil-do-estado-do-parana|2026',
        'exam_board','FGV',
        'exam_name','Polícia Civil do Estado do Paraná',
        'exam_year',2026,
        'split_policy','contest_grouped; single-contest corpus retained in train'
      )
from public.study_exam_question_imports i
where e.source_question_id=i.published_question_id
  and e.curation_method='automated_quality_gate'
  and e.review_status='auto_approved'
  and i.status='published'
  and i.board='FGV'
  and i.exam_name='Polícia Civil do Estado do Paraná'
  and i.exam_year=2026;
