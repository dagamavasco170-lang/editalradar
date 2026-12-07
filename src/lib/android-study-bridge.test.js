import { afterEach, describe, expect, it, vi } from "vitest";
import { installAndroidStudyBridge } from "./android-study-bridge.js";

const attemptId = "123e4567-e89b-42d3-a456-426614174000";

function setup(authClient) {
  const listeners = new Map();
  const postMessage = vi.fn();
  const dispatchEvent = vi.fn((event) => listeners.get(event.type)?.(event));
  class CustomEvent {
    constructor(type, init) {
      this.type = type;
      this.detail = init.detail;
    }
  }
  const windowObject = {
    EditalRadarNative: { postMessage },
    addEventListener: vi.fn((name, callback) => listeners.set(name, callback)),
    removeEventListener: vi.fn((name) => listeners.delete(name)),
    dispatchEvent,
    CustomEvent,
  };
  const cleanup = installAndroidStudyBridge({ authClient, windowObject });
  return {
    cleanup,
    postMessage,
    dispatch: async (detail) =>
      listeners.get("editalradar:native-study-request")?.({ detail }),
    addListener: (name, callback) => listeners.set(name, callback),
    dispatchEvent,
  };
}

afterEach(() => vi.restoreAllMocks());

describe("ponte Android para operações de estudo", () => {
  it("busca uma questão publicada sem consultar a tabela de gabaritos", async () => {
    const row = {
      id: 42,
      prompt: "Enunciado literal",
      options: [{ id: "a", text: "A" }],
    };
    const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
    const eqPublished = vi.fn(() => ({ maybeSingle }));
    const eqId = vi.fn(() => ({ eq: eqPublished }));
    const select = vi.fn(() => ({ eq: eqId }));
    const from = vi.fn(() => ({ select }));
    const rpc = vi.fn();
    const bridge = setup({ from, rpc });

    await bridge.dispatch({
      requestId: "request-1",
      action: "get_question",
      payload: { questionId: 42 },
    });

    expect(from).toHaveBeenCalledWith("study_questions");
    expect(eqId).toHaveBeenCalledWith("id", 42);
    expect(eqPublished).toHaveBeenCalledWith("published", true);
    expect(rpc).not.toHaveBeenCalled();
    expect(JSON.parse(bridge.postMessage.mock.calls[0][0])).toMatchObject({
      action: "study_response",
      requestId: "request-1",
      ok: true,
      data: row,
    });
    bridge.cleanup();
  });

  it("emite tentativas server-side e filtra tokens malformados", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        attempts: [
          { question_id: 42, attempt_id: attemptId },
          { question_id: 43, attempt_id: "not-a-uuid" },
        ],
      },
      error: null,
    });
    const bridge = setup({ from: vi.fn(), rpc });

    await bridge.dispatch({
      requestId: "request-2",
      action: "begin_answer_attempts",
      payload: { questionIds: [42, 43] },
    });

    expect(rpc).toHaveBeenCalledWith("begin_study_question_answer_attempts", {
      p_question_ids: [42, 43],
    });
    expect(
      JSON.parse(bridge.postMessage.mock.calls[0][0]).data.attempts,
    ).toEqual([{ questionId: 42, attemptId }]);
    bridge.cleanup();
  });

  it("corrige somente com tentativa emitida pelo servidor", async () => {
    const rpc = vi.fn().mockResolvedValue({
      data: {
        correct: true,
        explanation: "Explicação oficial.",
        replayed: false,
      },
      error: null,
    });
    const bridge = setup({ from: vi.fn(), rpc });

    await bridge.dispatch({
      requestId: "request-3",
      action: "check_answer",
      payload: { questionId: 42, selectedOptionId: "b", attemptId },
    });

    expect(rpc).toHaveBeenCalledWith("check_study_question_answer", {
      p_question_id: 42,
      p_selected_answer: "b",
      p_attempt_id: attemptId,
    });
    expect(JSON.parse(bridge.postMessage.mock.calls[0][0]).data).toEqual({
      correct: true,
      explanation: "Explicação oficial.",
      replayed: false,
    });
    bridge.cleanup();
  });

  it("encaminha a resposta corrigida e exige confirmação da área de estudos", async () => {
    const bridge = setup({ from: vi.fn(), rpc: vi.fn() });
    bridge.addListener("editalradar:native-study-progress", (event) => {
      event.detail.acknowledged = true;
    });
    await bridge.dispatch({
      requestId: "request-progress",
      action: "record_answer_progress",
      payload: {
        questionId: 42,
        selectedOptionId: "b",
        correct: true,
        attemptId,
        origin: "exam_import",
      },
    });
    expect(bridge.dispatchEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        type: "editalradar:native-study-progress",
        detail: expect.objectContaining({
          questionId: 42,
          selectedOptionId: "b",
          correct: true,
          attemptId,
          origin: "exam_import",
          acknowledged: false,
        }),
      }),
    );
    expect(JSON.parse(bridge.postMessage.mock.calls[0][0])).toMatchObject({
      requestId: "request-progress",
      ok: true,
      data: { accepted: true, persistence: "local_state" },
    });
    bridge.cleanup();
  });

  it("não confirma o histórico quando nenhum listener da área de estudos o recebe", async () => {
    const bridge = setup({ from: vi.fn(), rpc: vi.fn() });
    await bridge.dispatch({
      requestId: "request-progress-unhandled",
      action: "record_answer_progress",
      payload: {
        questionId: 42,
        selectedOptionId: "b",
        correct: true,
        attemptId,
        origin: "exam_import",
      },
    });
    expect(JSON.parse(bridge.postMessage.mock.calls[0][0])).toMatchObject({
      requestId: "request-progress-unhandled",
      ok: false,
      error: "A área de estudos não confirmou o registro do histórico.",
    });
    bridge.cleanup();
  });

  it("rejeita dados inválidos ao registrar o histórico nativo", async () => {
    const bridge = setup({ from: vi.fn(), rpc: vi.fn() });
    await bridge.dispatch({
      requestId: "request-invalid-progress",
      action: "record_answer_progress",
      payload: {
        questionId: 42,
        selectedOptionId: "b",
        correct: true,
        attemptId: "invented",
        origin: "exam_import",
      },
    });
    expect(bridge.dispatchEvent).not.toHaveBeenCalled();
    expect(JSON.parse(bridge.postMessage.mock.calls[0][0]).ok).toBe(false);
    bridge.cleanup();
  });

  it("mantém o identificador de resposta quando o payload excede o limite", async () => {
    const oversizedRow = { id: 42, prompt: "x".repeat(33_000) };
    const maybeSingle = vi.fn().mockResolvedValue({
      data: oversizedRow,
      error: null,
    });
    const eqPublished = vi.fn(() => ({ maybeSingle }));
    const eqId = vi.fn(() => ({ eq: eqPublished }));
    const select = vi.fn(() => ({ eq: eqId }));
    const bridge = setup({ from: vi.fn(() => ({ select })), rpc: vi.fn() });

    await bridge.dispatch({
      requestId: "request-oversized",
      action: "get_question",
      payload: { questionId: 42 },
    });

    expect(JSON.parse(bridge.postMessage.mock.calls[0][0])).toMatchObject({
      action: "study_response",
      requestId: "request-oversized",
      ok: false,
    });
    bridge.cleanup();
  });

  it("rejeita ações desconhecidas e tentativas inventadas", async () => {
    const rpc = vi.fn();
    const bridge = setup({ from: vi.fn(), rpc });

    await bridge.dispatch({
      requestId: "request-4",
      action: "read_answer_key",
      payload: {},
    });
    expect(JSON.parse(bridge.postMessage.mock.calls[0][0])).toMatchObject({
      action: "study_response",
      requestId: "request-4",
      ok: false,
    });
    expect(rpc).not.toHaveBeenCalled();
    bridge.cleanup();
  });

  it("valida quantidade e formato dos IDs antes de chamar a RPC", async () => {
    const rpc = vi.fn();
    const bridge = setup({ from: vi.fn(), rpc });

    await bridge.dispatch({
      requestId: "request-5",
      action: "begin_answer_attempts",
      payload: {
        questionIds: Array.from({ length: 81 }, (_, index) => index + 1),
      },
    });
    expect(rpc).not.toHaveBeenCalled();
    expect(JSON.parse(bridge.postMessage.mock.calls[0][0]).ok).toBe(false);
    bridge.cleanup();
  });

  it("emite URL assinada curta apenas para imagem oficial aprovada", async () => {
    const hash = "a".repeat(64);
    const imagePath = `${hash}/page-0007.jpg`;
    const row = {
      id: 42,
      prompt: "Enunciado literal",
      options: [{ id: "a", text: "A" }],
      origin: "exam_import",
      review_status: "admin_approved",
      source_document_sha256: hash,
      source_page: 7,
      source_page_image_path: imagePath,
    };
    const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
    const eqPublished = vi.fn(() => ({ maybeSingle }));
    const eqId = vi.fn(() => ({ eq: eqPublished }));
    const select = vi.fn(() => ({ eq: eqId }));
    const createSignedUrl = vi.fn().mockResolvedValue({
      data: { signedUrl: "https://storage.example/signed-page.jpg" },
      error: null,
    });
    const storageFrom = vi.fn(() => ({ createSignedUrl }));
    const bridge = setup({
      from: vi.fn(() => ({ select })),
      rpc: vi.fn(),
      storage: { from: storageFrom },
    });

    await bridge.dispatch({
      requestId: "request-image-approved",
      action: "get_question",
      payload: { questionId: 42 },
    });

    expect(storageFrom).toHaveBeenCalledWith("official-exam-question-images");
    expect(createSignedUrl).toHaveBeenCalledWith(imagePath, 300);
    const responseData = JSON.parse(bridge.postMessage.mock.calls[0][0]).data;
    expect(responseData).toMatchObject({
      source_page_image_url: "https://storage.example/signed-page.jpg",
    });
    bridge.cleanup();
  });

  it("não assina imagens pendentes nem caminhos que não correspondem ao PDF", async () => {
    const row = {
      id: 42,
      prompt: "Enunciado literal",
      options: [{ id: "a", text: "A" }],
      origin: "exam_import",
      review_status: "manual_review",
      source_document_sha256: "a".repeat(64),
      source_page: 7,
      source_page_image_path: `${"b".repeat(64)}/page-0007.jpg`,
    };
    const maybeSingle = vi.fn().mockResolvedValue({ data: row, error: null });
    const eqPublished = vi.fn(() => ({ maybeSingle }));
    const eqId = vi.fn(() => ({ eq: eqPublished }));
    const select = vi.fn(() => ({ eq: eqId }));
    const storageFrom = vi.fn();
    const bridge = setup({
      from: vi.fn(() => ({ select })),
      rpc: vi.fn(),
      storage: { from: storageFrom },
    });

    await bridge.dispatch({
      requestId: "request-image-pending",
      action: "get_question",
      payload: { questionId: 42 },
    });

    expect(storageFrom).not.toHaveBeenCalled();
    const responseData = JSON.parse(bridge.postMessage.mock.calls[0][0]).data;
    expect(responseData).not.toHaveProperty("source_page_image_url");
    bridge.cleanup();
  });

  it("carrega somente aulas publicadas do catálogo persistente", async () => {
    const rows = [
      {
        id: "lesson-1",
        title: "Direito Constitucional",
        subject: "Constitucional",
        topic: "Controle",
        channel: "Canal oficial",
        video_id: "abcdefghijk",
        description: "Aula",
      },
    ];
    const order = vi.fn().mockResolvedValue({ data: rows, error: null });
    const orderSubject = vi.fn(() => ({ order }));
    const eq = vi.fn(() => ({ order: orderSubject }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    const bridge = setup({ from, rpc: vi.fn() });

    await bridge.dispatch({
      requestId: "video-catalog",
      action: "get_video_lessons",
      payload: {},
    });

    expect(from).toHaveBeenCalledWith("video_lessons");
    expect(eq).toHaveBeenCalledWith("published", true);
    expect(
      JSON.parse(bridge.postMessage.mock.calls[0][0]).data.lessons,
    ).toMatchObject([{ id: "lesson-1", videoId: "abcdefghijk" }]);
    bridge.cleanup();
  });

  it("carrega progresso somente para o usuário autenticado", async () => {
    const order = vi.fn().mockResolvedValue({
      data: [
        {
          video_id: "abcdefghijk",
          completed_at: "2026-12-07T00:00:00Z",
          last_position_seconds: 25,
        },
      ],
      error: null,
    });
    const eq = vi.fn(() => ({ order }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    const auth = {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "auth-user" } },
        error: null,
      }),
    };
    const bridge = setup({ from, rpc: vi.fn(), auth });
    await bridge.dispatch({
      requestId: "video-progress",
      action: "load_video_lesson_progress",
      payload: {},
    });
    expect(eq).toHaveBeenCalledWith("user_id", "auth-user");
    expect(
      JSON.parse(bridge.postMessage.mock.calls[0][0]).data.progress,
    ).toMatchObject([
      { videoId: "abcdefghijk", watched: true, lastPositionSeconds: 25 },
    ]);
    bridge.cleanup();
  });

  it("salva progresso com user_id derivado da sessão e valida o ID do vídeo", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => ({ upsert }));
    const auth = {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "auth-user" } },
        error: null,
      }),
    };
    const bridge = setup({ from, rpc: vi.fn(), auth });
    await bridge.dispatch({
      requestId: "video-save",
      action: "save_video_lesson_progress",
      payload: {
        videoId: "abcdefghijk",
        watched: true,
        opened: true,
        lastPositionSeconds: 42,
      },
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "auth-user",
        video_id: "abcdefghijk",
        last_position_seconds: 42,
      }),
      { onConflict: "user_id,video_id" },
    );
    expect(JSON.parse(bridge.postMessage.mock.calls[0][0]).data).toEqual({
      saved: true,
    });
    bridge.cleanup();
  });

  it("preserva a posição existente ao registrar apenas abertura ou conclusão", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn(() => ({ upsert }));
    const auth = {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "auth-user" } },
        error: null,
      }),
    };
    const bridge = setup({ from, rpc: vi.fn(), auth });
    await bridge.dispatch({
      requestId: "video-open",
      action: "save_video_lesson_progress",
      payload: { videoId: "abcdefghijk", opened: true },
    });
    expect(upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "auth-user",
        video_id: "abcdefghijk",
      }),
      { onConflict: "user_id,video_id" },
    );
    expect(upsert.mock.calls[0][0]).not.toHaveProperty("last_position_seconds");
    bridge.cleanup();
  });

  it("encaminha busca dinâmica pela Edge Function autenticada", async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: {
        videos: [{ videoId: "abcdefghijk", title: "Aula", channel: "Canal" }],
      },
      error: null,
    });
    const auth = {
      getUser: vi.fn().mockResolvedValue({
        data: { user: { id: "auth-user" } },
        error: null,
      }),
    };
    const bridge = setup({
      from: vi.fn(),
      rpc: vi.fn(),
      auth,
      functions: { invoke },
    });
    await bridge.dispatch({
      requestId: "video-search",
      action: "search_video_lessons",
      payload: { query: "controle de constitucionalidade" },
    });
    expect(invoke).toHaveBeenCalledWith("search-video-lessons", {
      body: {
        query: "controle de constitucionalidade",
        subject: "",
        board: "",
      },
    });
    expect(
      JSON.parse(bridge.postMessage.mock.calls[0][0]).data.videos,
    ).toMatchObject([{ videoId: "abcdefghijk", title: "Aula" }]);
    bridge.cleanup();
  });
});
