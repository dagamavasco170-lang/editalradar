-- Replace generic key-reference placeholders with original explanations.
-- Scope: the exact official PCPR Tipo 1 PDF and unpublished review rows.
with verified_explanations as (
    select *
    from (
        values
            (
                1,
                'O texto primeiro expõe como o golpe funciona e apresenta'
                || 'sinais de sua ocorrência. Em seguida, a lista de dicas'
                || 'orienta o leitor a adotar medidas concretas de proteção.'
                || 'Por isso, combina exposição de características com'
                || 'orientação prática.'
            ),
            (
                2,
                'Os verbos no infinitivo introduzem, em enumeração'
                || 'paralela, as atribuições da Secretaria. Cada item'
                || 'acrescenta uma competência ao conjunto, sem indicar ações'
                || 'já concluídas nem uma sequência cronológica de etapas.'
            ),
            (
                4,
                'Na norma-padrão, “acarretar” é transitivo direto:'
                || 'acarreta-se algo, sem a preposição “em”. A construção'
                || '“provocar um grande desastre ambiental” mantém a relação'
                || 'de causa e consequência e corrige a regência.'
            ),
            (
                6,
                '“Devidos” retoma a enumeração “o profissionalismo, a'
                || 'atenção e o cuidado”. Como os substantivos coordenados têm'
                || 'gêneros diferentes, o adjetivo vai para o masculino'
                || 'plural, conforme a regra geral de concordância.'
            ),
            (
                7,
                'Em “favorável à adoção”, a preposição exigida por'
                || '“favorável a” se contrai com o artigo feminino de “a'
                || 'adoção”: a + a = à. As demais opções não apresentam essa'
                || 'combinação: há substantivo masculino plural, verbo no'
                || 'infinitivo ou pronome.'
            ),
            (
                8,
                '“Naine Terena” é o núcleo do sujeito; “curadora, artista e'
                || 'educadora” é uma expressão explicativa intercalada.'
                || '“Juntamente com a equipe do MUPA” indica companhia, mas'
                || 'não transforma a expressão em sujeito composto. Por isso,'
                || 'o verbo permanece no singular.'
            ),
            (
                10,
                'As expressões “deve começar”, “são fundamentais” e “é'
                || 'essencial” destacam a necessidade e a importância de ações'
                || 'educativas e preventivas para reduzir os riscos da'
                || 'combinação de álcool e direção. Não afirmam que as medidas'
                || 'sejam uma obrigação legal nem garantem a eliminação dos'
                || 'acidentes.'
            ),
            (
                11,
                'A primeira pessoa do plural aproxima o enunciador dos'
                || 'grupos envolvidos e constrói uma perspectiva coletiva'
                || 'sobre os problemas e as ações de segurança pública. O'
                || 'texto apresenta o enfrentamento da criminalidade como'
                || 'responsabilidade compartilhada, não restrita aos autores'
                || 'do Plano.'
            ),
            (
                14,
                'Ao tratar a sorte como habilidade, o texto sugere que a'
                || 'pessoa poderia aperfeiçoá-la pela prática. Essa crença'
                || 'alimenta a expectativa de que apostar repetidamente'
                || 'aumentará as chances de sucesso, favorecendo a'
                || 'transformação do jogo em hábito e, potencialmente, em'
                || 'vício.'
            ),
            (
                15,
                'O título usa “amplia” no presente do indicativo e resume a'
                || 'descoberta de forma afirmativa. Já “poderiam se estender”'
                || 'expressa possibilidade e cautela, mostrando que o'
                || 'resultado é uma estimativa científica, não uma afirmação'
                || 'de certeza absoluta.'
            ),
            (
                16,
                'O segundo parágrafo apresenta a amostra, explica como os'
                || 'períodos de sono foram comparados e descreve os'
                || 'instrumentos e as variáveis acompanhadas. Assim, detalha'
                || 'os procedimentos metodológicos que fundamentam os'
                || 'resultados resumidos anteriormente.'
            ),
            (
                17,
                'As expressões gramaticais são usadas poeticamente, não'
                || 'como definições técnicas. “Objeto sujeito” e a passagem do'
                || 'presente ao pretérito perfeito funcionam como imagens da'
                || 'criação do verso e da transformação da experiência'
                || 'presente em lembrança.'
            ),
            (
                18,
                'O texto é formado predominantemente por frases curtas,'
                || 'períodos simples e fragmentos (“Ao vivo ou por telefone”,'
                || '“E a gente ia lá comprar”). Essa construção produz ritmo'
                || 'coloquial e fragmentado, em vez de períodos longos com'
                || 'subordinação.'
            ),
            (
                19,
                'A notícia retoma a exposição e Dalton Trevisan por'
                || 'expressões relacionadas e equivalentes, como “mostra”,'
                || '“ações”, “autor” e “maior contista brasileiro”. Essa'
                || 'retomada lexical recupera referentes já apresentados e'
                || 'mantém a continuidade temática.'
            ),
            (
                20,
                'A função conativa busca influenciar o destinatário. No'
                || 'horóscopo, o imperativo “Celebre as suas pequenas'
                || 'vitórias” dirige uma orientação diretamente ao leitor,'
                || 'enquanto a apresentação visual organiza e destaca os'
                || 'apelos da mensagem.'
            ),
            (
                22,
                'A personagem é construída por referências reconhecíveis a'
                || 'outros textos: o Espírito Santo, associado à ideia de tudo'
                || 'ver e saber, e o Lobo Mau, retomado pela descrição dos'
                || 'olhos, ouvidos e boca grandes. O diálogo com essas figuras'
                || 'de outras narrativas caracteriza a intertextualidade.'
            ),
            (
                23,
                'O texto apresenta a escassez de órgãos e mostra que a'
                || 'distribuição não pode depender livremente do mecanismo de'
                || 'preços, pois há limites éticos e legais. A pergunta final'
                || 'formula justamente o problema de alocar um recurso escasso'
                || 'buscando eficiência sem ignorar esses limites.'
            ),
            (
                24,
                'A personificação do tédio como “velho amigo” e a medida'
                || 'inusitada em “banhos” transformam a espera da viagem em'
                || 'lembrança afetiva e bem-humorada. A cena é narrada a'
                || 'partir da experiência das crianças, para quem a resposta'
                || 'do pai torna o tempo mais concreto e divertido.'
            ),
            (
                26,
                'Se seis equipamentos concluem o lote em oito horas, o'
                || 'trabalho total equivale a 48 equipamento-horas. Nas duas'
                || 'primeiras horas, os seis realizam 12 equipamento-horas;'
                || 'restam 36. Com quatro equipamentos, são necessárias mais'
                || 'nove horas. Somando as duas horas iniciais, o total é 11'
                || 'horas.'
            ),
            (
                27,
                'Sem restrição, as cinco pessoas podem formar 5! = 120'
                || 'filas. Quando Ana e Bruno ficam juntos, eles formam um'
                || 'bloco: há 4! maneiras de ordenar o bloco e os outros três'
                || 'candidatos, e duas ordens internas para o par, totalizando'
                || '48. Logo, sem ficarem consecutivos, há 120 − 48 = 72'
                || 'filas.'
            ),
            (
                28,
                'As condições admitem três ordens: A-B-C-D-E, A-D-B-C-E e'
                || 'A-D-E-B-C. Em todas, A aparece antes de B e E, C vem'
                || 'imediatamente após B, D não ocupa uma extremidade e E'
                || 'aparece depois de D. Portanto, são três possibilidades.'
            ),
            (
                29,
                'A proposição tem a forma “Se P, então Q”, em que P é'
                || '“Carlos não estava de plantão ou a viatura estava em'
                || 'manutenção” e Q é “a operação foi adiada”. A'
                || 'contrapositiva é “Se não Q, então não P”: se a operação'
                || 'não foi adiada, Carlos estava de plantão e a viatura não'
                || 'estava em manutenção.'
            )
    ) as explanation_values(question_number, explanation)
)

update public.study_question_answers as answers
set explanation = verified_explanations.explanation
from public.study_questions as questions
inner join verified_explanations
    on questions.source_question_number
        = verified_explanations.question_number
where answers.question_id = questions.id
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
