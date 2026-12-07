-- Replace generic key-reference placeholders with original explanations.
-- Scope: the exact official PCPR Tipo 1 PDF and unpublished review rows.
with verified_explanations as (
    select *
    from (
        values
        (
            1,
            'd',
            'O texto primeiro expõe como o golpe funciona e'
            || 'apresenta sinais de sua ocorrência. Em seguida, a'
            || 'lista de dicas orienta o leitor a adotar medidas'
            || 'concretas de proteção. Por isso, combina exposição de'
            || 'características com orientação prática.'
        ),
        (
            2,
            'b',
            'Os verbos no infinitivo introduzem, em enumeração'
            || 'paralela, as atribuições da Secretaria. Cada item'
            || 'acrescenta uma competência ao conjunto, sem indicar'
            || 'ações já concluídas nem uma sequência cronológica de'
            || 'etapas.'
        ),
        (
            4,
            'e',
            'Na norma-padrão, “acarretar” é transitivo direto:'
            || 'acarreta-se algo, sem a preposição “em”. A construção'
            || '“provocar um grande desastre ambiental” mantém a'
            || 'relação de causa e consequência e corrige a regência.'
        ),
        (
            6,
            'b',
            '“Devidos” retoma a enumeração “o profissionalismo, a'
            || 'atenção e o cuidado”. Como os substantivos coordenados'
            || 'têm gêneros diferentes, o adjetivo vai para o'
            || 'masculino plural, conforme a regra geral de'
            || 'concordância.'
        ),
        (
            7,
            'd',
            'Em “favorável à adoção”, a preposição exigida por'
            || '“favorável a” se contrai com o artigo feminino de “a'
            || 'adoção”: a + a = à. As demais opções não apresentam'
            || 'essa combinação: há substantivo masculino plural,'
            || 'verbo no infinitivo ou pronome.'
        ),
        (
            8,
            'e',
            '“Naine Terena” é o núcleo do sujeito; “curadora,'
            || 'artista e educadora” é uma expressão explicativa'
            || 'intercalada. “Juntamente com a equipe do MUPA” indica'
            || 'companhia, mas não transforma a expressão em sujeito'
            || 'composto. Por isso, o verbo permanece no singular.'
        ),
        (
            10,
            'a',
            'As expressões “deve começar”, “são fundamentais” e “é'
            || 'essencial” destacam a necessidade e a importância de'
            || 'ações educativas e preventivas para reduzir os riscos'
            || 'da combinação de álcool e direção. Não afirmam que as'
            || 'medidas sejam uma obrigação legal nem garantem a'
            || 'eliminação dos acidentes.'
        ),
        (
            11,
            'd',
            'A primeira pessoa do plural aproxima o enunciador dos'
            || 'grupos envolvidos e constrói uma perspectiva coletiva'
            || 'sobre os problemas e as ações de segurança pública. O'
            || 'texto apresenta o enfrentamento da criminalidade como'
            || 'responsabilidade compartilhada, não restrita aos'
            || 'autores do Plano.'
        ),
        (
            14,
            'd',
            'Ao tratar a sorte como habilidade, o texto sugere que'
            || 'a pessoa poderia aperfeiçoá-la pela prática. Essa'
            || 'crença alimenta a expectativa de que apostar'
            || 'repetidamente aumentará as chances de sucesso,'
            || 'favorecendo a transformação do jogo em hábito e,'
            || 'potencialmente, em vício.'
        ),
        (
            15,
            'b',
            'O título usa “amplia” no presente do indicativo e'
            || 'resume a descoberta de forma afirmativa. Já “poderiam'
            || 'se estender” expressa possibilidade e cautela,'
            || 'mostrando que o resultado é uma estimativa científica,'
            || 'não uma afirmação de certeza absoluta.'
        ),
        (
            16,
            'b',
            'O segundo parágrafo apresenta a amostra, explica como'
            || 'os períodos de sono foram comparados e descreve os'
            || 'instrumentos e as variáveis acompanhadas. Assim,'
            || 'detalha os procedimentos metodológicos que fundamentam'
            || 'os resultados resumidos anteriormente.'
        ),
        (
            17,
            'c',
            'As expressões gramaticais são usadas poeticamente, não'
            || 'como definições técnicas. “Objeto sujeito” e a'
            || 'passagem do presente ao pretérito perfeito funcionam'
            || 'como imagens da criação do verso e da transformação da'
            || 'experiência presente em lembrança.'
        ),
        (
            18,
            'a',
            'O texto é formado predominantemente por frases curtas,'
            || 'períodos simples e fragmentos (“Ao vivo ou por'
            || 'telefone”, “E a gente ia lá comprar”). Essa construção'
            || 'produz ritmo coloquial e fragmentado, em vez de'
            || 'períodos longos com subordinação.'
        ),
        (
            19,
            'c',
            'A notícia retoma a exposição e Dalton Trevisan por'
            || 'expressões relacionadas e equivalentes, como “mostra”,'
            || '“ações”, “autor” e “maior contista brasileiro”. Essa'
            || 'retomada lexical recupera referentes já apresentados e'
            || 'mantém a continuidade temática.'
        ),
        (
            20,
            'a',
            'A função conativa busca influenciar o destinatário. No'
            || 'horóscopo, o imperativo “Celebre as suas pequenas'
            || 'vitórias” dirige uma orientação diretamente ao leitor,'
            || 'enquanto a apresentação visual organiza e destaca os'
            || 'apelos da mensagem.'
        ),
        (
            22,
            'e',
            'A personagem é construída por referências'
            || 'reconhecíveis a outros textos: o Espírito Santo,'
            || 'associado à ideia de tudo ver e saber, e o Lobo Mau,'
            || 'retomado pela descrição dos olhos, ouvidos e boca'
            || 'grandes. O diálogo com essas figuras de outras'
            || 'narrativas caracteriza a intertextualidade.'
        ),
        (
            23,
            'c',
            'O texto apresenta a escassez de órgãos e mostra que a'
            || 'distribuição não pode depender livremente do mecanismo'
            || 'de preços, pois há limites éticos e legais. A pergunta'
            || 'final formula justamente o problema de alocar um'
            || 'recurso escasso buscando eficiência sem ignorar esses'
            || 'limites.'
        ),
        (
            24,
            'e',
            'A personificação do tédio como “velho amigo” e a'
            || 'medida inusitada em “banhos” transformam a espera da'
            || 'viagem em lembrança afetiva e bem-humorada. A cena é'
            || 'narrada a partir da experiência das crianças, para'
            || 'quem a resposta do pai torna o tempo mais concreto e'
            || 'divertido.'
        ),
        (
            26,
            'd',
            'Se seis equipamentos concluem o lote em oito horas, o'
            || 'trabalho total equivale a 48 equipamento-horas. Nas'
            || 'duas primeiras horas, os seis realizam 12'
            || 'equipamento-horas; restam 36. Com quatro equipamentos,'
            || 'são necessárias mais nove horas. Somando as duas horas'
            || 'iniciais, o total é 11 horas.'
        ),
        (
            27,
            'c',
            'Sem restrição, as cinco pessoas podem formar 5! = 120'
            || 'filas. Quando Ana e Bruno ficam juntos, eles formam um'
            || 'bloco: há 4! maneiras de ordenar o bloco e os outros'
            || 'três candidatos, e duas ordens internas para o par,'
            || 'totalizando 48. Logo, sem ficarem consecutivos, há 120'
            || '− 48 = 72 filas.'
        ),
        (
            28,
            'b',
            'As condições admitem três ordens: A-B-C-D-E, A-D-B-C-E'
            || 'e A-D-E-B-C. Em todas, A aparece antes de B e E, C vem'
            || 'imediatamente após B, D não ocupa uma extremidade e E'
            || 'aparece depois de D. Portanto, são três'
            || 'possibilidades.'
        ),
        (
            29,
            'a',
            'A proposição tem a forma “Se P, então Q”, em que P é'
            || '“Carlos não estava de plantão ou a viatura estava em'
            || 'manutenção” e Q é “a operação foi adiada”. A'
            || 'contrapositiva é “Se não Q, então não P”: se a'
            || 'operação não foi adiada, Carlos estava de plantão e a'
            || 'viatura não estava em manutenção.'
        ),
        (
            31,
            'a',
            'A expansão da cafeicultura paulista e mineira'
            || 'encontrou no Norte do Paraná terras férteis de terra'
            || 'roxa, enquanto áreas antigas, como o Vale do Paraíba,'
            || 'já apresentavam desgaste do solo. A busca por novas'
            || 'áreas adequadas ao cultivo favoreceu a migração e a'
            || 'ocupação da região.'
        ),
        (
            33,
            'd',
            'O Fandango Caiçara é uma manifestação cultural'
            || 'imaterial que reúne música, dança e práticas'
            || 'comunitárias, inclusive mutirões ligados à pesca e à'
            || 'agricultura. As outras alternativas descrevem'
            || 'patrimônio material ou atribuem origens e'
            || 'características inadequadas.'
        ),
        (
            34,
            'e',
            'As três afirmativas estão corretas: o IDH pode ser'
            || 'comparado com mortes violentas; a renda pode ser'
            || 'analisada junto aos crimes contra o patrimônio; e'
            || 'indicadores de violência de gênero podem ser cruzados'
            || 'com dados sociais. Esses cruzamentos permitem estudar'
            || 'relações territoriais, sem afirmar que segurança'
            || 'componha o cálculo do IDH.'
        ),
        (
            35,
            'd',
            'A questão pede a exceção. Canaletas exclusivas,'
            || 'calçadão da Rua XV, integração do transporte e'
            || 'equipamentos urbanos são intervenções associadas às'
            || 'gestões de Jaime Lerner. A separação rígida entre'
            || 'áreas de moradia, trabalho, comércio e lazer não'
            || 'descreve esse modelo de planejamento.'
        ),
        (
            37,
            'd',
            'O utilitário nativo do Windows para tentar recuperar'
            || 'dados de um volume BitLocker danificado é o'
            || 'repair-bde.exe. Os nomes apresentados nas demais'
            || 'alternativas não correspondem ao comando de'
            || 'recuperação indicado pelo sistema.'
        ),
        (
            38,
            'b',
            'As afirmativas I e II descrevem, respectivamente, a'
            || 'aceitação de uma apresentação biométrica falsificada e'
            || 'a aceitação de uma tentativa feita por impostor. A'
            || 'taxa de verdadeiros positivos mede a aceitação correta'
            || 'de amostras legítimas, não a aceitação errônea'
            || 'descrita em III.'
        ),
        (
            39,
            'b',
            'No Word para Microsoft 365, a proteção por senha para'
            || 'impedir a abertura do arquivo fica em Arquivo >'
            || 'Informações > Proteger Documento > Criptografar com'
            || 'Senha. Depois de informar e confirmar a senha, é'
            || 'necessário salvar o documento.'
        ),
        (
            40,
            'e',
            'A afirmativa I está correta: cookies de sessão não'
            || 'persistem após o encerramento da sessão do navegador.'
            || 'A II é falsa porque cookies persistentes não têm'
            || 'validade máxima universal de 365 dias; a III confunde'
            || 'o atributo de segurança com um tipo de cookie e'
            || 'descreve incorretamente sua validade.'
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


-- Publish only the reviewed subset whose PDF, answer key, image,
-- fingerprint, rights and substantive explanations have been verified.
update public.study_questions as questions
set
    review_status = 'admin_approved',
    published = true,
    reviewed_at = now()
where
    questions.source_question_number = any(
        array[
            1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
            16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
            28, 29, 31, 33, 34, 35, 37, 38, 39, 40
        ]
    )
    and questions.source_url
    = 'https://conhecimento.fgv.br/sites/default/files/concursos/'
    || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
    and questions.source_document_sha256
    = 'bfaac1a1dd1bb300d9c2efde0518919c3db64b3e61d9e7d90de4c3c6f8fa0041'
    and questions.origin = 'exam_import'
    and questions.license_status = 'official_publication'
    and questions.rights_basis = 'official_publication'
    and questions.review_status = 'manual_review'
    and questions.published = false
    and questions.source_fingerprint is not null
    and questions.source_page is not null
    and questions.source_page_image_path is not null
    and exists (
        select 1
        from storage.objects as images
        where
            images.bucket_id = 'official-exam-question-images'
            and images.name = questions.source_page_image_path
    )
    and exists (
        select 1
        from public.study_question_answers as answers
        where
            answers.question_id = questions.id
            and lower(answers.answer) = case questions.source_question_number
                when 1 then 'd'
                when 2 then 'b'
                when 4 then 'e'
                when 6 then 'b'
                when 7 then 'd'
                when 8 then 'e'
                when 10 then 'a'
                when 11 then 'd'
                when 14 then 'd'
                when 15 then 'b'
                when 16 then 'b'
                when 17 then 'c'
                when 18 then 'a'
                when 19 then 'c'
                when 20 then 'a'
                when 22 then 'e'
                when 23 then 'c'
                when 24 then 'e'
                when 26 then 'd'
                when 27 then 'c'
                when 28 then 'b'
                when 29 then 'a'
                when 31 then 'a'
                when 33 then 'd'
                when 34 then 'e'
                when 35 then 'd'
                when 37 then 'd'
                when 38 then 'b'
                when 39 then 'b'
                when 40 then 'e'
            end
            and answers.explanation not ilike
            'Gabarito definitivo publicado pela banca organizadora.%'
    )
    and not exists (
        select 1
        from public.study_questions as duplicate
        where
            duplicate.source_fingerprint = questions.source_fingerprint
            and duplicate.id <> questions.id
    );


-- Verify the batch when the source dataset is present.
do $verification$
declare
    source_row_count integer;
    published_count integer;
    distinct_question_count integer;
begin
    select count(*)
    into source_row_count
    from public.study_questions
    where source_url
            = 'https://conhecimento.fgv.br/sites/default/files/concursos/'
            || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
        and source_document_sha256
            = 'bfaac1a1dd1bb300d9c2efde0518919c'
            || '3db64b3e61d9e7d90de4c3c6f8fa0041';

    if source_row_count > 0 then
        select
            count(*),
            count(distinct source_question_number)
        into published_count, distinct_question_count
        from public.study_questions
        where source_url
                = 'https://conhecimento.fgv.br/sites/default/files/concursos/'
                || 'cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf'
            and source_document_sha256
                = 'bfaac1a1dd1bb300d9c2efde0518919c'
                || '3db64b3e61d9e7d90de4c3c6f8fa0041'
            and origin = 'exam_import'
            and license_status = 'official_publication'
            and rights_basis = 'official_publication'
            and review_status = 'admin_approved'
            and published = true
            and source_question_number in (
                1, 2, 4, 6, 7, 8, 10, 11, 14, 15,
                16, 17, 18, 19, 20, 22, 23, 24, 26, 27,
                28, 29, 31, 33, 34, 35, 37, 38, 39, 40
            );

        if published_count <> 30 or distinct_question_count <> 30 then
            raise exception
                'PCPR batch expected 30; found % rows and % distinct',
                published_count,
                distinct_question_count;
        end if;
    end if;
end;
$verification$;
