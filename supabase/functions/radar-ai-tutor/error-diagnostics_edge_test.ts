const TEST_ENVIRONMENT = {
  SUPABASE_URL: "https://editalradar-test.supabase.co",
  SUPABASE_ANON_KEY: "test-publishable-key",
  SUPABASE_SERVICE_ROLE_KEY: "test-service-role-key",
  GEMINI_API_KEY: "test-gemini-key",
};
const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

for (const [key, value] of Object.entries(TEST_ENVIRONMENT)) {
  Deno.env.set(key, value);
}

const { handleTutorRequest } = await import("./index.ts");

const PRIVATE_MARKER = "private-student-content-must-not-be-logged";
const TEST_USER_TOKEN = "test-user-jwt";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function assertEquals(actual: unknown, expected: unknown, message: string) {
  if (actual !== expected) {
    throw new Error(
      `${message}: expected ${String(expected)}, received ${String(actual)}`,
    );
  }
}

function assertUuid(value: unknown, message: string) {
  assert(typeof value === "string" && UUID_PATTERN.test(value), message);
}

function createTutorRequest(questionId = 1001) {
  return new Request("https://edge.test/functions/v1/radar-ai-tutor", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + TEST_USER_TOKEN,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      questionId,
      message: "Explique a justificativa cadastrada.",
    }),
  });
}

async function invokeWithMocks(fetchMock: typeof fetch, questionId = 1001) {
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  const logs: unknown[][] = [];

  globalThis.fetch = fetchMock;
  console.error = (...args: unknown[]) => {
    logs.push(args);
  };

  try {
    const response = await handleTutorRequest(createTutorRequest(questionId));
    return {
      status: response.status,
      body: (await response.json()) as Record<string, unknown>,
      logs,
    };
  } finally {
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
  }
}

Deno.test(
  "responde 401 e correlaciona a falha real de autenticação",
  async () => {
    const result = await invokeWithMocks((input) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.pathname === "/auth/v1/user") {
        return Promise.resolve(
          Response.json(
            {
              code: "bad_jwt",
              message: PRIVATE_MARKER,
            },
            { status: 401 },
          ),
        );
      }
      return Promise.resolve(
        new Response("Unexpected request", { status: 404 }),
      );
    });

    assertEquals(result.status, 401, "HTTP status");
    assertEquals(
      result.body.error,
      "Não foi possível autenticar a solicitação.",
      "mensagem pública",
    );
    assertUuid(result.body.diagnosticId, "ID de correlação na resposta");

    const event = result.logs.find(
      (entry) => entry[0] === "Authentication failed in radar-ai-tutor:",
    );
    assert(event, "o handler deve registrar o evento de autenticação");
    const diagnostic = event[1] as Record<string, unknown>;
    assertEquals(
      diagnostic.diagnosticId,
      result.body.diagnosticId,
      "o log e a resposta devem compartilhar o ID de correlação",
    );
    assertEquals(diagnostic.name, "Error", "classe de erro sanitizada");
    assert(!("status" in diagnostic), "não deve inventar status da exceção");
    assert(
      !("message" in diagnostic),
      "mensagem de exceção não deve ser registrada",
    );
    assert(
      !("stack" in diagnostic),
      "stack de exceção não deve ser registrada",
    );
    assert(
      !JSON.stringify(result.logs).includes(PRIVATE_MARKER),
      "conteúdo privado da exceção não pode chegar aos logs",
    );
  },
);

Deno.test(
  "usa o JWT do estudante em user_data e mantém diagnóstico para falha PostgREST posterior",
  async () => {
    let userDataAuthorization = "";
    let userDataApiKey = "";
    const result = await invokeWithMocks((input, init) => {
      const request =
        input instanceof Request ? input : new Request(input, init);
      const url = new URL(request.url);

      if (url.pathname === "/auth/v1/user") {
        return Promise.resolve(
          Response.json({
            id: "11111111-1111-4111-8111-111111111111",
            aud: "authenticated",
            role: "authenticated",
            email: "student@example.test",
            app_metadata: {},
            user_metadata: {},
            created_at: "2026-01-01T00:00:00.000Z",
          }),
        );
      }

      if (
        url.pathname ===
        "/rest/v1/rpc/consume_study_question_explanation_rate_limit"
      ) {
        return Promise.resolve(Response.json(true));
      }

      if (url.pathname === "/rest/v1/user_data") {
        userDataAuthorization = request.headers.get("authorization") || "";
        userDataApiKey = request.headers.get("apikey") || "";
        return Promise.resolve(
          Response.json({
            question_progress: {
              attempts: [{ questionId: 1001, correct: true }],
            },
          }),
        );
      }

      if (url.pathname === "/rest/v1/study_questions") {
        return Promise.resolve(
          Response.json(
            {
              code: "XX000",
              message: PRIVATE_MARKER,
              details: "private details",
              hint: "private hint",
            },
            { status: 500 },
          ),
        );
      }

      return Promise.resolve(
        new Response("Unexpected request", { status: 404 }),
      );
    });

    assertEquals(result.status, 500, "HTTP status");
    assertEquals(
      userDataAuthorization,
      "Bearer " + TEST_USER_TOKEN,
      "user_data deve ser lida com o JWT do próprio estudante",
    );
    assertEquals(
      userDataApiKey,
      TEST_ENVIRONMENT.SUPABASE_ANON_KEY,
      "user_data deve usar a chave pública, não service_role",
    );
    assertEquals(
      result.body.error,
      "Falha interna ao preparar a resposta fundamentada.",
      "mensagem pública",
    );
    assertUuid(result.body.diagnosticId, "ID de correlação na resposta");

    const event = result.logs.find(
      (entry) => entry[0] === "radar-ai-tutor request failed:",
    );
    assert(event, "o handler deve registrar a falha interna");
    const diagnostic = event[1] as Record<string, unknown>;
    assertEquals(
      diagnostic.diagnosticId,
      result.body.diagnosticId,
      "o log e a resposta devem compartilhar o ID de correlação",
    );
    assertEquals(diagnostic.name, "UnknownError", "classe de erro segura");
    assertEquals(diagnostic.code, "XX000", "código SQLSTATE");
    assert(!("status" in diagnostic), "não deve inventar status da exceção");
    assert(
      !("message" in diagnostic),
      "mensagem de exceção não deve ser registrada",
    );
    assert(
      !("stack" in diagnostic),
      "stack de exceção não deve ser registrada",
    );
    assert(
      !JSON.stringify(result.logs).includes(PRIVATE_MARKER),
      "conteúdo privado da exceção não pode chegar aos logs",
    );
  },
);

Deno.test(
  "gera candidata fundamentada e a mantém pendente de revisão humana no caminho de sucesso",
  async () => {
    const userId = "22222222-2222-4222-8222-222222222222";
    const questionId = 4242;
    const sourceUrl = "https://example.test/questions/4242";
    const question = {
      id: questionId,
      discipline: "Conhecimentos gerais",
      topic: "Validação de evidências",
      board: "Banca de Teste",
      exam_name: "Prova de Integração",
      exam_year: 2026,
      prompt: "Qual é o objetivo do teste?",
      options: [
        { id: "A", text: "Validar evidências" },
        { id: "B", text: "Publicar sem revisão" },
      ],
      explanation: "A resposta deve ser conferida antes da liberação.",
      source_url: sourceUrl,
      published: true,
      origin: "ai_generated",
      review_status: "admin_approved",
      license_status: "public_domain",
    };
    const answer = {
      answer: "A",
      explanation: "A resposta deve ser conferida antes da liberação.",
    };
    const generatedCandidate = {
      text: "O teste verifica se a explicação está apoiada no conteúdo registrado.",
      claims: [
        {
          text: "A finalidade é validar evidências.",
          evidence: [
            {
              sourceId: "question:" + questionId,
              quote: "Enunciado: Qual é o objetivo do teste?",
            },
          ],
        },
      ],
      references: [
        {
          sourceId: "question:" + questionId,
          title: "Banca de Teste · Prova de Integração · 2026 · Questão 4242",
          url: sourceUrl,
        },
      ],
      pedagogy: {
        steps: [
          "Leia o objetivo descrito no enunciado.",
          "Compare cada alternativa com a justificativa cadastrada.",
        ],
        alternatives: [
          { option: "A", analysis: "Corresponde à finalidade informada." },
          {
            option: "B",
            analysis: "Propõe publicação sem a revisão necessária.",
          },
        ],
        takeaway: "A resposta precisa estar vinculada a evidência verificável.",
        nextStep: "Revise as evidências antes de aprovar.",
      },
    };

    const captured: {
      insertedCandidate: Record<string, unknown> | null;
    } = { insertedCandidate: null };
    let userDataAuthorization = "";
    const requestOrder: string[] = [];
    const result = await invokeWithMocks(async (input, init) => {
      const request =
        input instanceof Request ? input : new Request(input, init);
      const url = new URL(request.url);
      if (url.hostname === "generativelanguage.googleapis.com") {
        requestOrder.push(url.hostname);
      } else if (url.pathname === "/rest/v1/radar_ai_tutor_candidates") {
        requestOrder.push("candidate:" + request.method);
      } else {
        requestOrder.push(url.pathname);
      }

      if (url.pathname === "/auth/v1/user") {
        return Response.json({
          id: userId,
          aud: "authenticated",
          role: "authenticated",
          email: "student@example.test",
          app_metadata: {},
          user_metadata: {},
          created_at: "2026-01-01T00:00:00.000Z",
        });
      }

      if (
        url.pathname ===
        "/rest/v1/rpc/consume_study_question_explanation_rate_limit"
      ) {
        return Response.json(true);
      }

      if (url.pathname === "/rest/v1/user_data") {
        userDataAuthorization = request.headers.get("authorization") || "";
        return Response.json({
          question_progress: {
            attempts: [{ questionId, correct: true }],
          },
        });
      }

      if (url.pathname === "/rest/v1/study_questions") {
        return Response.json(question);
      }

      if (url.pathname === "/rest/v1/study_question_answers") {
        return Response.json(answer);
      }

      if (url.pathname === "/rest/v1/radar_ai_tutor_candidates") {
        if (request.method === "GET") return Response.json([]);
        if (request.method === "POST") {
          captured.insertedCandidate = await request.json();
          return Response.json(
            { id: "33333333-3333-4333-8333-333333333333" },
            { status: 201 },
          );
        }
      }

      if (url.hostname === "generativelanguage.googleapis.com") {
        return Response.json({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [{ text: JSON.stringify(generatedCandidate) }],
              },
            },
          ],
        });
      }

      return new Response("Unexpected request", { status: 404 });
    }, questionId);

    assertEquals(result.status, 200, "HTTP status");
    assertEquals(
      result.body.status,
      "pending-human-review",
      "a resposta gerada deve aguardar revisão humana",
    );
    assertEquals(
      result.body.candidateId,
      "33333333-3333-4333-8333-333333333333",
      "ID da candidata registrada",
    );
    assert(
      !("answer" in result.body),
      "a resposta não pode ser liberada ao estudante antes da revisão",
    );
    assertEquals(
      userDataAuthorization,
      "Bearer " + TEST_USER_TOKEN,
      "o progresso deve ser lido com o JWT do estudante",
    );
    const insertedCandidate = captured.insertedCandidate;
    assert(insertedCandidate, "a candidata validada deve ser persistida");
    assertEquals(
      (insertedCandidate.answer as Record<string, unknown>).text,
      generatedCandidate.text,
      "o conteúdo validado deve ser armazenado para revisão",
    );
    assertEquals(
      insertedCandidate.question_id,
      questionId,
      "a candidata deve permanecer vinculada à questão solicitada",
    );
    assertEquals(
      insertedCandidate.created_by,
      userId,
      "a candidata deve permanecer vinculada ao estudante autenticado",
    );
    assert(
      typeof insertedCandidate.source_snapshot_sha256 === "string" &&
        /^[0-9a-f]{64}$/.test(
          insertedCandidate.source_snapshot_sha256 as string,
        ),
      "o snapshot da fonte deve ser armazenado com SHA-256",
    );
    assertEquals(
      insertedCandidate.validator_assessment,
      "literal-match-only; semantic-entailment-not-evaluated",
      "a limitação da validação literal deve permanecer explícita",
    );
    const modelIndex = requestOrder.indexOf(
      "generativelanguage.googleapis.com",
    );
    const insertIndex = requestOrder.indexOf("candidate:POST");
    assert(
      modelIndex >= 0 && insertIndex > modelIndex,
      "a candidata só pode ser persistida depois da geração e validação",
    );
    assertEquals(
      result.logs.length,
      0,
      "o caminho de sucesso não deve logar erros",
    );
  },
);

Deno.test(
  "sanitiza erro real do PostgREST ao persistir candidata e preserva o HTTP 503",
  async () => {
    const userId = "44444444-4444-4444-8444-444444444444";
    const questionId = 4343;
    const sourceUrl = "https://example.test/questions/4343";
    const privateMarkers = [
      "private-candidate-insert-message",
      "private-candidate-insert-details",
      "private-candidate-insert-hint",
    ];
    const question = {
      id: questionId,
      discipline: "Conhecimentos gerais",
      topic: "Validação de evidências",
      board: "Banca de Teste",
      exam_name: "Prova de Integração",
      exam_year: 2026,
      prompt: "Qual é o objetivo da regressão?",
      options: [
        { id: "A", text: "Validar a persistência segura" },
        { id: "B", text: "Liberar respostas sem revisão" },
      ],
      explanation: "A resposta deve ser conferida antes da liberação.",
      source_url: sourceUrl,
      published: true,
      origin: "ai_generated",
      review_status: "admin_approved",
      license_status: "public_domain",
    };
    const answer = {
      answer: "A",
      explanation: "A resposta deve ser conferida antes da liberação.",
    };
    const generatedCandidate = {
      text: "A regressão confirma o tratamento seguro da falha de persistência.",
      claims: [
        {
          text: "A candidata depende de revisão humana.",
          evidence: [
            {
              sourceId: "question:" + questionId,
              quote: "Enunciado: Qual é o objetivo da regressão?",
            },
          ],
        },
      ],
      references: [
        {
          sourceId: "question:" + questionId,
          title: "Banca de Teste · Prova de Integração · 2026 · Questão 4343",
          url: sourceUrl,
        },
      ],
      pedagogy: {
        steps: [
          "Confira a evidência disponível.",
          "Mantenha a candidata pendente até a revisão humana.",
        ],
        alternatives: [
          {
            option: "A",
            analysis: "Mantém a validação e a revisão necessárias.",
          },
          {
            option: "B",
            analysis: "Ignora a revisão humana obrigatória.",
          },
        ],
        takeaway: "Uma falha de persistência não pode liberar a resposta.",
        nextStep: "Tente novamente somente após a falha ser resolvida.",
      },
    };

    const requestOrder: string[] = [];
    let candidatePostReached = false;
    let candidateInsertPayload: Record<string, unknown> | null = null;
    const result = await invokeWithMocks(async (input, init) => {
      const request =
        input instanceof Request ? input : new Request(input, init);
      const url = new URL(request.url);

      if (url.hostname === "generativelanguage.googleapis.com") {
        requestOrder.push("gemini");
        return Response.json({
          candidates: [
            {
              finishReason: "STOP",
              content: {
                parts: [{ text: JSON.stringify(generatedCandidate) }],
              },
            },
          ],
        });
      }

      if (url.pathname === "/auth/v1/user") {
        return Response.json({
          id: userId,
          aud: "authenticated",
          role: "authenticated",
          email: "student@example.test",
          app_metadata: {},
          user_metadata: {},
          created_at: "2026-01-01T00:00:00.000Z",
        });
      }

      if (
        url.pathname ===
        "/rest/v1/rpc/consume_study_question_explanation_rate_limit"
      ) {
        return Response.json(true);
      }

      if (url.pathname === "/rest/v1/user_data") {
        return Response.json({
          question_progress: {
            attempts: [{ questionId, correct: true }],
          },
        });
      }

      if (url.pathname === "/rest/v1/study_questions") {
        return Response.json(question);
      }

      if (url.pathname === "/rest/v1/study_question_answers") {
        return Response.json(answer);
      }

      if (url.pathname === "/rest/v1/radar_ai_tutor_candidates") {
        if (request.method === "GET") return Response.json([]);
        if (request.method === "POST") {
          candidatePostReached = true;
          candidateInsertPayload = (await request.json()) as Record<
            string,
            unknown
          >;
          requestOrder.push("candidate-insert");
          return Response.json(
            {
              code: "23505",
              message: privateMarkers[0],
              details: privateMarkers[1],
              hint: privateMarkers[2],
            },
            { status: 409 },
          );
        }
      }

      return new Response("Unexpected request", { status: 404 });
    }, questionId);

    assert(
      candidatePostReached,
      "o handler deve alcançar o INSERT da candidata",
    );
    const insertedPayload = candidateInsertPayload as Record<
      string,
      unknown
    > | null;
    assert(insertedPayload, "o payload da candidata deve ser enviado");
    assertEquals(
      insertedPayload.question_id,
      questionId,
      "o INSERT deve preservar a questão solicitada",
    );
    assertEquals(
      insertedPayload.created_by,
      userId,
      "o INSERT deve preservar o usuário autenticado",
    );
    assert(
      requestOrder.indexOf("gemini") >= 0 &&
        requestOrder.indexOf("candidate-insert") >
          requestOrder.indexOf("gemini"),
      "a falha deve ocorrer depois da geração da candidata",
    );
    assertEquals(
      result.status,
      503,
      "falha ao persistir deve retornar HTTP 503",
    );
    assertEquals(
      result.body.error,
      "Não foi possível registrar a resposta na fila de revisão humana.",
      "mensagem pública genérica",
    );
    assertUuid(result.body.diagnosticId, "ID de correlação na resposta");
    assert(
      !("candidateId" in result.body) && !("answer" in result.body),
      "uma candidata não persistida não pode ser apresentada como concluída",
    );

    const event = result.logs.find(
      (entry) => entry[0] === "Could not persist tutor review candidate:",
    );
    assert(event, "o handler deve registrar o evento de persistência");
    const diagnostic = event[1] as Record<string, unknown>;
    assertEquals(
      diagnostic.diagnosticId,
      result.body.diagnosticId,
      "resposta e log devem compartilhar o ID de correlação",
    );
    assertEquals(
      diagnostic.name,
      "PostgrestError",
      "a classe PostgREST deve ser preservada como metadado seguro",
    );
    assertEquals(diagnostic.code, "23505", "SQLSTATE allowlisted");
    assert(
      !("message" in diagnostic) &&
        !("details" in diagnostic) &&
        !("hint" in diagnostic) &&
        !("stack" in diagnostic),
      "o diagnóstico não pode incluir campos internos do erro",
    );

    const serializedOutput = JSON.stringify({
      body: result.body,
      logs: result.logs,
    });
    for (const marker of privateMarkers) {
      assert(
        !serializedOutput.includes(marker),
        "dados privados do PostgREST não podem chegar à resposta ou aos logs",
      );
    }
    assertEquals(
      result.logs.length,
      1,
      "a falha deve gerar somente um evento de diagnóstico sanitizado",
    );
  },
);
