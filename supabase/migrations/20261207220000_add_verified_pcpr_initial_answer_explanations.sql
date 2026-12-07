-- Replace generic key-reference placeholders with original explanations.
-- Scope: the exact official PCPR Tipo 1 PDF and unpublished review rows.
-- Snapshot every question and answer before the explanation-only backfill.
-- The migration asserts below that no question field or answer-key field changes.
create temporary table _pcpr_initial_question_snapshot as
select id, to_jsonb(questions) as row_data
from public.study_questions;

create temporary table _pcpr_initial_answer_snapshot as
select id, question_id, to_jsonb(answers) as row_data
from public.study_question_answers;

with verified_explanations as (
    select *
    from (
        values
        (
            1,
            'd',
            'O texto primeiro expõe como o golpe funciona e'
            || ' ' || 'apresenta sinais de sua ocorrência. Em seguida, a'
            || ' ' || 'lista de dicas orienta o leitor a adotar medidas'
            || ' ' || 'concretas de proteção. Por isso, combina exposição de'
            || ' ' || 'características com orientação prática.'
        ),
        (
            2,
            'b',
            'Os verbos no infinitivo introduzem, em enumeração'
            || ' ' || 'paralela, as atribuições da Secretaria. Cada item'
            || ' ' || 'acrescenta uma competência ao conjunto, sem indicar'
            || ' ' || 'ações já concluídas nem uma sequência cronológica de'
            || ' ' || 'etapas.'
        ),
        (
            4,
            'e',
            'Na norma-padrão, “acarretar” é transitivo direto:'
            || ' ' || 'acarreta-se algo, sem a preposição “em”. A construção'
            || ' ' || '“provocar um grande desastre ambiental” mantém a'
            || ' ' || 'relação de causa e consequência e corrige a regência.'
        ),
        (
            6,
            'b',
            '“Devidos” retoma a enumeração “o profissionalismo, a'
            || ' ' || 'atenção e o cuidado”. Como os substantivos coordenados'
            || ' ' || 'têm gêneros diferentes, o adjetivo vai para o'
            || ' ' || 'masculino plural, conforme a regra geral de'
            || ' ' || 'concordância.'
        ),
        (
            7,
            'd',
            'Em “favorável à adoção”, a preposição exigida por'
            || ' ' || '“favorável a” se contrai com o artigo feminino de “a'
            || ' ' || 'adoção”: a + a = à. As demais opções não apresentam'
            || ' ' || 'essa combinação: há substantivo masculino plural,'
            || ' ' || 'verbo no infinitivo ou pronome.'
        ),
        (
            8,
            'e',
            '“Naine Terena” é o núcleo do sujeito; “curadora,'
            || ' ' || 'artista e educadora” é uma expressão explicativa'
            || ' ' || 'intercalada. “Juntamente com a equipe do MUPA” indica'
            || ' ' || 'companhia, mas não transforma a expressão em sujeito'
            || ' ' || 'composto. Por isso, o verbo permanece no singular.'
        ),
        (
            10,
            'a',
            'As expressões “deve começar”, “são fundamentais” e “é'
            || ' ' || 'essencial” destacam a necessidade e a importância de'
            || ' ' || 'ações educativas e preventivas para reduzir os riscos'
            || ' ' || 'da combinação de álcool e direção. Não afirmam que as'
            || ' ' || 'medidas sejam uma obrigação legal nem garantem a'
            || ' ' || 'eliminação dos acidentes.'
        ),
        (
            11,
            'd',
            'A primeira pessoa do plural aproxima o enunciador dos'
            || ' ' || 'grupos envolvidos e constrói uma perspectiva coletiva'
            || ' ' || 'sobre os problemas e as ações de segurança pública. O'
            || ' ' || 'texto apresenta o enfrentamento da criminalidade como'
            || ' ' || 'responsabilidade compartilhada, não restrita aos'
            || ' ' || 'autores do Plano.'
        ),
        (
            14,
            'd',
            'Ao tratar a sorte como habilidade, o texto sugere que'
            || ' ' || 'a pessoa poderia aperfeiçoá-la pela prática. Essa'
            || ' ' || 'crença alimenta a expectativa de que apostar'
            || ' ' || 'repetidamente aumentará as chances de sucesso,'
            || ' ' || 'favorecendo a transformação do jogo em hábito e,'
            || ' ' || 'potencialmente, em vício.'
        ),
        (
            15,
            'b',
            'O título usa “amplia” no presente do indicativo e'
            || ' ' || 'resume a descoberta de forma afirmativa. Já “poderiam'
            || ' ' || 'se estender” expressa possibilidade e cautela,'
            || ' ' || 'mostrando que o resultado é uma estimativa científica,'
            || ' ' || 'não uma afirmação de certeza absoluta.'
        ),
        (
            16,
            'b',
            'O segundo parágrafo apresenta a amostra, explica como'
            || ' ' || 'os períodos de sono foram comparados e descreve os'
            || ' ' || 'instrumentos e as variáveis acompanhadas. Assim,'
            || ' ' || 'detalha os procedimentos metodológicos que fundamentam'
            || ' ' || 'os resultados resumidos anteriormente.'
        ),
        (
            17,
            'c',
            'As expressões gramaticais são usadas poeticamente, não'
            || ' ' || 'como definições técnicas. “Objeto sujeito” e a'
            || ' ' || 'passagem do presente ao pretérito perfeito funcionam'
            || ' ' || 'como imagens da criação do verso e da transformação da'
            || ' ' || 'experiência presente em lembrança.'
        ),
        (
            18,
            'a',
            'O texto é formado predominantemente por frases curtas,'
            || ' ' || 'períodos simples e fragmentos (“Ao vivo ou por'
            || ' ' || 'telefone”, “E a gente ia lá comprar”). Essa construção'
            || ' ' || 'produz ritmo coloquial e fragmentado, em vez de'
            || ' ' || 'períodos longos com subordinação.'
        ),
        (
            19,
            'c',
            'A notícia retoma a exposição e Dalton Trevisan por'
            || ' ' || 'expressões relacionadas e equivalentes, como “mostra”,'
            || ' ' || '“ações”, “autor” e “maior contista brasileiro”. Essa'
            || ' ' || 'retomada lexical recupera referentes já apresentados e'
            || ' ' || 'mantém a continuidade temática.'
        ),
        (
            20,
            'a',
            'A função conativa busca influenciar o destinatário. No'
            || ' ' || 'horóscopo, o imperativo “Celebre as suas pequenas'
            || ' ' || 'vitórias” dirige uma orientação diretamente ao leitor,'
            || ' ' || 'enquanto a apresentação visual organiza e destaca os'
            || ' ' || 'apelos da mensagem.'
        ),
        (
            22,
            'e',
            'A personagem é construída por referências'
            || ' ' || 'reconhecíveis a outros textos: o Espírito Santo,'
            || ' ' || 'associado à ideia de tudo ver e saber, e o Lobo Mau,'
            || ' ' || 'retomado pela descrição dos olhos, ouvidos e boca'
            || ' ' || 'grandes. O diálogo com essas figuras de outras'
            || ' ' || 'narrativas caracteriza a intertextualidade.'
        ),
        (
            23,
            'c',
            'O texto apresenta a escassez de órgãos e mostra que a'
            || ' ' || 'distribuição não pode depender livremente do mecanismo'
            || ' ' || 'de preços, pois há limites éticos e legais. A pergunta'
            || ' ' || 'final formula justamente o problema de alocar um'
            || ' ' || 'recurso escasso buscando eficiência sem ignorar esses'
            || ' ' || 'limites.'
        ),
        (
            24,
            'e',
            'A personificação do tédio como “velho amigo” e a'
            || ' ' || 'medida inusitada em “banhos” transformam a espera da'
            || ' ' || 'viagem em lembrança afetiva e bem-humorada. A cena é'
            || ' ' || 'narrada a partir da experiência das crianças, para'
            || ' ' || 'quem a resposta do pai torna o tempo mais concreto e'
            || ' ' || 'divertido.'
        ),
        (
            26,
            'd',
            'Se seis equipamentos concluem o lote em oito horas, o'
            || ' ' || 'trabalho total equivale a 48 equipamento-horas. Nas'
            || ' ' || 'duas primeiras horas, os seis realizam 12'
            || ' ' || 'equipamento-horas; restam 36. Com quatro equipamentos,'
            || ' ' || 'são necessárias mais nove horas. Somando as duas horas'
            || ' ' || 'iniciais, o total é 11 horas.'
        ),
        (
            27,
            'c',
            'Sem restrição, as cinco pessoas podem formar 5! = 120'
            || ' ' || 'filas. Quando Ana e Bruno ficam juntos, eles formam um'
            || ' ' || 'bloco: há 4! maneiras de ordenar o bloco e os outros'
            || ' ' || 'três candidatos, e duas ordens internas para o par,'
            || ' ' || 'totalizando 48. Logo, sem ficarem consecutivos, há 120'
            || ' ' || '− 48 = 72 filas.'
        ),
        (
            28,
            'b',
            'As condições admitem três ordens: A-B-C-D-E, A-D-B-C-E'
            || ' ' || 'e A-D-E-B-C. Em todas, A aparece antes de B e E, C vem'
            || ' ' || 'imediatamente após B, D não ocupa uma extremidade e E'
            || ' ' || 'aparece depois de D. Portanto, são três'
            || ' ' || 'possibilidades.'
        ),
        (
            29,
            'a',
            'A proposição tem a forma “Se P, então Q”, em que P é'
            || ' ' || '“Carlos não estava de plantão ou a viatura estava em'
            || ' ' || 'manutenção” e Q é “a operação foi adiada”. A'
            || ' ' || 'contrapositiva é “Se não Q, então não P”: se a'
            || ' ' || 'operação não foi adiada, Carlos estava de plantão e a'
            || ' ' || 'viatura não estava em manutenção.'
        ),
        (
            31,
            'a',
            'A expansão da cafeicultura paulista e mineira'
            || ' ' || 'encontrou no Norte do Paraná terras férteis de terra'
            || ' ' || 'roxa, enquanto áreas antigas, como o Vale do Paraíba,'
            || ' ' || 'já apresentavam desgaste do solo. A busca por novas'
            || ' ' || 'áreas adequadas ao cultivo favoreceu a migração e a'
            || ' ' || 'ocupação da região.'
        ),
        (
            33,
            'd',
            'O Fandango Caiçara é uma manifestação cultural'
            || ' ' || 'imaterial que reúne música, dança e práticas'
            || ' ' || 'comunitárias, inclusive mutirões ligados à pesca e à'
            || ' ' || 'agricultura. As outras alternativas descrevem'
            || ' ' || 'patrimônio material ou atribuem origens e'
            || ' ' || 'características inadequadas.'
        ),
        (
            34,
            'e',
            'As três afirmativas estão corretas: o IDH pode ser'
            || ' ' || 'comparado com mortes violentas; a renda pode ser'
            || ' ' || 'analisada junto aos crimes contra o patrimônio; e'
            || ' ' || 'indicadores de violência de gênero podem ser cruzados'
            || ' ' || 'com dados sociais. Esses cruzamentos permitem estudar'
            || ' ' || 'relações territoriais, sem afirmar que segurança'
            || ' ' || 'componha o cálculo do IDH.'
        ),
        (
            35,
            'd',
            'A questão pede a exceção. Canaletas exclusivas,'
            || ' ' || 'calçadão da Rua XV, integração do transporte e'
            || ' ' || 'equipamentos urbanos são intervenções associadas às'
            || ' ' || 'gestões de Jaime Lerner. A separação rígida entre'
            || ' ' || 'áreas de moradia, trabalho, comércio e lazer não'
            || ' ' || 'descreve esse modelo de planejamento.'
        ),
        (
            37,
            'd',
            'O utilitário nativo do Windows para tentar recuperar'
            || ' ' || 'dados de um volume BitLocker danificado é o'
            || ' ' || 'repair-bde.exe. Os nomes apresentados nas demais'
            || ' ' || 'alternativas não correspondem ao comando de'
            || ' ' || 'recuperação indicado pelo sistema.'
        ),
        (
            38,
            'b',
            'As afirmativas I e II descrevem, respectivamente, a'
            || ' ' || 'aceitação de uma apresentação biométrica falsificada e'
            || ' ' || 'a aceitação de uma tentativa feita por impostor. A'
            || ' ' || 'taxa de verdadeiros positivos mede a aceitação correta'
            || ' ' || 'de amostras legítimas, não a aceitação errônea'
            || ' ' || 'descrita em III.'
        ),
        (
            39,
            'b',
            'No Word para Microsoft 365, a proteção por senha para'
            || ' ' || 'impedir a abertura do arquivo fica em Arquivo >'
            || ' ' || 'Informações > Proteger Documento > Criptografar com'
            || ' ' || 'Senha. Depois de informar e confirmar a senha, é'
            || ' ' || 'necessário salvar o documento.'
        ),
        (
            40,
            'e',
            'A afirmativa I está correta: cookies de sessão não'
            || ' ' || 'persistem após o encerramento da sessão do navegador.'
            || ' ' || 'A II é falsa porque cookies persistentes não têm'
            || ' ' || 'validade máxima universal de 365 dias; a III confunde'
            || ' ' || 'o atributo de segurança com um tipo de cookie e'
            || ' ' || 'descreve incorretamente sua validade.'
        )
    ) as explanation_values (
        question_number,
        expected_answer,
        explanation
    )
)

update public.study_question_answers as answers
set explanation = verified_explanations.explanation
from public.study_questions as questions
inner join verified_explanations
    on
        questions.source_question_number
        = verified_explanations.question_number
where
    answers.question_id = questions.id
    and lower(answers.answer) = verified_explanations.expected_answer
    and questions.source_url
    = 'https://conhecimento.fgv.br/sites/default/files/concursos/'
    || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
    and questions.source_document_sha256
    = 'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
    and questions.origin = 'exam_import'
    and questions.license_status = 'official_publication'
    and questions.published = false
    and questions.review_status = 'manual_review'
    and answers.explanation ilike
    'Gabarito definitivo publicado pela banca organizadora.%';

 
-- Do not promote quarantined imports or invent an admin reviewer.
-- The linked imports currently have reviewed_by IS NULL (machine review only).
-- The explanation backfill is safe to merge, but publication remains blocked
-- until a real administrator completes the PDF/image/answer-key review in the
-- admin workflow and records reviewed_by + reviewed_at.
do $verification$
declare
    source_row_count integer;
    target_question_count integer;
    changed_explanation_count integer;
begin
    select count(*)
    into source_row_count
    from public.study_questions
        where source_url =
            'https://conhecimento.fgv.br/sites/default/files/concursos/'
        || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
      and source_document_sha256 =
        'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041';

    if source_row_count > 0 then
        select count(*)
        into target_question_count
        from public.study_questions
    where source_url =
        'https://conhecimento.fgv.br/sites/default/files/concursos/'
        || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
      and source_document_sha256 =
        'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
      and source_question_number in (
        1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
        16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
        28, 29, 31, 33, 34, 35, 37, 38, 39, 40
      );

    if target_question_count <> 30 then
        raise exception
            'PCPR explanation backfill expected 30 target questions; found %',
            target_question_count;
    end if;

    if exists (
        select 1
        from _pcpr_initial_question_snapshot as prior_snapshot
        left join public.study_questions as current_row
          on current_row.id = prior_snapshot.id
        where current_row.id is null
           or prior_snapshot.row_data is distinct from to_jsonb(current_row)
    ) then
        raise exception
            'PCPR explanation backfill unexpectedly changed question fields or rows';
    end if;

    if exists (
        select 1
        from _pcpr_initial_answer_snapshot as prior_snapshot
        left join public.study_question_answers as current_row
          on current_row.id = prior_snapshot.id
        where current_row.id is null
           or (prior_snapshot.row_data - 'explanation')
              is distinct from (to_jsonb(current_row) - 'explanation')
    ) then
        raise exception
            'PCPR explanation backfill unexpectedly changed answer keys or answer metadata';
    end if;

    if exists (
        select 1
        from _pcpr_initial_answer_snapshot as prior_snapshot
        inner join public.study_questions as questions
          on questions.id = (prior_snapshot.row_data ->> 'question_id')::bigint
        inner join public.study_question_answers as current_row
          on current_row.id = prior_snapshot.id
        where not (
            questions.source_url =
                'https://conhecimento.fgv.br/sites/default/files/concursos/'
                || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and questions.source_document_sha256 =
                'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
            and questions.source_question_number in (
                1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
                16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
                28, 29, 31, 33, 34, 35, 37, 38, 39, 40
            )
        )
        and prior_snapshot.row_data ->> 'explanation'
            is distinct from current_row.explanation
    ) then
        raise exception
            'PCPR explanation backfill changed a non-target explanation';
    end if;

    select count(*)
    into changed_explanation_count
    from _pcpr_initial_answer_snapshot as prior_snapshot
    inner join public.study_questions as questions
      on questions.id = (prior_snapshot.row_data ->> 'question_id')::bigint
    inner join public.study_question_answers as current_row
      on current_row.id = prior_snapshot.id
    where questions.source_url =
        'https://conhecimento.fgv.br/sites/default/files/concursos/'
        || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
      and questions.source_document_sha256 =
        'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
      and questions.source_question_number in (
        1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
        16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
        28, 29, 31, 33, 34, 35, 37, 38, 39, 40
      )
      and prior_snapshot.row_data ->> 'explanation'
          is distinct from current_row.explanation
      and current_row.explanation not ilike
          'Gabarito definitivo publicado pela banca organizadora.%';

    if changed_explanation_count <> 30 then
        raise exception
            'PCPR explanation backfill expected 30 changed explanations; found %',
            changed_explanation_count;
    end if;
    end if;
    drop table _pcpr_initial_answer_snapshot;
    drop table _pcpr_initial_question_snapshot;
end;
$verification$;
