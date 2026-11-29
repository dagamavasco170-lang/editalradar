-- Align source records with the role labels used in the official answer-key sections.
update public.study_exam_sources
set exam_name='DATAPREV 2026 — Concurso para a Empresa de Tecnologia e Informações da Previdência',
    role_name='Administração e Governança',
    discipline='Administração e Governança',
    notes='Prova objetiva Tipo 1 da especialidade Administração e Governança, identificada na página oficial da FGV. O gabarito definitivo consolidado contém seções Administração e Governança - 1 a 4; parear exclusivamente a seção 1 com o caderno Tipo 1.',
    question_reuse_review_notes='Caderno Tipo 1 e gabarito oficial definitivo FGV associados pela seção específica. Autorização global do projeto registrada no ledger Radar AI.',
    updated_at=now()
where source_url='https://conhecimento.fgv.br/concursos/dataprev26'
  and exam_url='https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf';

update public.study_exam_sources
set exam_name='Tribunal de Contas do Estado de Pernambuco — Concurso 2025',
    role_name='Analista de Controle Externo — Contas Públicas',
    discipline='Contas Públicas',
    notes='Prova objetiva de 31/08/2025, Analista de Controle Externo — Contas Públicas, Tipo 1. O gabarito definitivo retificado contém seções por cargo, tipo e turno; parear exclusivamente Analista de Controle Externo - Contas Públicas - 1 - Turno Manhã.',
    question_reuse_review_notes='Caderno objetivo Tipo 1 e gabarito definitivo retificado localizados na página oficial. Autorização global do projeto registrada no ledger Radar AI.',
    updated_at=now()
where source_url='https://conhecimento.fgv.br/concursos/tcepe'
  and exam_url='https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf';

update public.study_exam_sources
set exam_name='Concurso Público Nacional Unificado 2 — Edição 2025',
    role_name='Bloco Temático 1 — Seguridade Social — Saúde, Assistência Social e Previdência Social',
    discipline='Seguridade Social — Saúde, Assistência Social e Previdência Social',
    notes='Prova objetiva Tipo 1 do Bloco Temático 1 — Seguridade Social. O gabarito definitivo retificado é separado por bloco e tipo; parear exclusivamente Bloco Temático 1 — Seguridade Social — Saúde, Assistência Social e Previdência Social — TIPO 1.',
    question_reuse_review_notes='Caderno objetivo e gabarito definitivo publicados pela FGV. Autorização global do projeto registrada no ledger Radar AI.',
    updated_at=now()
where source_url='https://conhecimento.fgv.br/cpnu2'
  and exam_url='https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf';
