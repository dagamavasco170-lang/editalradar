import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  MAX_QUESTION_NOTE_LENGTH,
  mergeQuestionNotes,
} from "./lib/question-notes.js";
import {
  questionBank,
  questionProgressStorageKey,
} from "./lib/question-bank.js";
import {
  loadQuestionProgressWithNotes as loadQuestionProgress,
  mergeQuestionProgressWithNotes as mergeQuestionProgress,
} from "./lib/question-progress-notes.js";
import { buildQuestionBankView } from "./lib/question-bank-view.js";
import {
  loadQuestionFilterPresets,
  mergeQuestionFilterPresets,
  questionFilterPresetsStorageKey,
} from "./lib/question-filter-presets.js";
import PanelErrorBoundary from "./PanelErrorBoundary.jsx";
import { buildQuestionProgressMetrics } from "./lib/question-progress-metrics.js";
import { buildPerformanceReport } from "./lib/performance-report.js";
import {
  createFocusTimerDeadline,
  getFocusTimerRemainingSeconds,
} from "./lib/focus-timer.js";
import {
  buildTutorSignals,
  buildAdaptiveQuestionPlan,
  buildAdaptiveTutorFeedback,
  matchesTopicScope,
} from "./lib/tutor-intelligence.js";
import { buildAdaptiveQuestionQueue } from "./lib/adaptive-question-queue.js";
import {
  buildConfusionPatterns,
  buildPersonalizedRecoveryAdvice,
} from "./lib/tutor-intelligence.js";
import {
  buildGeneratedPractice,
  evaluateReasoningRubric,
  loadConceptMastery,
  saveConceptMastery,
  mergeConceptMastery,
} from "./lib/tutor-generated-practice.js";
import {
  auditStudyQuestionBank,
  inspectStudyQuestion,
} from "./radar-ai/question-intelligence.js";
import {
  buildRadarLearningInsights,
  selectQuestionWithLearningProfile,
} from "./radar-ai/question-tutor-integration.js";
import {
  buildMisconceptionDiagnosis,
  buildTeacherRecoveryPlan,
  resolveTeacherRecoveryExplanation,
} from "./radar-ai/study-recovery-quality.js";
import QuestionIssueReportForm from "./QuestionIssueReportForm.jsx";
import { checkDatabaseStudyQuestionAnswer } from "./lib/check-study-question-answer.js";
import {
  resolveStudyPlanState,
  updateStudyPlanState,
  isStudyPlanStateOwnedByUser,
  buildStudyPlanProgress,
} from "./lib/study-plan-session.js";
import {
  getNextStudyQuestionIndex,
  resolveStudyQuestion,
} from "./lib/study-question-selection.js";
import { getStudyAnswerCheckErrorMessage } from "./lib/study-answer-check-error.js";
import { isAndroidApp, sendNativeMessage } from "./lib/android-bridge.js";
import {
  formatStudyQuestionExplanation,
  generateStudyQuestionExplanation,
} from "./lib/generate-study-question-explanation.js";

const SimulatorPanel = React.lazy(() => import("./SimulatorPanel.jsx"));
const ExamSourcesPanel = React.lazy(() => import("./ExamSourcesPanel.jsx"));
const TutorPanel = React.lazy(() => import("./TutorPanel.jsx"));
const VideoLessonsPanel = React.lazy(() => import("./VideoLessonsPanel.jsx"));

const subjects = [
  "Língua Portuguesa",
  "Direito Constitucional",
  "Raciocínio lógico",
  "Direito Administrativo",
  "Informática",
];
const days = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];
const studySections = [
  { id: "visao-geral", label: "Visão geral" },
  { id: "plano", label: "Plano de estudos" },
  { id: "questoes", label: "Questões" },
  { id: "professor", label: "Professor IA" },
  { id: "simulados", label: "Simulados" },
  { id: "provas", label: "Provas oficiais" },
  { id: "videoaulas", label: "Videoaulas" },
  { id: "desempenho", label: "Desempenho" },
  { id: "foco", label: "Foco" },
];
const storageKey = (userId) => "er-study-plan:" + (userId || "visitor");
const focusStorageKey = (userId) =>
  "er-focus-sessions:" + (userId || "visitor");
const loadFocusSessions = (userId) => {
  try {
    const value = Number(localStorage.getItem(focusStorageKey(userId)) || 0);
    return Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
  } catch {
    return 0;
  }
};
const formatClock = (seconds) =>
  String(Math.floor(seconds / 60)).padStart(2, "0") +
  ":" +
  String(seconds % 60).padStart(2, "0");
const rightsBasisLabel = (value) =>
  ({
    official_publication: "publicação oficial de ato da banca/órgão",
    public_domain: "domínio público",
    permission_granted: "autorização expressa",
    cc_by: "licença CC BY",
    cc_by_sa: "licença CC BY-SA",
  })[value] || "fundamento revisado";

const loadPlan = (userId) => {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey(userId)) || "{}");
    return {
      hours: [5, 8, 10, 15, 20].includes(Number(value.hours))
        ? Number(value.hours)
        : 10,
      days:
        Array.isArray(value.days) && value.days.length
          ? value.days
          : days.slice(0, 5),
      done: Array.isArray(value.done) ? value.done : [],
    };
  } catch {
    return { hours: 10, days: days.slice(0, 5), done: [] };
  }
};

export default function StudyArea({
  selected,
  tasks,
  progress,
  onToggleTask,
  onBackDetails,
  onClearFocus,
  userId,
  authClient,
}) {
  const activeUserId = userId || null;
  const [planState, setPlanState] = useState(() => ({
    userId: activeUserId,
    data: loadPlan(activeUserId),
  }));
  const plan = resolveStudyPlanState(planState, activeUserId, loadPlan).data;
  const [activeStudySection, setActiveStudySection] = useState("visao-geral");
  const studyPageRef = useRef(null);
  const studyTabRefs = useRef([]);
  const [simulatorVisited, setSimulatorVisited] = useState(false);
  const [officialExamsVisited, setOfficialExamsVisited] = useState(false);
  const openStudySection = (section) => {
    setActiveStudySection(section);
    if (section === "videoaulas" && isAndroidApp()) {
      sendNativeMessage("open_native_study_video_lessons", {
        userId: activeUserId,
      });
    }
    if (section === "foco" && isAndroidApp()) {
      sendNativeMessage("open_native_study_focus", {
        userId: activeUserId,
      });
    }
    if (section === "simulados") setSimulatorVisited(true);
    if (section === "provas") setOfficialExamsVisited(true);
    studyPageRef.current?.scrollIntoView?.({
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
        ? "auto"
        : "smooth",
      block: "start",
    });
  };
  useEffect(() => {
    const returnToStudyOverview = () => {
      setActiveStudySection("visao-geral");
    };
    window.addEventListener(
      "editalradar-native-video-lessons-closed",
      returnToStudyOverview,
    );
    window.addEventListener(
      "editalradar-native-study-focus-closed",
      returnToStudyOverview,
    );
    return () => {
      window.removeEventListener(
        "editalradar-native-video-lessons-closed",
        returnToStudyOverview,
      );
      window.removeEventListener(
        "editalradar-native-study-focus-closed",
        returnToStudyOverview,
      );
    };
  }, []);

  const handleStudyTabKeyDown = (event, index) => {
    let nextIndex = index;
    if (event.key === "ArrowRight")
      nextIndex = (index + 1) % studySections.length;
    else if (event.key === "ArrowLeft")
      nextIndex = (index - 1 + studySections.length) % studySections.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = studySections.length - 1;
    else return;
    event.preventDefault();
    const nextSection = studySections[nextIndex];
    studyTabRefs.current[nextIndex]?.focus();
    openStudySection(nextSection.id);
    studyTabRefs.current[nextIndex]?.scrollIntoView?.({
      block: "nearest",
      inline: "nearest",
    });
  };
  const [discipline, setDiscipline] = useState("Todas");
  const [board, setBoard] = useState("Todas");
  const [topic, setTopic] = useState("Todos os assuntos");
  const [examYear, setExamYear] = useState("Todos");
  const [difficulty, setDifficulty] = useState("Todas");
  const [sortBy, setSortBy] = useState("original");
  const [collection, setCollection] = useState("all");
  const [questionPresetName, setQuestionPresetName] = useState("");
  const [questionPresetMessage, setQuestionPresetMessage] = useState("");
  const [questionSearch, setQuestionSearch] = useState("");
  const [originFilter, setOriginFilter] = useState("Todas");
  const [licensedQuestions, setLicensedQuestions] = useState([]);
  const [licensedQuestionStatus, setLicensedQuestionStatus] =
    useState("loading");
  const [index, setIndex] = useState(0);
  const [pinnedQuestion, setPinnedQuestion] = useState(null);
  const [questionNoteDraftState, setQuestionNoteDraftState] = useState({
    userId: activeUserId,
    questionId: "",
    text: "",
  });
  const [questionNoteMessageState, setQuestionNoteMessageState] = useState({
    userId: activeUserId,
    questionId: "",
    message: "",
  });
  const [answer, setAnswer] = useState("");
  const [checked, setChecked] = useState(false);
  const [checking, setChecking] = useState(false);
  const [generatingExplanation, setGeneratingExplanation] = useState(false);
  const [answerFeedback, setAnswerFeedback] = useState(null);
  const [alternativeTutorOpen, setAlternativeTutorOpen] = useState(false);
  const [adaptiveFeedback, setAdaptiveFeedback] = useState(null);
  const [recoveryTopic, setRecoveryTopic] = useState(null);
  const [recoveryConfirmed, setRecoveryConfirmed] = useState(false);
  const [recoveryReflection, setRecoveryReflection] = useState("");
  const [recoveryReflectionConfirmed, setRecoveryReflectionConfirmed] =
    useState(false);
  const [generatedReasoning, setGeneratedReasoning] = useState({
    concept: "",
    application: "",
    justification: "",
  });
  const [generatedAssessment, setGeneratedAssessment] = useState(null);
  const [conceptMasteryState, setConceptMasteryState] = useState(() => ({
    userId: activeUserId,
    data: loadConceptMastery(activeUserId),
  }));
  const [conceptMasteryReady, setConceptMasteryReady] = useState(
    !activeUserId || !authClient,
  );
  const [conceptMasterySyncStatus, setConceptMasterySyncStatus] = useState(
    activeUserId && authClient ? "loading" : "local",
  );
  const conceptMastery =
    conceptMasteryState.userId === activeUserId
      ? conceptMasteryState.data
      : loadConceptMastery(activeUserId);
  const [questionProgressReady, setQuestionProgressReady] = useState(
    !activeUserId || !authClient,
  );
  const [questionSyncStatus, setQuestionSyncStatus] = useState(
    activeUserId ? "loading" : "local",
  );
  const [questionProgressState, setQuestionProgressState] = useState(() => ({
    userId: activeUserId,
    data: loadQuestionProgress(activeUserId),
  }));
  const questionProgress =
    questionProgressState.userId === activeUserId
      ? questionProgressState.data
      : loadQuestionProgress(activeUserId);
  const [questionFilterPresetsState, setQuestionFilterPresetsState] = useState(
    () => ({
      userId: activeUserId,
      data: loadQuestionFilterPresets(activeUserId),
    }),
  );
  const questionFilterPresets =
    questionFilterPresetsState.userId === activeUserId
      ? questionFilterPresetsState.data
      : loadQuestionFilterPresets(activeUserId);
  const [timerMinutes, setTimerMinutes] = useState(25);
  const [timerRemaining, setTimerRemaining] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [timerDeadline, setTimerDeadline] = useState(null);
  const [focusSessions, setFocusSessions] = useState(() =>
    loadFocusSessions(activeUserId),
  );
  const [timerNotice, setTimerNotice] = useState("");

  useEffect(() => {
    setPlanState({ userId: activeUserId, data: loadPlan(activeUserId) });
  }, [activeUserId]);
  useEffect(() => {
    setQuestionProgressState({
      userId: activeUserId,
      data: loadQuestionProgress(activeUserId),
    });
    setQuestionFilterPresetsState({
      userId: activeUserId,
      data: loadQuestionFilterPresets(activeUserId),
    });
    setQuestionProgressReady(!activeUserId || !authClient);
    setQuestionSyncStatus(activeUserId ? "loading" : "local");
    setLicensedQuestions([]);
    setLicensedQuestionStatus("loading");
    setDiscipline("Todas");
    setBoard("Todas");
    setDifficulty("Todas");
    setCollection("all");
    setQuestionSearch("");
    setOriginFilter("Todas");
    setIndex(0);
    setPinnedQuestion(null);
    setAnswer("");
    setChecked(false);
    setAnswerFeedback(null);
    setAdaptiveFeedback(null);
    setTimerRunning(false);
    setTimerDeadline(null);
    setTimerRemaining(timerMinutes * 60);
    setFocusSessions(loadFocusSessions(activeUserId));
    setTimerNotice("");
  }, [activeUserId]);
  useEffect(() => {
    if (!timerRunning || timerDeadline === null) return undefined;
    const updateRemaining = () => {
      setTimerRemaining(getFocusTimerRemainingSeconds(timerDeadline));
    };
    updateRemaining();
    const interval = window.setInterval(updateRemaining, 1000);
    return () => window.clearInterval(interval);
  }, [timerRunning, timerDeadline]);
  useEffect(() => {
    if (!timerRunning || timerRemaining !== 0) return;
    setTimerRunning(false);
    setTimerDeadline(null);
    const nextCount = focusSessions + 1;
    setFocusSessions(nextCount);
    try {
      localStorage.setItem(focusStorageKey(activeUserId), String(nextCount));
    } catch {}
    setTimerNotice("Sessão concluída! Faça uma pausa e volte com energia.");
  }, [timerRunning, timerRemaining, activeUserId]);
  useEffect(() => {
    if (!isStudyPlanStateOwnedByUser(planState, activeUserId)) return;
    try {
      localStorage.setItem(
        storageKey(activeUserId),
        JSON.stringify(planState.data),
      );
    } catch {}
  }, [planState, activeUserId]);
  useEffect(() => {
    setConceptMasteryState({
      userId: activeUserId,
      data: loadConceptMastery(activeUserId),
    });
    setConceptMasteryReady(!activeUserId || !authClient);
    setConceptMasterySyncStatus(
      activeUserId && authClient ? "loading" : "local",
    );
    setGeneratedReasoning({ concept: "", application: "", justification: "" });
    setGeneratedAssessment(null);
  }, [activeUserId, authClient]);
  useEffect(() => {
    if (conceptMasteryState.userId !== activeUserId) return;
    saveConceptMastery(activeUserId, conceptMasteryState.data);
  }, [conceptMasteryState, activeUserId]);
  useEffect(() => {
    let cancelled = false;
    if (!activeUserId || !authClient) {
      setConceptMasteryReady(true);
      setConceptMasterySyncStatus("local");
      return undefined;
    }
    setConceptMasteryReady(false);
    setConceptMasterySyncStatus("loading");
    const loadCloudMastery = async () => {
      try {
        const { data, error } = await authClient
          .from("user_data")
          .select("concept_mastery")
          .eq("user_id", activeUserId)
          .maybeSingle();
        if (error) throw error;
        if (cancelled) return;
        const local = loadConceptMastery(activeUserId);
        const merged = mergeConceptMastery(data?.concept_mastery, local);
        setConceptMasteryState({ userId: activeUserId, data: merged });
        setConceptMasterySyncStatus("synced");
      } catch {
        if (!cancelled) setConceptMasterySyncStatus("local");
      } finally {
        if (!cancelled) setConceptMasteryReady(true);
      }
    };
    void loadCloudMastery();
    return () => {
      cancelled = true;
    };
  }, [activeUserId, authClient]);
  useEffect(() => {
    if (
      !activeUserId ||
      !authClient ||
      !conceptMasteryReady ||
      conceptMasteryState.userId !== activeUserId
    )
      return undefined;
    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      setConceptMasterySyncStatus("syncing");
      try {
        const { error } = await authClient.from("user_data").upsert({
          user_id: activeUserId,
          concept_mastery: conceptMasteryState.data,
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        if (!cancelled) setConceptMasterySyncStatus("synced");
      } catch {
        if (!cancelled) setConceptMasterySyncStatus("local");
      }
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [activeUserId, authClient, conceptMasteryReady, conceptMasteryState]);

  useEffect(() => {
    let cancelled = false;
    if (!activeUserId || !authClient) {
      setQuestionProgressReady(true);
      setQuestionSyncStatus("local");
      return undefined;
    }
    const localProgress = loadQuestionProgress(activeUserId);
    setQuestionProgressReady(false);
    setQuestionSyncStatus("loading");
    const loadCloudProgress = async () => {
      try {
        const { data, error } = await authClient
          .from("user_data")
          .select("question_progress")
          .eq("user_id", activeUserId)
          .maybeSingle();
        if (error) throw error;
        if (cancelled) return;
        setQuestionProgressState((current) => {
          const newestLocal =
            current.userId === activeUserId ? current.data : localProgress;
          return {
            userId: activeUserId,
            data: mergeQuestionProgress(data?.question_progress, newestLocal),
          };
        });
        setQuestionFilterPresetsState((current) => {
          const newestLocal =
            current.userId === activeUserId
              ? current.data
              : loadQuestionFilterPresets(activeUserId);
          return {
            userId: activeUserId,
            data: mergeQuestionFilterPresets(
              data?.question_progress?.savedFilters,
              newestLocal,
            ),
          };
        });
        setQuestionSyncStatus("synced");
      } catch {
        if (!cancelled) setQuestionSyncStatus("local");
      } finally {
        if (!cancelled) setQuestionProgressReady(true);
      }
    };
    void loadCloudProgress();
    return () => {
      cancelled = true;
    };
  }, [activeUserId, authClient]);

  useEffect(() => {
    let cancelled = false;
    let loading = false;
    let lastRefreshAt = 0;
    if (!authClient) {
      setLicensedQuestions([]);
      setLicensedQuestionStatus("fallback");
      return undefined;
    }

    const loadLicensedQuestions = async (force = false) => {
      if (loading) return;
      const now = Date.now();
      // Evita várias consultas seguidas quando foco e visibilidade disparam juntos.
      if (!force && now - lastRefreshAt < 1200) return;
      loading = true;
      lastRefreshAt = now;
      setLicensedQuestionStatus((current) =>
        current === "loading" ? "loading" : "refreshing",
      );
      try {
        const records = [];
        const pageSize = 500;
        for (let offset = 0; !cancelled; offset += pageSize) {
          const { data, error } = await authClient
            .from("study_questions")
            .select(
              "id, discipline, topic, difficulty, board, exam_name, exam_year, prompt, options, source_url, license_status, rights_basis, origin, review_status",
            )
            .eq("published", true)
            .order("created_at", { ascending: false })
            .range(offset, offset + pageSize - 1);
          if (error) throw error;
          const page = Array.isArray(data) ? data : [];
          records.push(...page);
          if (page.length < pageSize) break;
        }
        if (cancelled) return;
        const rows = records
          .map((record) => ({
            id: "licensed-" + record.id,
            databaseId: record.id,
            origin:
              record.origin === "ai_generated"
                ? "generated"
                : record.origin === "exam_import"
                  ? "exam_import"
                  : "licensed",
            discipline: record.discipline,
            topic: record.topic,
            difficulty: record.difficulty,
            board: record.board,
            examName: record.exam_name,
            examYear: record.exam_year,
            prompt: record.prompt,
            options: (Array.isArray(record.options) ? record.options : []).map(
              (option) => [option.text, option.id],
            ),
            sourceUrl: record.source_url,
            licenseStatus: record.license_status,
            rightsBasis: record.rights_basis,
            reviewStatus: record.review_status,
          }))
          .filter((question) => question.options.length >= 2);
        setLicensedQuestions(rows);
        setLicensedQuestionStatus("ready");
      } catch {
        // Preserva a última versão carregada quando a rede falhar durante uma atualização.
        if (!cancelled) setLicensedQuestionStatus("unavailable");
      } finally {
        loading = false;
      }
    };

    const refreshOnFocus = () => void loadLicensedQuestions(false);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible")
        void loadLicensedQuestions(false);
    };
    const refreshOnRequest = () => void loadLicensedQuestions(true);

    window.addEventListener("focus", refreshOnFocus);
    window.addEventListener("pageshow", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("editalradar:refresh-questions", refreshOnRequest);
    void loadLicensedQuestions(true);

    return () => {
      cancelled = true;
      window.removeEventListener("focus", refreshOnFocus);
      window.removeEventListener("pageshow", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener(
        "editalradar:refresh-questions",
        refreshOnRequest,
      );
    };
  }, [authClient]);

  useEffect(() => {
    if (
      !activeUserId ||
      !authClient ||
      !questionProgressReady ||
      questionProgressState.userId !== activeUserId
    )
      return undefined;
    let cancelled = false;
    const timeout = window.setTimeout(async () => {
      setQuestionSyncStatus("syncing");
      try {
        const { error } = await authClient.from("user_data").upsert({
          user_id: activeUserId,
          question_progress: {
            ...questionProgressState.data,
            savedFilters: questionFilterPresets,
          },
          updated_at: new Date().toISOString(),
        });
        if (error) throw error;
        if (!cancelled) setQuestionSyncStatus("synced");
      } catch {
        if (!cancelled) setQuestionSyncStatus("local");
      }
    }, 500);
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
    };
  }, [
    activeUserId,
    authClient,
    questionProgressReady,
    questionProgressState,
    questionFilterPresets,
  ]);

  useEffect(() => {
    if (questionProgressState.userId !== activeUserId) return;
    try {
      localStorage.setItem(
        questionProgressStorageKey(activeUserId),
        JSON.stringify(questionProgressState.data),
      );
    } catch {
      /* O banco continua utilizável durante esta sessão. */
    }
  }, [questionProgressState, activeUserId]);
  useEffect(() => {
    if (questionFilterPresetsState.userId !== activeUserId) return;
    try {
      localStorage.setItem(
        questionFilterPresetsStorageKey(activeUserId),
        JSON.stringify(questionFilterPresetsState.data),
      );
    } catch {
      /* Os filtros continuam disponíveis durante esta sessão. */
    }
  }, [questionFilterPresetsState, activeUserId]);

  const latestAttempts = useMemo(() => {
    const latest = {};
    for (const attempt of questionProgress.attempts)
      latest[attempt.questionId] = attempt;
    return latest;
  }, [questionProgress.attempts]);
  const savedQuestions = useMemo(
    () => new Set(questionProgress.saved),
    [questionProgress.saved],
  );
  const allQuestions = useMemo(
    () =>
      [...questionBank, ...licensedQuestions].map((item) => ({
        ...item,
        quality: inspectStudyQuestion(item),
      })),
    [licensedQuestions],
  );
  const questionBankAudit = useMemo(
    () => auditStudyQuestionBank(allQuestions),
    [allQuestions],
  );
  const simulatorQuestions = useMemo(
    () =>
      allQuestions.filter(
        (question) =>
          question.origin !== "licensed" &&
          (!question.databaseId || Boolean(activeUserId && authClient)),
      ),
    [allQuestions, activeUserId, authClient],
  );
  const questionBankView = useMemo(
    () =>
      buildQuestionBankView({
        questions: allQuestions,
        discipline,
        board,
        topic,
        examYear,
        difficulty,
        originFilter,
        questionSearch,
        collection,
        sortBy,
        latestAttempts,
        savedQuestions,
        attempts: questionProgress.attempts,
      }),
    [
      allQuestions,
      discipline,
      board,
      topic,
      examYear,
      difficulty,
      originFilter,
      questionSearch,
      collection,
      sortBy,
      latestAttempts,
      savedQuestions,
      questionProgress.attempts,
    ],
  );
  const questionBase = questionBankView.base;
  const collectionCounts = questionBankView.counts;
  const filtered = questionBankView.filtered;
  const hasActiveQuestionFilters =
    discipline !== "Todas" ||
    board !== "Todas" ||
    topic !== "Todos os assuntos" ||
    examYear !== "Todos" ||
    difficulty !== "Todas" ||
    originFilter !== "Todas" ||
    questionSearch.trim().length > 0 ||
    sortBy !== "original" ||
    collection !== "all";
  const question = resolveStudyQuestion({ filtered, index, pinnedQuestion });
  const currentQuestionId = question ? String(question.id) : "";
  const lastAnsweredQuestion = questionProgress.lastQuestion
    ? allQuestions.find(
        (item) => String(item.id) === questionProgress.lastQuestion.questionId,
      ) || null
    : null;
  const storedQuestionNote =
    questionProgress.notes?.find(
      (note) => note.questionId === currentQuestionId,
    )?.text || "";
  const questionNoteDraft =
    questionNoteDraftState.userId === activeUserId &&
    questionNoteDraftState.questionId === currentQuestionId
      ? questionNoteDraftState.text
      : storedQuestionNote;
  const questionNoteMessage =
    questionNoteMessageState.userId === activeUserId &&
    questionNoteMessageState.questionId === currentQuestionId
      ? questionNoteMessageState.message
      : "";
  const nextQuestionIndex = getNextStudyQuestionIndex({
    filtered,
    currentQuestionId: question?.id,
    index,
  });
  const hasNextQuestion = nextQuestionIndex < filtered.length;
  const questionQuality = question?.quality || null;
  useEffect(() => {
    setGeneratedReasoning({ concept: "", application: "", justification: "" });
    setGeneratedAssessment(null);
    setAlternativeTutorOpen(false);
  }, [question?.id]);
  const questionAttempt = question ? latestAttempts[question.id] : null;
  const filteredAnsweredCount = useMemo(() => {
    const filteredIds = new Set(filtered.map((item) => item.id));
    const answeredIds = new Set(
      questionProgress.attempts
        .filter((item) => filteredIds.has(item.questionId))
        .map((item) => item.questionId),
    );
    return answeredIds.size;
  }, [filtered, questionProgress.attempts]);
  const progressMetrics = useMemo(
    () =>
      buildQuestionProgressMetrics({
        attempts: questionProgress.attempts,
        questions: allQuestions,
      }),
    [questionProgress.attempts, allQuestions],
  );
  const performanceReport = useMemo(
    () =>
      buildPerformanceReport({
        attempts: questionProgress.attempts,
        questions: allQuestions,
      }),
    [questionProgress.attempts, allQuestions],
  );
  const { totalAttempts, totalCorrect, accuracy, uniqueAnswered } =
    progressMetrics;
  const adaptiveQuestionPlan = useMemo(
    () =>
      buildAdaptiveQuestionPlan({ questions: allQuestions, latestAttempts }),
    [allQuestions, latestAttempts],
  );
  const recoveryQueue = useMemo(
    () =>
      buildAdaptiveQuestionQueue({
        questions: allQuestions,
        latestAttempts,
        attempts: questionProgress.attempts,
      }),
    [allQuestions, latestAttempts, questionProgress.attempts],
  );
  const recoveryTopicQueue = useMemo(() => {
    if (!recoveryTopic) return [];
    const visibleIds = new Set(filtered.map((item) => String(item.id)));
    const questionById = new Map(
      allQuestions.map((item) => [String(item.id), item]),
    );
    return recoveryQueue.filter(
      (id) =>
        visibleIds.has(String(id)) &&
        matchesTopicScope(questionById.get(String(id)), recoveryTopic),
    );
  }, [recoveryTopic, recoveryQueue, filtered, allQuestions]);
  const adaptiveCurrent = question
    ? adaptiveQuestionPlan.find((item) => item.id === question.id)
    : null;
  const recoveryExplanation = resolveTeacherRecoveryExplanation({
    question,
    answerFeedback,
  });
  const confusionPattern = useMemo(
    () =>
      question
        ? buildConfusionPatterns({
            questions: allQuestions,
            attempts: questionProgress.attempts,
            topic: question.topic || question.discipline,
            discipline: question.discipline,
          })
        : null,
    [question, allQuestions, questionProgress.attempts],
  );
  const personalizedRecoveryAdvice = useMemo(
    () =>
      buildPersonalizedRecoveryAdvice({
        pattern: confusionPattern || {},
        explanation: recoveryExplanation,
      }),
    [confusionPattern, recoveryExplanation],
  );
  const misconceptionDiagnosis = useMemo(
    () =>
      !answerFeedback?.correct && question && recoveryExplanation
        ? buildMisconceptionDiagnosis({
            question,
            selectedAnswer: answer,
            explanation: recoveryExplanation,
          })
        : null,
    [question, answer, answerFeedback, recoveryExplanation],
  );
  const teacherRecoveryPlan = useMemo(
    () =>
      checked && !answerFeedback?.correct && question && recoveryExplanation
        ? buildTeacherRecoveryPlan({
            question,
            selectedAnswer:
              question.options?.find((option) => option[1] === answer)?.[0] ||
              answer,
            explanation: recoveryExplanation,
            diagnosis: misconceptionDiagnosis,
            confusionPattern,
          })
        : null,
    [
      checked,
      answerFeedback,
      question,
      answer,
      misconceptionDiagnosis,
      confusionPattern,
      recoveryExplanation,
    ],
  );
  const recoveryScope = recoveryTopic || question;
  const topicRecentAttempts = recoveryScope
    ? questionProgress.attempts
        .filter((item) =>
          matchesTopicScope(
            allQuestions.find((q) => String(q.id) === String(item.questionId)),
            recoveryScope,
          ),
        )
        .slice(-5)
    : [];
  const consecutiveCorrect = topicRecentAttempts
    .slice()
    .reverse()
    .reduce(
      (state, item) =>
        item.correct && !state.stopped
          ? { count: state.count + 1, stopped: false }
          : { count: state.count, stopped: true },
      { count: 0, stopped: false },
    ).count;
  const nextAdaptiveQuestion = () => {
    const targetId = selectQuestionWithLearningProfile({
      currentQuestionId: question?.id,
      plan: adaptiveQuestionPlan,
      filteredQuestions: filtered,
      learningProfile: radarLearningProfile,
    });
    if (!targetId) return;
    const position = filtered.findIndex(
      (q) => String(q.id) === String(targetId),
    );
    if (position >= 0) {
      setIndex(position);
      setAnswer("");
      setChecked(false);
      setAnswerFeedback(null);
      setAdaptiveFeedback(null);
      setRecoveryReflection("");
      setRecoveryReflectionConfirmed(false);
    }
  };
  const startTopicRecovery = (topic, discipline) => {
    const scope = { topic, discipline };
    const candidates = recoveryQueue.filter(
      (item) =>
        matchesTopicScope(
          allQuestions.find((q) => String(q.id) === String(item)),
          scope,
        ) && filtered.some((q) => String(q.id) === String(item)),
    );
    const target = candidates[0];
    if (!target) return;
    const position = filtered.findIndex((q) => String(q.id) === String(target));
    if (position < 0) return;
    setRecoveryTopic(scope);
    setRecoveryConfirmed(false);
    setIndex(position);
    setAnswer("");
    setChecked(false);
    setAnswerFeedback(null);
    setAdaptiveFeedback(null);
    setRecoveryReflection("");
    setRecoveryReflectionConfirmed(false);
  };
  const nextRecoveryQuestion = () => {
    const target = recoveryTopicQueue.find(
      (item) => String(item) !== String(question?.id),
    );
    if (!target) return;
    const position = filtered.findIndex((q) => String(q.id) === String(target));
    if (position >= 0) {
      setIndex(position);
      setAnswer("");
      setChecked(false);
      setAnswerFeedback(null);
      setAdaptiveFeedback(null);
      setRecoveryConfirmed(false);
    }
  };
  const radarLearningProfile = useMemo(
    () =>
      buildRadarLearningInsights({
        attempts: questionProgress.attempts,
        questions: allQuestions,
        studyPlan: { subjects, hours: plan.hours, days: plan.days },
      }),
    [questionProgress.attempts, allQuestions, plan.hours, plan.days],
  );
  const topicMastery = radarLearningProfile.topicMastery;
  const weeklyStudyProgress = radarLearningProfile.weeklyStudyProgress;
  const dueTopics = topicMastery.filter((item) => item.due);
  const tutorSignals = useMemo(
    () =>
      buildTutorSignals({
        topics: topicMastery,
        weeklyProgress: weeklyStudyProgress,
        simulations: questionProgress.simulations,
      }),
    [topicMastery, weeklyStudyProgress, questionProgress.simulations],
  );
  const masteryLabel = {
    "insufficient-data": "Dados insuficientes",
    "needs-review": "Precisa revisar",
    developing: "Em desenvolvimento",
    mastered: "Domínio consolidado",
  };
  const masteryVisual = {
    "insufficient-data": "starting",
    "needs-review": "developing",
    developing: "developing",
    mastered: "strong",
  };
  const sessions = radarLearningProfile.studySessions;
  const dailyGoals = radarLearningProfile.dailyGoals;
  const studyPlanProgress = buildStudyPlanProgress({
    sessions,
    completedSessionIds: plan.done,
  });
  const progressUsesSessionCount = studyPlanProgress.metric === "sessions";
  const progressValue = progressUsesSessionCount
    ? studyPlanProgress.completedSessions
    : studyPlanProgress.completedMinutes;
  const progressMaximum = progressUsesSessionCount
    ? studyPlanProgress.totalSessions
    : studyPlanProgress.plannedMinutes;
  const progressValueText = progressUsesSessionCount
    ? studyPlanProgress.completedSessions +
      " de " +
      studyPlanProgress.totalSessions +
      " sessões concluídas"
    : studyPlanProgress.completedMinutes +
      " de " +
      studyPlanProgress.plannedMinutes +
      " minutos concluídos";
  const update = (patch) =>
    setPlanState((current) =>
      updateStudyPlanState(current, activeUserId, patch, loadPlan),
    );
  const updateQuestionProgress = (updater) => {
    setQuestionProgressState((current) => {
      const base =
        current.userId === activeUserId
          ? current.data
          : loadQuestionProgress(activeUserId);
      const next = typeof updater === "function" ? updater(base) : updater;
      return { userId: activeUserId, data: next };
    });
  };
  useEffect(() => {
    const recordNativeStudyProgress = (event) => {
      const detail = event?.detail;
      if (
        !activeUserId ||
        !Number.isSafeInteger(detail?.questionId) ||
        detail.questionId <= 0 ||
        typeof detail.selectedOptionId !== "string" ||
        !detail.selectedOptionId.trim() ||
        detail.selectedOptionId.length > 64 ||
        typeof detail.correct !== "boolean" ||
        typeof detail.attemptId !== "string" ||
        !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
          detail.attemptId,
        ) ||
        !["exam_import", "ai_generated", "licensed"].includes(detail.origin)
      ) {
        return;
      }
      const progressId = "native-" + detail.attemptId;
      setQuestionProgressState((current) => {
        const base =
          current.userId === activeUserId
            ? current.data
            : loadQuestionProgress(activeUserId);
        if (base.attempts.some((attempt) => attempt.id === progressId)) {
          return current.userId === activeUserId
            ? current
            : { userId: activeUserId, data: base };
        }
        const attemptedAt = new Date().toISOString();
        return {
          userId: activeUserId,
          data: {
            ...base,
            lastQuestion: {
              questionId: "licensed-" + detail.questionId,
              updatedAt: attemptedAt,
            },
            attempts: [
              ...base.attempts,
              {
                id: progressId,
                questionId: "licensed-" + detail.questionId,
                answer: detail.selectedOptionId,
                correct: detail.correct,
                at: attemptedAt,
                source:
                  detail.origin === "exam_import" ||
                  detail.origin === "licensed"
                    ? "prova-real"
                    : "autoral-gerada",
              },
            ].slice(-500),
          },
        };
      });
      // The native caller may acknowledge only after this listener accepts the
      // validated event. This is not a claim that the cloud sync has completed.
      detail.acknowledged = true;
    };
    window.addEventListener(
      "editalradar:native-study-progress",
      recordNativeStudyProgress,
    );
    return () =>
      window.removeEventListener(
        "editalradar:native-study-progress",
        recordNativeStudyProgress,
      );
  }, [activeUserId]);

  const completeSimulation = (summary) => {
    const reviewByQuestion = new Map(
      (summary.review || []).map((item) => [String(item.questionId), item]),
    );
    const attempts = summary.questionIds.map((questionId) => {
      const review = reviewByQuestion.get(String(questionId));
      const question = allQuestions.find(
        (item) => String(item.id) === String(questionId),
      );
      const answerValue = summary.answers[questionId] || "";
      return {
        id: summary.id + ":" + questionId,
        questionId,
        answer: answerValue,
        correct: Boolean(answerValue && review?.correct),
        at: summary.completedAt,
        source:
          question?.origin === "generated"
            ? "autoral-gerada"
            : question?.origin === "licensed" ||
                question?.origin === "exam_import"
              ? "prova-real"
              : "simulado",
        simulationId: summary.id,
      };
    });
    const savedSummary = { ...summary };
    delete savedSummary.review;
    updateQuestionProgress((current) => ({
      ...current,
      attempts: [...current.attempts, ...attempts].slice(-500),
      simulations: [...current.simulations, savedSummary].slice(-100),
    }));
  };
  const resetQuestionSelection = () => {
    setIndex(0);
    setPinnedQuestion(null);
    setAnswer("");
    setChecked(false);
    setAnswerFeedback(null);
  };
  const selectCollection = (next) => {
    setCollection(next);
    resetQuestionSelection();
  };
  const clearQuestionFilters = () => {
    setDiscipline("Todas");
    setBoard("Todas");
    setTopic("Todos os assuntos");
    setExamYear("Todos");
    setDifficulty("Todas");
    setOriginFilter("Todas");
    setQuestionSearch("");
    setSortBy("original");
    setQuestionPresetMessage("");
    selectCollection("all");
  };
  const saveQuestionFilterPreset = () => {
    const name = questionPresetName.trim().slice(0, 40);
    if (!name) {
      setQuestionPresetMessage(
        "Informe um nome para salvar este conjunto de filtros.",
      );
      return;
    }
    if (
      questionFilterPresets.some(
        (preset) =>
          preset.name.toLocaleLowerCase("pt-BR") ===
          name.toLocaleLowerCase("pt-BR"),
      )
    ) {
      setQuestionPresetMessage("Já existe um filtro salvo com esse nome.");
      return;
    }
    const id =
      globalThis.crypto?.randomUUID?.() ||
      "filter-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
    const filters = {
      discipline,
      board,
      topic,
      examYear,
      difficulty,
      originFilter,
      questionSearch,
      sortBy,
    };
    setQuestionFilterPresetsState((current) => {
      const existing =
        current.userId === activeUserId
          ? current.data
          : loadQuestionFilterPresets(activeUserId);
      return {
        userId: activeUserId,
        data: [...existing, { id, name, filters }].slice(-20),
      };
    });
    setQuestionPresetName("");
    setQuestionPresetMessage(
      "Filtros salvos. Você pode reaplicá-los quando quiser.",
    );
  };
  const applyQuestionFilterPreset = (preset) => {
    const filters = preset.filters || {};
    setDiscipline(filters.discipline || "Todas");
    setBoard(filters.board || "Todas");
    setTopic(filters.topic || "Todos os assuntos");
    setExamYear(filters.examYear || "Todos");
    setDifficulty(filters.difficulty || "Todas");
    setOriginFilter(filters.originFilter || "Todas");
    setQuestionSearch(filters.questionSearch || "");
    setSortBy(filters.sortBy || "original");
    setCollection("all");
    resetQuestionSelection();
    setQuestionPresetMessage('Filtros "' + preset.name + '" aplicados.');
  };
  const removeQuestionFilterPreset = (presetId) => {
    setQuestionFilterPresetsState((current) => {
      const existing =
        current.userId === activeUserId
          ? current.data
          : loadQuestionFilterPresets(activeUserId);
      return {
        userId: activeUserId,
        data: existing.filter((preset) => preset.id !== presetId),
      };
    });
    setQuestionPresetMessage("Filtro salvo removido.");
  };
  const setQuestionFilter = (setter, value) => {
    setter(value);
    resetQuestionSelection();
  };
  const resumeLastQuestion = () => {
    if (!lastAnsweredQuestion) return;
    const targetIndex = allQuestions.findIndex(
      (item) => String(item.id) === questionProgress.lastQuestion.questionId,
    );
    if (targetIndex < 0) return;

    setDiscipline("Todas");
    setBoard("Todas");
    setTopic("Todos os assuntos");
    setExamYear("Todos");
    setDifficulty("Todas");
    setOriginFilter("Todas");
    setQuestionSearch("");
    setSortBy("original");
    setCollection("all");
    setIndex(targetIndex);
    setPinnedQuestion(null);
    setAnswer("");
    setChecked(false);
    setAnswerFeedback(null);
    setAdaptiveFeedback(null);
    setAlternativeTutorOpen(false);
    setRecoveryTopic(null);
    setRecoveryConfirmed(false);
    setRecoveryReflection("");
    setRecoveryReflectionConfirmed(false);
    openStudySection("questoes");
  };
  const chooseTimer = (minutes) => {
    setTimerMinutes(minutes);
    setTimerRemaining(minutes * 60);
    setTimerRunning(false);
    setTimerDeadline(null);
    setTimerNotice("");
  };
  const resetTimer = () => {
    setTimerRunning(false);
    setTimerDeadline(null);
    setTimerRemaining(timerMinutes * 60);
    setTimerNotice("");
  };
  const timerProgress = Math.max(
    0,
    Math.min(100, (timerRemaining / (timerMinutes * 60)) * 100),
  );
  const toggleDay = (day) => {
    const removing = plan.days.includes(day);
    const nextDays = removing
      ? plan.days.filter((x) => x !== day)
      : [...plan.days, day];
    if (!nextDays.length) return;
    update({
      days: nextDays,
      done: removing
        ? plan.done.filter((id) => !id.startsWith(day + "-"))
        : plan.done,
    });
  };
  const saveQuestionNote = () => {
    if (!question) return;
    const text = questionNoteDraft.trim() ? questionNoteDraft : "";
    const note = {
      questionId: currentQuestionId,
      text: text.slice(0, MAX_QUESTION_NOTE_LENGTH),
      updatedAt: new Date().toISOString(),
    };
    updateQuestionProgress((current) => ({
      ...current,
      notes: mergeQuestionNotes(current.notes, [note]),
    }));
    setQuestionNoteDraftState({
      userId: activeUserId,
      questionId: currentQuestionId,
      text: note.text,
    });
    setQuestionNoteMessageState({
      userId: activeUserId,
      questionId: currentQuestionId,
      message: note.text
        ? "Anotação salva neste dispositivo."
        : "Anotação removida deste dispositivo.",
    });
  };
  const clearQuestionNote = () => {
    if (!question || !storedQuestionNote) return;
    const note = {
      questionId: currentQuestionId,
      text: "",
      updatedAt: new Date().toISOString(),
    };
    updateQuestionProgress((current) => ({
      ...current,
      notes: mergeQuestionNotes(current.notes, [note]),
    }));
    setQuestionNoteDraftState({
      userId: activeUserId,
      questionId: currentQuestionId,
      text: "",
    });
    setQuestionNoteMessageState({
      userId: activeUserId,
      questionId: currentQuestionId,
      message: "Anotação removida deste dispositivo.",
    });
  };
  const check = async () => {
    if (!question || !answer || checked || checking) return;
    if (question.quality?.status === "blocked") {
      setAnswerFeedback({
        error:
          "Esta questão tem uma inconsistência estrutural e não pode ser corrigida automaticamente até revisão.",
      });
      return;
    }
    setPinnedQuestion(question);
    setChecking(true);
    setAnswerFeedback(null);
    try {
      let correct = false,
        explanation = "",
        explanationError = "";
      let generatedExplanation = false;
      if (question.databaseId) {
        if (!activeUserId)
          throw new Error("Entre na sua conta para corrigir esta questão.");

        const result = await checkDatabaseStudyQuestionAnswer(
          authClient,
          question.databaseId,
          answer,
        );
        correct = result.correct;
        setGeneratingExplanation(true);
        try {
          const generated = await generateStudyQuestionExplanation(
            authClient,
            question.databaseId,
            result.attemptId,
          );
          explanation = formatStudyQuestionExplanation(generated);
          generatedExplanation = true;
        } catch {
          // Keep service failures separate from educational source material.
          // Recovery guidance must never treat an error message as an explanation.
          explanationError =
            "O Professor IA não conseguiu gerar uma explicação segura agora. Tente novamente mais tarde; o resultado da correção permanece válido.";
        } finally {
          setGeneratingExplanation(false);
        }
      } else {
        correct = answer === question.answer;
        explanation = question.explanation || "";
      }
      if (question.databaseId) setQuestionSyncStatus("syncing");
      const attemptedAt = new Date().toISOString();
      updateQuestionProgress((current) => ({
        ...current,
        lastQuestion: {
          questionId: String(question.id),
          updatedAt: attemptedAt,
        },
        attempts: [
          ...current.attempts,
          {
            id: "attempt-" + Date.now() + "-" + question.id,
            questionId: question.id,
            answer,
            correct,
            at: attemptedAt,
            source:
              question.origin === "licensed" ||
              question.origin === "exam_import"
                ? "prova-real"
                : question.origin === "generated"
                  ? "autoral-gerada"
                  : "autoral",
          },
        ].slice(-500),
      }));
      setAdaptiveFeedback(
        buildAdaptiveTutorFeedback({
          correct,
          recentTopicAttempts: topicRecentAttempts,
          currentLevel: question.difficulty,
        }),
      );
      setAnswerFeedback({
        correct,
        explanation,
        explanationError,
        generatedExplanation,
      });
      setChecked(true);
    } catch (error) {
      setAnswerFeedback({
        error: getStudyAnswerCheckErrorMessage(error),
      });
    } finally {
      setChecking(false);
      setGeneratingExplanation(false);
    }
  };
  const next = () => {
    if (!hasNextQuestion) return;
    setIndex(nextQuestionIndex);
    setPinnedQuestion(null);
    setAnswer("");
    setChecked(false);
    setAnswerFeedback(null);
  };
  const randomQuestion = () => {
    if (filtered.length < 2) return;
    const choices = filtered.map((_, i) => i).filter((i) => i !== index);
    const cryptoApi = globalThis.crypto;
    let choiceIndex = 0;
    if (cryptoApi?.getRandomValues) {
      const mask = 2 ** Math.ceil(Math.log2(choices.length)) - 1;
      const randomValues = new Uint32Array(1);
      do {
        cryptoApi.getRandomValues(randomValues);
        choiceIndex = randomValues[0] & mask;
      } while (choiceIndex >= choices.length);
    }
    setIndex(choices[choiceIndex]);
    setPinnedQuestion(null);
    setAnswer("");
    setChecked(false);
    setAnswerFeedback(null);
  };
  const toggleSavedQuestion = () => {
    if (!question) return;
    updateQuestionProgress((current) => ({
      ...current,
      saved: current.saved.includes(question.id)
        ? current.saved.filter((id) => id !== question.id)
        : [...current.saved, question.id],
    }));
  };

  return (
    <section ref={studyPageRef} className="content study-page">
      <div className="eyebrow">SUA ROTINA, SEU RITMO</div>
      <h1>Área de estudos</h1>
      <p className="subhead">
        Monte uma rotina semanal, pratique por disciplina e acompanhe seu
        progresso.
      </p>
      <div
        className="study-section-nav"
        role="tablist"
        aria-label="Seções da área de estudos"
        aria-orientation="horizontal"
      >
        {studySections.map((section, index) => (
          <button
            key={section.id}
            ref={(node) => {
              studyTabRefs.current[index] = node;
            }}
            type="button"
            role="tab"
            id={"study-tab-" + section.id}
            aria-selected={activeStudySection === section.id}
            aria-controls="study-section-panel"
            tabIndex={activeStudySection === section.id ? 0 : -1}
            className={activeStudySection === section.id ? "active" : ""}
            onClick={() => openStudySection(section.id)}
            onKeyDown={(event) => handleStudyTabKeyDown(event, index)}
          >
            {section.label}
          </button>
        ))}
      </div>
      {selected && (
        <section
          className="study-target-card"
          aria-label="Concurso selecionado para preparação"
        >
          <div>
            <div className="eyebrow">FOCO DA SUA PREPARAÇÃO</div>
            <strong>{selected.cargo}</strong>
            <p>
              {selected.orgao} ·{" "}
              {selected.sigla || selected.estado || "Seleção selecionada"}
            </p>
            <small>
              O planejamento é uma sugestão inicial. Consulte o conteúdo
              programático e os pesos do edital.
            </small>
          </div>
          <div className="study-target-actions">
            <button className="detail-btn" onClick={onBackDetails}>
              Voltar aos detalhes
            </button>
            <button className="alert-remove" onClick={onClearFocus}>
              Limpar foco
            </button>
          </div>
        </section>
      )}
      <div
        id="study-section-panel"
        className="study-section-panel"
        role="tabpanel"
        aria-labelledby={"study-tab-" + activeStudySection}
        tabIndex={-1}
      >
        {activeStudySection === "videoaulas" &&
          (isAndroidApp() ? (
            <section className="panel">
              <p>As videoaulas estão sendo abertas na tela nativa…</p>
            </section>
          ) : (
            <React.Suspense
              fallback={
                <section className="panel">
                  <p>Carregando videoaulas…</p>
                </section>
              }
            >
              <PanelErrorBoundary label="as videoaulas">
                <VideoLessonsPanel userId={activeUserId} />
              </PanelErrorBoundary>
            </React.Suspense>
          ))}

        {activeStudySection === "foco" && !isAndroidApp() && (
          <section
            className="panel focus-timer-panel"
            aria-label="Cronômetro de foco"
          >
            <div className="focus-timer-copy">
              <div className="eyebrow">MODO CONCENTRAÇÃO</div>
              <h2>Hora de focar em você.</h2>
              <p>
                Use ciclos curtos para manter a constância. Inicie uma sessão e
                acompanhe o tempo restante sem sair da área de estudos.
              </p>
              <div
                className="focus-timer-presets"
                role="group"
                aria-label="Duração da sessão"
              >
                <button
                  type="button"
                  className={timerMinutes === 25 ? "active" : ""}
                  disabled={timerRunning}
                  onClick={() => chooseTimer(25)}
                >
                  25 min · foco
                </button>
                <button
                  type="button"
                  className={timerMinutes === 50 ? "active" : ""}
                  disabled={timerRunning}
                  onClick={() => chooseTimer(50)}
                >
                  50 min · profundo
                </button>
              </div>
            </div>
            <div className="focus-timer-controls">
              <div
                className="focus-timer-dial"
                style={{ "--timer-progress": timerProgress + "%" }}
                role="timer"
                aria-label={"Tempo restante " + formatClock(timerRemaining)}
              >
                <span>{formatClock(timerRemaining)}</span>
                <small>{timerRunning ? "EM ANDAMENTO" : "TEMPO DE FOCO"}</small>
              </div>
              <div className="focus-timer-buttons">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    setTimerNotice("");
                    if (timerRunning) {
                      setTimerRemaining(
                        getFocusTimerRemainingSeconds(timerDeadline),
                      );
                      setTimerRunning(false);
                      setTimerDeadline(null);
                    } else {
                      setTimerDeadline(
                        createFocusTimerDeadline(timerRemaining),
                      );
                      setTimerRunning(true);
                    }
                  }}
                >
                  {timerRunning ? "Pausar sessão" : "Iniciar foco"}
                </button>
                <button
                  type="button"
                  className="detail-btn"
                  onClick={resetTimer}
                >
                  Reiniciar
                </button>
              </div>
              <div className="focus-timer-summary">
                <strong>{focusSessions}</strong>
                <span>sessões de foco concluídas</span>
              </div>
              {timerNotice && (
                <p className="focus-timer-notice" role="status">
                  {timerNotice}
                </p>
              )}
            </div>
          </section>
        )}
        {activeStudySection === "foco" && isAndroidApp() && (
          <section className="panel">
            <p>O cronômetro de foco está sendo aberto na tela nativa…</p>
          </section>
        )}
        {activeStudySection === "plano" && (
          <div className="study-grid">
            <div className="panel progress-panel">
              <div className="panel-head">
                <div>
                  <div className="eyebrow">VISÃO GERAL</div>
                  <h2>Seu progresso diário</h2>
                </div>
                <span className="soft-pill">Hoje</span>
              </div>
              <div className="progress-number">{progress}%</div>
              <div className="progress-track">
                <div style={{ width: progress + "%" }} />
              </div>
              <p className="muted">
                {tasks.filter(Boolean).length} de {tasks.length} atividades
                concluídas
              </p>
              <div className="task-list">
                {[
                  "Revisar português",
                  "Resolver 10 questões",
                  "Estudar direito constitucional",
                  "Fazer uma revisão rápida",
                ].map((task, i) => (
                  <label className="task" key={task}>
                    <input
                      type="checkbox"
                      checked={Boolean(tasks[i])}
                      onChange={() => onToggleTask(i)}
                    />
                    <span className={tasks[i] ? "task-done" : ""}>{task}</span>
                    <small>{[25, 30, 40, 15][i]} min</small>
                  </label>
                ))}
              </div>
            </div>
            <div className="panel study-plan-panel">
              <div className="panel-head">
                <div>
                  <div className="eyebrow">PLANEJAMENTO SEMANAL</div>
                  <h2>Monte sua rotina</h2>
                </div>
                <span className="soft-pill">{plan.hours} h/semana</span>
              </div>
              <div
                className="study-plan-progress"
                aria-label="Progresso da semana"
              >
                <div className="study-plan-progress-heading">
                  <strong>Progresso da semana</strong>
                  <span>{studyPlanProgress.percent}%</span>
                </div>
                <div
                  className="study-plan-progress-track"
                  role="progressbar"
                  aria-label={
                    progressUsesSessionCount
                      ? "Sessões do plano semanal concluídas"
                      : "Minutos do plano semanal concluídos"
                  }
                  aria-valuemin={0}
                  aria-valuemax={Math.max(1, progressMaximum)}
                  aria-valuenow={progressValue}
                  aria-valuetext={progressValueText}
                >
                  <span style={{ width: studyPlanProgress.percent + "%" }} />
                </div>
                <p>
                  {studyPlanProgress.completedSessions} de{" "}
                  {studyPlanProgress.totalSessions} sessões concluídas
                  {studyPlanProgress.plannedMinutes > 0 && (
                    <>
                      {" · "}
                      {studyPlanProgress.completedMinutes} de{" "}
                      {studyPlanProgress.plannedMinutes} min
                    </>
                  )}
                </p>
              </div>
              <label className="study-field">
                Carga horária semanal
                <select
                  aria-label="Carga horária semanal"
                  value={plan.hours}
                  onChange={(e) => update({ hours: Number(e.target.value) })}
                >
                  {[5, 8, 10, 15, 20].map((h) => (
                    <option key={h} value={h}>
                      {h} horas
                    </option>
                  ))}
                </select>
              </label>
              <div className="study-days">
                <span>Dias disponíveis</span>
                <div>
                  {days.map((day) => (
                    <label key={day}>
                      <input
                        type="checkbox"
                        checked={plan.days.includes(day)}
                        onChange={() => toggleDay(day)}
                      />
                      {day}
                    </label>
                  ))}
                </div>
              </div>
              <div
                className="adaptive-daily-goals"
                aria-label="Metas diárias recalculadas"
              >
                {dailyGoals.map((goal) => (
                  <div className="adaptive-daily-goal" key={goal.day}>
                    <strong>{goal.day}</strong>
                    <span>{goal.minutes} min</span>
                    <small>{goal.subjects.join(" · ") || "Sem sessão"}</small>
                  </div>
                ))}
              </div>
              <div className="study-session-list">
                {sessions.map((s) => (
                  <label className="study-session" key={s.id}>
                    <input
                      type="checkbox"
                      checked={plan.done.includes(s.id)}
                      onChange={() =>
                        update({
                          done: plan.done.includes(s.id)
                            ? plan.done.filter((x) => x !== s.id)
                            : [...plan.done, s.id],
                        })
                      }
                    />
                    <span>
                      <strong>
                        {s.day} · {s.subject}
                      </strong>
                      <small>
                        {s.minutes} minutos · teoria, revisão e questões
                      </small>
                    </span>
                    <small>
                      {plan.done.includes(s.id) ? "Concluído" : "Pendente"}
                    </small>
                  </label>
                ))}
              </div>
              <p className="study-disclaimer">
                A distribuição das atividades é uma sugestão e não substitui o
                edital.
              </p>
            </div>
          </div>
        )}

        {simulatorVisited && (
          <div hidden={activeStudySection !== "simulados"}>
            <React.Suspense
              fallback={
                <section className="panel simulator-panel">
                  <p className="muted">Carregando simulados…</p>
                </section>
              }
            >
              <PanelErrorBoundary label="o simulado">
                <SimulatorPanel
                  key={activeUserId || "visitor"}
                  userId={activeUserId}
                  authClient={authClient}
                  questionBank={simulatorQuestions}
                  history={questionProgress.simulations}
                  onComplete={completeSimulation}
                />
              </PanelErrorBoundary>
            </React.Suspense>
          </div>
        )}
        {officialExamsVisited && (
          <div hidden={activeStudySection !== "provas"}>
            <React.Suspense
              fallback={
                <section className="panel official-exams-panel">
                  <p className="muted">
                    Carregando catálogo de provas oficiais…
                  </p>
                </section>
              }
            >
              <PanelErrorBoundary label="as provas oficiais">
                <ExamSourcesPanel authClient={authClient} />
              </PanelErrorBoundary>
            </React.Suspense>
          </div>
        )}

        {activeStudySection === "desempenho" && (
          <section
            className="panel study-performance-page"
            aria-label="Desempenho e evolução"
          >
            <div className="panel-head">
              <div>
                <div className="eyebrow">EVOLUÇÃO DA SUA PREPARAÇÃO</div>
                <h2>Seu desempenho</h2>
                <p className="question-bank-subtitle">
                  Acompanhe acertos, pontos de atenção e domínio por assunto em
                  uma tela separada das questões.
                </p>
              </div>
              <span className="soft-pill">
                {totalCorrect}/{totalAttempts} acertos · {accuracy}%
              </span>
            </div>
            <div
              className="question-bank-stats"
              aria-label="Estatísticas do banco de questões"
            >
              <div className="question-stat">
                <strong>{uniqueAnswered}</strong>
                <span>questões respondidas</span>
              </div>
              <div className="question-stat">
                <strong>{totalAttempts}</strong>
                <span>tentativas registradas</span>
              </div>
              <div className="question-stat">
                <strong>{accuracy}%</strong>
                <span>taxa de acerto</span>
              </div>
            </div>
            <section
              className="performance-report-panel"
              aria-label="Relatório avançado de desempenho"
            >
              <div className="performance-report-heading">
                <div>
                  <strong>Relatório de desempenho</strong>
                  <p>
                    Seu domínio por assunto considera a resposta mais recente de
                    cada questão, evitando distorções por tentativas repetidas.
                  </p>
                </div>
                <span>{performanceReport.summary.coverage}% de cobertura</span>
              </div>
              <div className="performance-report-summary">
                <div>
                  <strong>{performanceReport.summary.answered}</strong>
                  <small>questões com resposta</small>
                </div>
                <div>
                  <strong>{performanceReport.summary.accuracy}%</strong>
                  <small>acerto atual</small>
                </div>
                <div>
                  <strong>{performanceReport.summary.weakTopics}</strong>
                  <small>assuntos para reforçar</small>
                </div>
                <div>
                  <strong>{performanceReport.summary.strongTopics}</strong>
                  <small>assuntos consolidados</small>
                </div>
              </div>
              <div className="performance-report-columns">
                <div>
                  <strong>Assuntos que precisam de atenção</strong>
                  {performanceReport.weakTopics.length ? (
                    performanceReport.weakTopics.slice(0, 5).map((item) => (
                      <div className="performance-report-row" key={item.key}>
                        <span>
                          {item.topic}
                          <small>
                            {item.discipline} · {item.answered} questão(ões) ·{" "}
                            {item.wrong} erro(s)
                          </small>
                        </span>
                        <b>{item.accuracy}%</b>
                      </div>
                    ))
                  ) : (
                    <p className="muted">
                      Responda mais questões para identificar pontos fracos.
                    </p>
                  )}
                </div>
                <div>
                  <strong>Assuntos com melhor domínio</strong>
                  {performanceReport.strongestTopics.length ? (
                    performanceReport.strongestTopics
                      .slice(0, 5)
                      .map((item) => (
                        <div className="performance-report-row" key={item.key}>
                          <span>
                            {item.topic}
                            <small>
                              {item.discipline} · {item.answered} questão(ões)
                            </small>
                          </span>
                          <b>{item.accuracy}%</b>
                        </div>
                      ))
                  ) : (
                    <p className="muted">
                      Ainda não há dados suficientes para destacar assuntos
                      consolidados.
                    </p>
                  )}
                </div>
              </div>
              <div className="performance-report-trend">
                <strong>Evolução dos últimos 7 dias</strong>
                <div>
                  {performanceReport.trend.map((day) => (
                    <span
                      key={day.date}
                      title={
                        day.attempts +
                        " tentativa(s), " +
                        day.accuracy +
                        "% de acerto"
                      }
                    >
                      <i
                        style={{
                          height:
                            (day.attempts
                              ? Math.max(
                                  8,
                                  (day.attempts / performanceReport.trendMax) *
                                    100,
                                )
                              : 0) + "%",
                        }}
                      />
                      <small>{day.label}</small>
                      <em>{day.attempts}</em>
                    </span>
                  ))}
                </div>
              </div>
              <p className="performance-report-recommendation">
                {performanceReport.recommendation}
              </p>
            </section>
            {progressMetrics.byDiscipline.length > 0 && (
              <div
                className="question-discipline-metrics"
                aria-label="Desempenho por disciplina"
              >
                <strong>Desempenho por disciplina</strong>
                {progressMetrics.byDiscipline.slice(0, 4).map((row) => (
                  <div className="question-discipline-row" key={row.discipline}>
                    <span>{row.discipline}</span>
                    <span>
                      {row.correct}/{row.attempts} · {row.accuracy}%
                    </span>
                    <div className="question-discipline-track">
                      <i style={{ width: row.accuracy + "%" }} />
                    </div>
                  </div>
                ))}
              </div>
            )}
            <div
              className="tutor-readiness-panel"
              aria-label="Indicador de prontidão para prova"
            >
              <div className="tutor-readiness-head">
                <div>
                  <strong>Tutor adaptativo · preparação para prova</strong>
                  <p>
                    Estimativa de evolução baseada em desempenho, cobertura de
                    assuntos, consistência e simulados.
                  </p>
                </div>
                <div className="tutor-readiness-score">
                  <strong>{tutorSignals.readiness}%</strong>
                  <small>prontidão estimada</small>
                </div>
              </div>
              <div className="tutor-readiness-track">
                <i style={{ width: tutorSignals.readiness + "%" }} />
              </div>
              <div className="tutor-readiness-metrics">
                <span>
                  <strong>{tutorSignals.overallAccuracy}%</strong>
                  <small>acertos nos assuntos</small>
                </span>
                <span>
                  <strong>{tutorSignals.coverage}%</strong>
                  <small>cobertura estudada</small>
                </span>
                <span>
                  <strong>{tutorSignals.consistency}%</strong>
                  <small>dias ativos na semana</small>
                </span>
                <span>
                  <strong>{tutorSignals.simulationAccuracy}%</strong>
                  <small>simulados (indicador)</small>
                </span>
              </div>
              {tutorSignals.weakTopics.length > 0 && (
                <div className="tutor-weak-topics">
                  <strong>Foco imediato</strong>
                  {tutorSignals.weakTopics.slice(0, 3).map((item) => (
                    <div key={item.discipline + "::" + item.topic}>
                      <span>
                        {item.topic}
                        <small>
                          {item.discipline} · {item.status} ·{" "}
                          {item.suggestedDifficulty}
                        </small>
                      </span>
                      <b>{item.priority}</b>
                    </div>
                  ))}
                </div>
              )}
              <small className="tutor-readiness-disclaimer">
                Indicador de preparação, não previsão nem garantia de aprovação.
                O tutor recomenda nível de prática; não altera a dificuldade
                original das questões.
              </small>
            </div>
            <div
              className="adaptive-recovery-session"
              aria-label="Sessão guiada de recuperação"
            >
              <div className="adaptive-recovery-session-head">
                <strong>Recuperação guiada</strong>
                <p>
                  Comece pelo assunto que mais precisa de reforço. A sessão
                  acompanha o histórico e não repete questões já dominadas.
                </p>
              </div>
              {recoveryTopic && (
                <div className="adaptive-recovery-active" role="status">
                  <span>
                    Trilha ativa: <strong>{recoveryTopic.topic}</strong> ·{" "}
                    {recoveryTopic.discipline}
                  </span>
                  <button
                    type="button"
                    className="detail-btn"
                    onClick={() => {
                      setRecoveryTopic(null);
                      setRecoveryConfirmed(false);
                    }}
                  >
                    Encerrar trilha
                  </button>
                </div>
              )}
              <div className="adaptive-recovery-topic-list">
                {tutorSignals.weakTopics.slice(0, 5).map((item) => (
                  <div key={item.discipline + "::" + item.topic}>
                    <span>
                      <strong>{item.topic}</strong>
                      <small>
                        {item.discipline} · {item.accuracy}% de acerto ·{" "}
                        {item.wrong} erro(s)
                      </small>
                    </span>
                    <button
                      type="button"
                      className="detail-btn"
                      disabled={
                        !recoveryQueue.some(
                          (id) =>
                            matchesTopicScope(
                              allQuestions.find(
                                (q) => String(q.id) === String(id),
                              ),
                              item,
                            ) &&
                            filtered.some((q) => String(q.id) === String(id)),
                        )
                      }
                      onClick={() =>
                        startTopicRecovery(item.topic, item.discipline)
                      }
                    >
                      Treinar tema
                    </button>
                  </div>
                ))}
              </div>
              {recoveryTopic && (
                <>
                  <div className="recovery-mastery-confirmation">
                    <strong>Verificação de domínio</strong>
                    <p>
                      Avance após explicar o conceito sem consultar a resposta.
                      Recomendação: pelo menos 2 acertos seguidos no tema.
                    </p>
                    <button
                      type="button"
                      className="primary-btn"
                      disabled={consecutiveCorrect < 2}
                      onClick={() => setRecoveryConfirmed(true)}
                    >
                      {recoveryConfirmed
                        ? "Tema confirmado nesta sessão"
                        : "Confirmar domínio (2 acertos)"}
                    </button>
                    {recoveryConfirmed && (
                      <span role="status">
                        Tema marcado como consolidado nesta sessão. Escolha
                        outro assunto para continuar.
                      </span>
                    )}
                  </div>
                  <div className="adaptive-recovery-session-actions">
                    <span>
                      {recoveryTopicQueue.length} questão(ões) restante(s) na
                      trilha
                    </span>
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={nextRecoveryQuestion}
                      disabled={
                        !recoveryTopicQueue.some(
                          (id) => String(id) !== String(question?.id),
                        )
                      }
                    >
                      Próxima questão de reforço
                    </button>
                  </div>
                </>
              )}
            </div>
            <div
              className="study-mastery-panel"
              aria-label="Mapa de domínio e revisões"
            >
              <div className="study-mastery-heading">
                <div>
                  <strong>Mapa de domínio dos assuntos</strong>
                  <p>
                    Seu desempenho define o nível de domínio e o intervalo
                    sugerido para revisar.
                  </p>
                </div>
                <span>{dueTopics.length} revisão(ões) pendente(s)</span>
              </div>
              <div className="study-mastery-list">
                {topicMastery.slice(0, 6).map((item) => (
                  <div
                    className="study-mastery-row"
                    key={item.discipline + "::" + item.topic}
                  >
                    <div className="study-mastery-topic">
                      <strong>{item.topic}</strong>
                      <small>
                        {item.discipline} · {item.attempts} respondida(s) ·{" "}
                        {item.unanswered} pendente(s)
                      </small>
                    </div>
                    <div className="study-mastery-status">
                      <span
                        className={
                          "mastery-level mastery-" +
                          masteryVisual[item.learningMastery]
                        }
                      >
                        {masteryLabel[item.learningMastery]}
                      </span>
                      <strong>{item.accuracy}%</strong>
                      <small>
                        {item.attempts === 0
                          ? "Praticar agora"
                          : item.due
                            ? "Revisão indicada agora"
                            : "Revisar em " + item.intervalDays + " dia(s)"}
                      </small>
                      <small className="mastery-progression">
                        {item.learningConfidence === "low"
                          ? "Diagnóstico inicial · evidências: " +
                            item.learningEvidenceCount
                          : "Nível de prática: " +
                            item.unlockedLevel +
                            " · sequência: " +
                            item.streak +
                            " · próximo: " +
                            item.nextLevel}
                      </small>
                    </div>
                  </div>
                ))}
              </div>
            </div>
            <div
              className="study-weekly-panel"
              aria-label="Atividade dos últimos sete dias"
            >
              <strong>Ritmo dos últimos 7 dias</strong>
              <p>
                Questões respondidas por dia, com acertos destacados nos
                indicadores.
              </p>
              <div className="study-weekly-bars">
                {weeklyStudyProgress.map((day) => (
                  <div className="study-weekly-day" key={day.date}>
                    <div
                      className="study-weekly-bar"
                      title={
                        day.attempts +
                        " tentativa(s), " +
                        day.correct +
                        " acerto(s)"
                      }
                    >
                      <i
                        style={{
                          height:
                            (day.attempts
                              ? Math.max(
                                  8,
                                  (day.attempts /
                                    Math.max(
                                      1,
                                      ...weeklyStudyProgress.map(
                                        (x) => x.attempts,
                                      ),
                                    )) *
                                    100,
                                )
                              : 0) + "%",
                        }}
                      />
                      <b
                        style={{
                          height:
                            (day.attempts
                              ? (day.correct / day.attempts) * 100
                              : 0) + "%",
                        }}
                      />
                    </div>
                    <small>
                      {new Date(day.date + "T12:00:00")
                        .toLocaleDateString("pt-BR", { weekday: "short" })
                        .replace(".", "")}
                    </small>
                    <em>{day.attempts}</em>
                  </div>
                ))}
              </div>
            </div>
            {radarLearningProfile.recommendations.length > 0 && (
              <section
                className="study-recommendation-panel radar-ai-learning-panel"
                aria-label="Recomendações de aprendizagem Radar AI"
              >
                <strong>Radar AI · Aprendizagem por desempenho</strong>
                <p>
                  O motor único combina seu histórico com os assuntos
                  disponíveis no banco. Temas sem respostas entram como
                  diagnóstico, sem receber uma taxa de acerto inventada.
                </p>
                {radarLearningProfile.recommendations
                  .slice(0, 4)
                  .map((item) => (
                    <div
                      className="study-recommendation-row"
                      key={item.topicKey}
                    >
                      <div>
                        <span>
                          {item.topicKey.split("::").slice(1).join("::")}
                        </span>
                        <small>
                          {item.subject} ·{" "}
                          {item.action === "targeted-review"
                            ? "Revisão direcionada"
                            : item.action === "diagnostic-practice"
                              ? "Diagnóstico"
                              : item.action === "mixed-practice"
                                ? "Prática variada"
                                : "Revisão de manutenção"}
                        </small>
                        <small>{item.rationale}</small>
                        <small>
                          {item.availableQuestions} questão(ões) disponíveis
                        </small>
                      </div>
                      <div className="study-recommendation-meter">
                        <strong>{Math.round(item.priority * 50)} pts</strong>
                      </div>
                    </div>
                  ))}
              </section>
            )}
          </section>
        )}

        {activeStudySection === "questoes" && (
          <section
            className="panel study-question-bank"
            aria-label="Banco de questões"
          >
            <div className="panel-head">
              <div>
                <div className="eyebrow">PRÁTICA CONTÍNUA</div>
                <h2>Banco de questões</h2>
                <p className="question-bank-subtitle">
                  {allQuestions.length} questões disponíveis ·{" "}
                  {new Set(allQuestions.map((item) => item.discipline)).size}{" "}
                  disciplinas para praticar.
                </p>
              </div>
              <span className="soft-pill">
                {totalCorrect}/{totalAttempts} acertos · {accuracy}%
              </span>
            </div>
            <div className="question-toolbar">
              <label className="question-search">
                Buscar questão
                <input
                  aria-label="Buscar no banco de questões"
                  placeholder="Tema, assunto ou enunciado..."
                  value={questionSearch}
                  onChange={(e) =>
                    setQuestionFilter(setQuestionSearch, e.target.value)
                  }
                />
              </label>
              <label className="question-filter-field">
                Disciplina
                <select
                  aria-label="Filtrar questões por disciplina"
                  value={discipline}
                  onChange={(e) =>
                    setQuestionFilter(setDiscipline, e.target.value)
                  }
                >
                  <option>Todas</option>
                  {[...new Set(allQuestions.map((q) => q.discipline))]
                    .sort()
                    .map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                </select>
              </label>
              <label className="question-filter-field">
                Banca
                <select
                  aria-label="Filtrar questões por estilo de banca"
                  value={board}
                  onChange={(e) => setQuestionFilter(setBoard, e.target.value)}
                >
                  <option>Todas</option>
                  {[...new Set(allQuestions.map((q) => q.board))]
                    .sort()
                    .map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                </select>
              </label>
              <label className="question-filter-field">
                Assunto
                <select
                  aria-label="Filtrar questões por assunto"
                  value={topic}
                  onChange={(e) => setQuestionFilter(setTopic, e.target.value)}
                >
                  <option>Todos os assuntos</option>
                  {[
                    ...new Set(
                      allQuestions.map((q) => q.topic).filter(Boolean),
                    ),
                  ]
                    .sort((a, b) => a.localeCompare(b, "pt-BR"))
                    .map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                </select>
              </label>
              <label className="question-filter-field">
                Ano
                <select
                  aria-label="Filtrar questões por ano da prova"
                  value={examYear}
                  onChange={(e) =>
                    setQuestionFilter(setExamYear, e.target.value)
                  }
                >
                  <option>Todos</option>
                  {[
                    ...new Set(
                      allQuestions
                        .map((q) => q.examYear)
                        .filter(
                          (value) =>
                            value !== null &&
                            value !== undefined &&
                            String(value).trim() !== "",
                        )
                        .map(String),
                    ),
                  ]
                    .sort((a, b) => Number(b) - Number(a))
                    .map((x) => (
                      <option key={x}>{x}</option>
                    ))}
                </select>
              </label>
              <label className="question-filter-field">
                Dificuldade
                <select
                  aria-label="Filtrar questões por dificuldade"
                  value={difficulty}
                  onChange={(e) =>
                    setQuestionFilter(setDifficulty, e.target.value)
                  }
                >
                  <option>Todas</option>
                  {["Fácil", "Intermediária", "Avançada"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label className="question-filter-field">
                Origem
                <select
                  aria-label="Filtrar questões por origem"
                  value={originFilter}
                  onChange={(e) =>
                    setQuestionFilter(setOriginFilter, e.target.value)
                  }
                >
                  <option>Todas</option>
                  <option value="EditalRadar">Cerne Concursos</option>
                  <option>Provas oficiais e licenciadas</option>
                </select>
              </label>
              <label className="question-filter-field">
                Ordenar por
                <select
                  aria-label="Ordenar questões"
                  value={sortBy}
                  onChange={(e) => setQuestionFilter(setSortBy, e.target.value)}
                >
                  <option value="original">Ordem do banco</option>
                  <option value="least-mastered">Menor domínio primeiro</option>
                  <option value="recent">Provas mais recentes</option>
                  <option value="difficulty">Maior dificuldade</option>
                  <option value="alphabetical">Assunto A–Z</option>
                </select>
              </label>
            </div>
            {hasActiveQuestionFilters && (
              <div className="question-filter-actions">
                <button
                  type="button"
                  className="detail-btn"
                  onClick={clearQuestionFilters}
                >
                  Limpar filtros
                </button>
              </div>
            )}
            <div className="question-sync-status" role="status">
              Domínio dos conceitos:{" "}
              {conceptMasterySyncStatus === "syncing"
                ? "Salvando na conta…"
                : conceptMasterySyncStatus === "synced"
                  ? "Sincronizado na sua conta"
                  : conceptMasterySyncStatus === "loading"
                    ? "Carregando da conta…"
                    : "Salvo neste aparelho"}
            </div>
            <div className="question-sync-status" role="status">
              Progresso:{" "}
              {questionSyncStatus === "syncing"
                ? "Salvando progresso…"
                : questionSyncStatus === "synced"
                  ? "Progresso salvo"
                  : questionSyncStatus === "loading"
                    ? "Carregando seu progresso…"
                    : "Progresso salvo neste aparelho"}
            </div>
            <div className="question-sync-status" role="status">
              Triagem estrutural Radar AI: {questionBankAudit.readyCount} aptas
              · {questionBankAudit.needsReviewCount} para revisar ·{" "}
              {questionBankAudit.blockedCount} bloqueadas para correção. A
              triagem verifica formato e procedência, não o mérito jurídico nem
              a correção do gabarito.
            </div>
            <button
              type="button"
              className="detail-btn"
              disabled={
                licensedQuestionStatus === "loading" ||
                licensedQuestionStatus === "refreshing"
              }
              onClick={() =>
                window.dispatchEvent(new Event("editalradar:refresh-questions"))
              }
            >
              {licensedQuestionStatus === "loading" ||
              licensedQuestionStatus === "refreshing"
                ? "Atualizando banco…"
                : licensedQuestionStatus === "unavailable"
                  ? "Tentar atualizar questões"
                  : "Atualizar banco de questões"}
            </button>
            <div
              className="question-collections"
              role="group"
              aria-label="Coleções de questões"
            >
              <button
                type="button"
                className={collection === "adaptive" ? "active" : ""}
                aria-pressed={collection === "adaptive"}
                onClick={() => selectCollection("adaptive")}
              >
                Recomendadas <span>{collectionCounts.adaptive}</span>
              </button>
              <button
                type="button"
                className={collection === "all" ? "active" : ""}
                aria-pressed={collection === "all"}
                onClick={() => selectCollection("all")}
              >
                Todas <span>{collectionCounts.all}</span>
              </button>
              <button
                type="button"
                className={collection === "unanswered" ? "active" : ""}
                aria-pressed={collection === "unanswered"}
                onClick={() => selectCollection("unanswered")}
              >
                Não respondidas <span>{collectionCounts.unanswered}</span>
              </button>
              <button
                type="button"
                className={collection === "wrong" ? "active" : ""}
                aria-pressed={collection === "wrong"}
                onClick={() => selectCollection("wrong")}
              >
                Caderno de erros <span>{collectionCounts.wrong}</span>
              </button>
              <button
                type="button"
                className={collection === "saved" ? "active" : ""}
                aria-pressed={collection === "saved"}
                onClick={() => selectCollection("saved")}
              >
                Salvas <span>{collectionCounts.saved}</span>
              </button>
              <button
                type="button"
                className={collection === "due" ? "active" : ""}
                aria-pressed={collection === "due"}
                onClick={() => selectCollection("due")}
              >
                Revisão hoje <span>{collectionCounts.due}</span>
              </button>
            </div>
            <section
              className="question-filter-presets"
              aria-label="Filtros salvos"
            >
              <div className="question-filter-preset-form">
                <label>
                  Salvar combinação de filtros
                  <input
                    aria-label="Nome do filtro salvo"
                    maxLength={40}
                    placeholder="Ex.: Constitucional · FGV"
                    value={questionPresetName}
                    onChange={(event) =>
                      setQuestionPresetName(event.target.value)
                    }
                  />
                </label>
                <button
                  type="button"
                  className="detail-btn"
                  onClick={saveQuestionFilterPreset}
                  disabled={!questionPresetName.trim()}
                >
                  Salvar filtros
                </button>
              </div>
              {questionPresetMessage && (
                <p className="question-filter-preset-message" role="status">
                  {questionPresetMessage}
                </p>
              )}
              {questionFilterPresets.length > 0 && (
                <div
                  className="question-filter-preset-list"
                  aria-label="Combinações salvas"
                >
                  {questionFilterPresets.map((preset) => (
                    <div className="question-filter-preset" key={preset.id}>
                      <button
                        type="button"
                        onClick={() => applyQuestionFilterPreset(preset)}
                        aria-label={"Aplicar filtro " + preset.name}
                      >
                        {preset.name}
                      </button>
                      <button
                        type="button"
                        className="question-filter-preset-remove"
                        onClick={() => removeQuestionFilterPreset(preset.id)}
                        aria-label={"Excluir filtro " + preset.name}
                        title="Excluir filtro salvo"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
            {question ? (
              <div
                className="question-card"
                tabIndex={0}
                aria-label="Área de resolução da questão. Atalhos: números para escolher alternativa, Enter para conferir resposta."
              >
                <div className="question-card-heading">
                  <div className="question-meta">
                    <span>{question.discipline}</span>
                    <span>
                      {question.origin === "exam_import"
                        ? "Prova oficial · importada"
                        : question.origin === "licensed"
                          ? "Prova real licenciada"
                          : question.origin === "generated"
                            ? "Questão autoral · revisada por IA"
                            : "Questão autoral · estilo " + question.board}
                    </span>
                    <span>
                      {question.origin === "licensed" ||
                      question.origin === "exam_import"
                        ? question.examName + " · " + question.examYear
                        : question.topic}
                    </span>
                    <span
                      className={
                        "question-difficulty difficulty-" +
                        question.difficulty
                          .toLowerCase()
                          .replace("á", "a")
                          .replace("í", "i")
                      }
                    >
                      {question.difficulty}
                    </span>
                  </div>
                  <button
                    type="button"
                    className={
                      "question-bookmark" +
                      (savedQuestions.has(question.id) ? " saved" : "")
                    }
                    aria-label={
                      savedQuestions.has(question.id)
                        ? "Remover questão salva"
                        : "Salvar questão"
                    }
                    aria-pressed={savedQuestions.has(question.id)}
                    onClick={toggleSavedQuestion}
                  >
                    {savedQuestions.has(question.id) ? "★" : "☆"}
                  </button>
                </div>
                <div className="question-progress-summary">
                  <div className="question-index">
                    Questão {index + 1} de {filtered.length}
                    {questionAttempt
                      ? " · " +
                        (questionAttempt.correct
                          ? "Última resposta correta"
                          : "Última resposta incorreta")
                      : " · Ainda não respondida"}
                  </div>
                  <span>
                    {filtered.length
                      ? Math.round(
                          (filteredAnsweredCount / filtered.length) * 100,
                        )
                      : 0}
                    % respondidas
                  </span>
                </div>
                <div
                  className="question-progress-track"
                  role="progressbar"
                  aria-label="Questões respondidas neste conjunto"
                  aria-valuemin={0}
                  aria-valuemax={filtered.length}
                  aria-valuenow={filteredAnsweredCount}
                >
                  <span
                    style={{
                      width:
                        (filtered.length
                          ? (filteredAnsweredCount / filtered.length) * 100
                          : 0) + "%",
                    }}
                  />
                </div>
                <div
                  className="adaptive-question-coach"
                  aria-label="Tutor adaptativo ativo"
                >
                  <div>
                    <strong>🎯 Tutor adaptativo</strong>
                    <p>
                      {adaptiveCurrent?.due
                        ? "Revisão indicada: vamos reforçar este assunto."
                        : "Ajustando sua prática com base no histórico deste assunto."}
                    </p>
                  </div>
                  <div className="adaptive-coach-stats">
                    <span>
                      <small>Nível sugerido</small>
                      <b>{adaptiveCurrent?.level || question.difficulty}</b>
                    </span>
                    <span>
                      <small>Desempenho no tema</small>
                      <b>{adaptiveCurrent?.accuracy || 0}%</b>
                    </span>
                    <span>
                      <small>Acertos seguidos</small>
                      <b>{consecutiveCorrect}</b>
                    </span>
                  </div>
                  <button
                    type="button"
                    className="detail-btn"
                    onClick={nextAdaptiveQuestion}
                    disabled={
                      !filtered.some((q) =>
                        adaptiveQuestionPlan.find(
                          (p) => p.id === q.id && q.id !== question.id,
                        ),
                      )
                    }
                  >
                    Seguir trilha adaptativa →
                  </button>
                </div>
                {checked && adaptiveFeedback && (
                  <div className="adaptive-progression-message" role="status">
                    <strong>
                      {adaptiveFeedback.correct
                        ? adaptiveFeedback.progression === "progress"
                          ? "Nível recomendado aumentado!"
                          : "Bom trabalho — consolide este nível."
                        : "Vamos recuperar este assunto antes de avançar."}
                    </strong>
                    <span>
                      {adaptiveFeedback.correct
                        ? "Próximo nível sugerido: " +
                          adaptiveFeedback.nextLevel
                        : "Nível recomendado para recuperação: " +
                          adaptiveFeedback.nextLevel}
                    </span>
                  </div>
                )}
                {questionQuality?.status === "needs-review" && (
                  <p className="question-quality-warning" role="status">
                    Metadados da fonte precisam de revisão (
                    {questionQuality.warnings.join(", ")}). A questão permanece
                    disponível, mas não deve ser tratada como fonte documental
                    validada.
                  </p>
                )}
                {questionQuality?.status === "blocked" && (
                  <p className="question-quality-warning" role="alert">
                    Correção automática suspensa por inconsistência estrutural:{" "}
                    {questionQuality.errors.join(", ")}.
                  </p>
                )}
                {Number.isSafeInteger(Number(question.databaseId)) &&
                  Number(question.databaseId) > 0 &&
                  isAndroidApp() && (
                    <button
                      type="button"
                      onClick={() =>
                        sendNativeMessage("open_native_study_question", {
                          questionId: Number(question.databaseId),
                        })
                      }
                      aria-label="Abrir esta questão na tela nativa do Android"
                      style={{
                        minHeight: 48,
                        padding: "10px 16px",
                        borderRadius: 10,
                        border: "1px solid var(--border, #cbd5e1)",
                        background: "var(--surface, transparent)",
                        color: "inherit",
                        fontWeight: 600,
                        cursor: "pointer",
                      }}
                    >
                      Abrir questão na tela nativa
                    </button>
                  )}
                <h3>{question.prompt}</h3>
                <section
                  className="question-note-card"
                  aria-label="Anotação pessoal da questão"
                >
                  <label htmlFor="question-note-input">
                    Anotação pessoal
                    <textarea
                      id="question-note-input"
                      value={questionNoteDraft}
                      maxLength={MAX_QUESTION_NOTE_LENGTH}
                      rows={3}
                      placeholder="Registre uma dúvida, um macete ou um ponto para revisar..."
                      onChange={(event) => {
                        setQuestionNoteDraftState({
                          userId: activeUserId,
                          questionId: currentQuestionId,
                          text: event.target.value,
                        });
                        setQuestionNoteMessageState({
                          userId: activeUserId,
                          questionId: currentQuestionId,
                          message: "",
                        });
                      }}
                    />
                  </label>
                  <div className="question-note-actions">
                    <button
                      type="button"
                      className="primary-btn"
                      onClick={saveQuestionNote}
                      disabled={
                        (questionNoteDraft.trim() ? questionNoteDraft : "") ===
                        storedQuestionNote
                      }
                    >
                      Salvar anotação
                    </button>
                    {storedQuestionNote && (
                      <button
                        type="button"
                        className="detail-btn"
                        onClick={clearQuestionNote}
                      >
                        Limpar anotação
                      </button>
                    )}
                    <small aria-live="polite">
                      {questionNoteMessage ||
                        questionNoteDraft.length +
                          "/" +
                          MAX_QUESTION_NOTE_LENGTH +
                          " caracteres · anotação privada vinculada ao seu progresso."}
                    </small>
                  </div>
                </section>
                <div
                  className="question-options"
                  onKeyDown={(event) => {
                    if (event.target.closest("input,textarea,select")) return;
                    if (event.altKey || event.ctrlKey || event.metaKey) return;
                    if (/^[1-5]$/.test(event.key)) {
                      const option = question.options[Number(event.key) - 1];
                      if (option && !checked && !checking) {
                        event.preventDefault();
                        setAnswer(option[1]);
                      }
                    } else if (
                      event.key === "Enter" &&
                      answer &&
                      !checked &&
                      !checking
                    ) {
                      event.preventDefault();
                      check();
                    }
                  }}
                >
                  {question.options.map(([label, value], optionIndex) => (
                    <button
                      type="button"
                      key={value}
                      disabled={checked || checking}
                      className={
                        "option " +
                        (answer === value && !checked ? "chosen " : "") +
                        (checked && answerFeedback?.correct && answer === value
                          ? "correct"
                          : checked &&
                              !answerFeedback?.correct &&
                              !question.databaseId &&
                              question.answer === value
                            ? "correct"
                            : checked &&
                                answer === value &&
                                !answerFeedback?.correct
                              ? "wrong"
                              : "")
                      }
                      aria-pressed={answer === value}
                      onClick={() => setAnswer(value)}
                    >
                      <span className="option-shortcut" aria-hidden="true">
                        {optionIndex + 1}
                      </span>
                      {label}
                    </button>
                  ))}
                </div>
                <div
                  className="question-keyboard-hints"
                  aria-label="Atalhos de teclado"
                >
                  <span>Atalhos</span>
                  <kbd>1–5</kbd> escolher alternativa <kbd>Enter</kbd> conferir
                  resposta
                </div>
                <div className="question-actions">
                  <button
                    className="primary-btn"
                    type="button"
                    disabled={
                      !answer ||
                      checked ||
                      checking ||
                      questionQuality?.status === "blocked"
                    }
                    onClick={check}
                  >
                    {generatingExplanation
                      ? "Preparando explicação…"
                      : checking
                        ? "Corrigindo…"
                        : "Conferir resposta"}
                  </button>
                  <button
                    className="detail-btn"
                    type="button"
                    disabled={!hasNextQuestion}
                    onClick={next}
                  >
                    {!hasNextQuestion ? "Última questão" : "Próxima questão"}
                  </button>
                  <button
                    className="detail-btn"
                    type="button"
                    onClick={randomQuestion}
                    disabled={filtered.length < 2}
                  >
                    Questão aleatória
                  </button>
                </div>
                {answerFeedback?.error && (
                  <p className="answer bad" role="alert">
                    {answerFeedback.error}
                  </p>
                )}
                {checked && (
                  <>
                    <p
                      className={
                        "answer " + (answerFeedback?.correct ? "good" : "bad")
                      }
                      role="status"
                    >
                      {answerFeedback?.correct
                        ? "Resposta correta."
                        : "Resposta incorreta."}
                    </p>
                    <section
                      className="question-review-card"
                      aria-label="Revisão da resposta"
                    >
                      <div className="question-review-heading">
                        <strong>
                          {answerFeedback?.correct
                            ? "Consolide o aprendizado"
                            : "Entenda o erro"}
                        </strong>
                        <span>
                          {answerFeedback?.correct ? "✓ Acertou" : "↻ Revisão"}
                        </span>
                      </div>
                      {answerFeedback?.generatedExplanation && (
                        <small className="question-ai-explanation-label">
                          Explicação pedagógica gerada pelo Professor IA
                        </small>
                      )}
                      <p style={{ whiteSpace: "pre-line" }}>
                        {generatingExplanation
                          ? "O Professor IA está preparando a explicação desta questão…"
                          : answerFeedback?.explanationError ||
                            answerFeedback?.explanation ||
                            "Esta questão ainda não possui uma explicação detalhada cadastrada. Revise o conceito do assunto e consulte seu material de referência."}
                      </p>
                      <div className="question-review-tip">
                        <strong>Como aproveitar esta revisão</strong>
                        <span>
                          {answerFeedback?.correct
                            ? "Explique mentalmente por que a alternativa escolhida está correta antes de seguir."
                            : "Identifique o conceito-chave, compare com sua resposta e tente uma nova questão do mesmo assunto."}
                        </span>
                      </div>
                      <div className="question-review-actions">
                        {answerFeedback?.correct ? (
                          <button
                            type="button"
                            className="primary-btn"
                            disabled={index >= filtered.length - 1}
                            onClick={next}
                          >
                            {index >= filtered.length - 1
                              ? "Fim do conjunto"
                              : "Continuar para próxima questão"}
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="primary-btn"
                            onClick={nextAdaptiveQuestion}
                            disabled={
                              !filtered.some((q) =>
                                adaptiveQuestionPlan.find(
                                  (p) => p.id === q.id && q.id !== question.id,
                                ),
                              )
                            }
                          >
                            Reforçar com outra questão
                          </button>
                        )}
                        <button
                          type="button"
                          className="detail-btn"
                          aria-expanded={alternativeTutorOpen}
                          onClick={() =>
                            setAlternativeTutorOpen((value) => !value)
                          }
                        >
                          {alternativeTutorOpen
                            ? "Ocultar explicações"
                            : "Explicar cada alternativa"}
                        </button>
                      </div>
                      {alternativeTutorOpen &&
                        (question.databaseId ? (
                          questionSyncStatus === "synced" ? (
                            <React.Suspense
                              fallback={
                                <section className="panel radar-tutor-panel">
                                  <p>Preparando análise das alternativas…</p>
                                </section>
                              }
                            >
                              <PanelErrorBoundary label="o Professor IA">
                                <TutorPanel
                                  key={question.databaseId}
                                  authClient={authClient}
                                  userId={activeUserId}
                                  question={question}
                                  hasAttempt={Boolean(questionAttempt)}
                                  autoExplain
                                />
                              </PanelErrorBoundary>
                            </React.Suspense>
                          ) : (
                            <p className="radar-tutor-notice" role="status">
                              {questionSyncStatus === "local"
                                ? "A tentativa foi salva localmente, mas ainda não foi sincronizada. A análise do Professor IA exige o registro seguro no servidor."
                                : "Registrando sua tentativa com segurança… A explicação será solicitada assim que a sincronização terminar."}
                            </p>
                          )
                        ) : (
                          <p className="radar-tutor-notice" role="status">
                            Esta questão autoral ainda não está vinculada a uma
                            publicação com fonte rastreável. A explicação geral
                            do gabarito está disponível acima; a análise
                            individual de cada alternativa será exibida quando
                            houver fundamentação validada. O Cerne Concursos não
                            inventará justificativas.
                          </p>
                        ))}
                      {!answerFeedback?.correct && recoveryExplanation && (
                        <div className="adaptive-recovery-card">
                          <strong>
                            Mini-aula de recuperação ·{" "}
                            {question.topic || question.discipline}
                          </strong>
                          <section
                            className="adaptive-teacher-recovery"
                            aria-label="Plano de recuperação do tutor"
                          >
                            <strong>Plano de recuperação personalizado</strong>
                            <p>
                              <b>Erro provável:</b>{" "}
                              {teacherRecoveryPlan?.errorType ||
                                "causa não identificada"}{" "}
                              · <b>Histórico:</b> {teacherRecoveryPlan?.history}
                            </p>
                            {teacherRecoveryPlan?.steps.map((step, i) => (
                              <div
                                className="recovery-lesson-step"
                                key={step.title}
                              >
                                <b>
                                  {i + 1}. {step.title}
                                </b>
                                <p>{step.detail}</p>
                              </div>
                            ))}
                            <small>{teacherRecoveryPlan?.confidence}</small>
                          </section>
                          <div
                            className="adaptive-confusion-patterns"
                            aria-label="Padrões observados no histórico"
                          >
                            <strong>O que seu histórico mostra</strong>
                            <p>
                              {confusionPattern?.attempts
                                ? confusionPattern.wrong +
                                  " erro(s) em " +
                                  confusionPattern.attempts +
                                  " tentativa(s) recente(s) · " +
                                  confusionPattern.accuracy +
                                  "% de acerto"
                                : "Ainda não há histórico suficiente para identificar um padrão."}
                            </p>
                            {confusionPattern?.patterns?.map((item) => (
                              <div key={item.id}>
                                <b>{item.label}</b>
                                <span>{item.detail}</span>
                              </div>
                            ))}
                          </div>
                          <div className="adaptive-personalized-advice">
                            <strong>Orientação adaptada</strong>
                            {personalizedRecoveryAdvice.map((item, i) => (
                              <p key={i}>{item}</p>
                            ))}
                          </div>
                          <div
                            className="adaptive-generated-practice"
                            aria-label="Desafio autoral"
                          >
                            <strong>
                              Proposta de aplicação autoral ·{" "}
                              {question.topic || question.discipline}
                            </strong>
                            <p>
                              {
                                buildGeneratedPractice({
                                  question,
                                  explanation:
                                    answerFeedback?.explanation || "",
                                }).prompt
                              }
                            </p>
                            <small>
                              Use a explicação cadastrada como ponto de partida;
                              construa um exemplo próprio e justifique sua
                              aplicação.
                            </small>
                          </div>
                          <div
                            className="adaptive-generated-practice"
                            aria-label="Rubrica estrutural de resposta aberta"
                          >
                            <strong>
                              Organize seu raciocínio em três partes
                            </strong>
                            <p>
                              Descreva a regra, aplique-a a um exemplo criado
                              por você e justifique a relação. Desenvolva pelo
                              menos 8 palavras em cada parte.
                            </p>
                            <label className="adaptive-reflection-field">
                              1. Regra ou conceito central
                              <textarea
                                value={generatedReasoning.concept}
                                onChange={(event) => {
                                  setGeneratedReasoning((current) => ({
                                    ...current,
                                    concept: event.target.value,
                                  }));
                                  setGeneratedAssessment(null);
                                }}
                                rows={3}
                                placeholder="Qual é a regra ou o conceito que resolve a questão?"
                              />
                            </label>
                            <label className="adaptive-reflection-field">
                              2. Aplicação em exemplo próprio
                              <textarea
                                value={generatedReasoning.application}
                                onChange={(event) => {
                                  setGeneratedReasoning((current) => ({
                                    ...current,
                                    application: event.target.value,
                                  }));
                                  setGeneratedAssessment(null);
                                }}
                                rows={3}
                                placeholder="Crie uma situação concreta em que a regra se aplica..."
                              />
                            </label>
                            <label className="adaptive-reflection-field">
                              3. Justificativa da aplicação
                              <textarea
                                value={generatedReasoning.justification}
                                onChange={(event) => {
                                  setGeneratedReasoning((current) => ({
                                    ...current,
                                    justification: event.target.value,
                                  }));
                                  setGeneratedAssessment(null);
                                }}
                                rows={3}
                                placeholder="Explique por que a regra resolve o exemplo..."
                              />
                            </label>
                            <button
                              type="button"
                              className="primary-btn"
                              disabled={
                                !Object.values(generatedReasoning).some(
                                  (value) => value.trim(),
                                )
                              }
                              onClick={() =>
                                setGeneratedAssessment(
                                  evaluateReasoningRubric({
                                    fields: generatedReasoning,
                                  }),
                                )
                              }
                            >
                              Revisar estrutura da resposta
                            </button>
                            {generatedAssessment && (
                              <div
                                className="adaptive-generated-feedback"
                                role="status"
                              >
                                <strong>
                                  {generatedAssessment.completionPercent}% ·
                                  estrutura preenchida
                                </strong>
                                <p>{generatedAssessment.feedback}</p>
                                {generatedAssessment.criteria.map((item) => (
                                  <p key={item.key}>
                                    {item.complete ? "✓" : "•"} {item.label}:{" "}
                                    {item.wordCount}/{item.minimumWords}{" "}
                                    palavras
                                  </p>
                                ))}
                                <p>
                                  Registro de domínio exibido:{" "}
                                  {conceptMastery[
                                    question.topic || question.discipline
                                  ] || 0}
                                  %
                                </p>
                                <p>
                                  Esta rubrica verifica apenas a estrutura e o
                                  desenvolvimento da resposta. Não avalia se a
                                  regra, o exemplo ou a conclusão estão
                                  corretos; por isso, não valida semanticamente
                                  nem altera o domínio registrado.
                                </p>
                              </div>
                            )}
                          </div>
                          <div className="adaptive-concept-diagnosis">
                            <strong>Diagnóstico da resposta</strong>
                            <p>
                              Você marcou:{" "}
                              <b>{misconceptionDiagnosis?.selectedLabel}</b>
                            </p>
                            <p>
                              <b>Pista para revisar:</b> identifique no
                              enunciado o que está sendo pedido —{" "}
                              {misconceptionDiagnosis?.clue}.
                            </p>
                            <div className="adaptive-concept-lesson">
                              <strong>Revisão do conceito</strong>
                              <p>{misconceptionDiagnosis?.lesson}</p>
                            </div>
                            <label className="adaptive-reflection-field">
                              Explique com suas palavras por que a alternativa
                              escolhida não resolve o enunciado
                              <textarea
                                value={recoveryReflection}
                                onChange={(event) => {
                                  setRecoveryReflection(event.target.value);
                                  setRecoveryReflectionConfirmed(false);
                                }}
                                rows={3}
                                placeholder="Escreva o conceito e a pista que você deveria ter percebido..."
                              />
                            </label>
                            <button
                              type="button"
                              className="detail-btn"
                              disabled={recoveryReflection.trim().length < 20}
                              onClick={() =>
                                setRecoveryReflectionConfirmed(true)
                              }
                            >
                              Confirmar minha explicação
                            </button>
                            {recoveryReflectionConfirmed && (
                              <div
                                className="adaptive-reflection-confirmation"
                                role="status"
                              >
                                <b>Reflexão registrada nesta sessão.</b>
                                <p>
                                  Agora teste o conceito em uma nova questão do
                                  mesmo assunto, sem consultar esta revisão.
                                </p>
                                <button
                                  type="button"
                                  className="primary-btn"
                                  onClick={nextAdaptiveQuestion}
                                >
                                  Verificar aprendizado com outra questão
                                </button>
                              </div>
                            )}
                          </div>
                          <div className="recovery-lesson-step">
                            <b>1. Retome o conceito</b>
                            <p>
                              {answerFeedback?.explanation ||
                                "A explicação detalhada ainda não está disponível. Consulte seu material de referência para revisar este conceito antes de tentar novamente."}
                            </p>
                          </div>
                          <div className="recovery-lesson-step">
                            <b>2. Identifique a pista</b>
                            <p>
                              Observe no enunciado qual regra, definição ou
                              exceção do assunto{" "}
                              {question.topic || question.discipline} está sendo
                              cobrada. Evite responder apenas por palavras
                              parecidas.
                            </p>
                          </div>
                          <div className="recovery-lesson-step">
                            <b>3. Reforce sem decorar</b>
                            <p>
                              Explique o raciocínio com suas próprias palavras e
                              tente outra questão do mesmo tema. Se errar
                              novamente, volte à fonte e revise o ponto
                              específico.
                            </p>
                          </div>
                          <button
                            type="button"
                            className="detail-btn"
                            onClick={nextAdaptiveQuestion}
                          >
                            Praticar outra questão do mesmo tema
                          </button>
                        </div>
                      )}
                      {!answerFeedback?.correct && !recoveryExplanation && (
                        <p className="radar-tutor-notice" role="status">
                          Explicação indisponível; a correção permanece válida.
                          Consulte a fonte oficial antes de continuar.
                        </p>
                      )}
                    </section>
                  </>
                )}
                <QuestionIssueReportForm
                  key={question.databaseId || question.id}
                  authClient={authClient}
                  userId={activeUserId}
                  question={question}
                />
                <small className="study-disclaimer">
                  {question.origin === "exam_import"
                    ? "Questão extraída de prova oficialmente divulgada. Fundamento registrado: " +
                      rightsBasisLabel(question.rightsBasis) +
                      ". Fonte: " +
                      question.sourceUrl
                    : question.origin === "licensed"
                      ? "Questão real reproduzida sob licença/autorização registrada. Fonte: " +
                        question.sourceUrl
                      : "Questão autoral criada pelo Cerne Concursos em formato de treino. Não é questão oficial nem reprodução de prova."}{" "}
                  Confira sempre o edital e a legislação atualizada.
                </small>
              </div>
            ) : (
              <div className="question-empty">
                <strong>Nenhuma questão nesta seleção.</strong>
                <p>
                  Altere os filtros ou escolha outra coleção para continuar
                  praticando.
                </p>
                <button
                  type="button"
                  className="detail-btn"
                  onClick={clearQuestionFilters}
                >
                  Limpar filtros
                </button>
              </div>
            )}
          </section>
        )}

        {activeStudySection === "professor" && (
          <React.Suspense
            fallback={
              <section className="panel radar-tutor-panel">
                <p>Carregando Professor IA…</p>
              </section>
            }
          >
            <PanelErrorBoundary label="o Professor IA">
              <TutorPanel
                authClient={authClient}
                userId={activeUserId}
                question={question}
                hasAttempt={Boolean(questionAttempt)}
              />
            </PanelErrorBoundary>
          </React.Suspense>
        )}

        {activeStudySection === "visao-geral" && (
          <section
            className="study-overview-view"
            aria-label="Atalhos para estudar"
          >
            <div className="study-overview-heading">
              <div>
                <div className="eyebrow">ESCOLHA SEU PRÓXIMO PASSO</div>
                <h2>O que você vai estudar agora?</h2>
                <p>
                  As ferramentas ficam separadas para você entrar direto na
                  tarefa, sem precisar percorrer uma página longa.
                </p>
              </div>
              <span className="soft-pill">{progress}% da rotina concluída</span>
            </div>
            {lastAnsweredQuestion && (
              <section
                className="study-resume-card"
                aria-label="Retomar última questão"
              >
                <div className="study-resume-copy">
                  <span className="study-resume-kicker">
                    CONTINUE DE ONDE PAROU
                  </span>
                  <strong>Retome sua última questão</strong>
                  <p>
                    {lastAnsweredQuestion.discipline}
                    {lastAnsweredQuestion.topic
                      ? " · " + lastAnsweredQuestion.topic
                      : lastAnsweredQuestion.examName
                        ? " · " + lastAnsweredQuestion.examName
                        : ""}
                  </p>
                  <small>
                    Volte direto à questão que você respondeu por último.
                  </small>
                </div>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={resumeLastQuestion}
                >
                  Retomar questão <span aria-hidden="true">→</span>
                </button>
              </section>
            )}
            <div className="study-overview-grid">
              <button
                type="button"
                className="study-overview-card"
                onClick={() => openStudySection("plano")}
              >
                <span className="study-overview-icon">▤</span>
                <span>
                  <strong>Plano de estudos</strong>
                  <small>Organize sua semana e conclua as atividades.</small>
                </span>
                <b>→</b>
              </button>
              <button
                type="button"
                className="study-overview-card"
                onClick={() => openStudySection("questoes")}
              >
                <span className="study-overview-icon">☷</span>
                <span>
                  <strong>Resolver questões</strong>
                  <small>
                    Filtre por disciplina, banca, assunto e dificuldade.
                  </small>
                </span>
                <b>→</b>
              </button>
              <button
                type="button"
                className="study-overview-card"
                onClick={() => openStudySection("professor")}
              >
                <span className="study-overview-icon">✦</span>
                <span>
                  <strong>Professor IA</strong>
                  <small>
                    Tire dúvidas sobre uma questão com evidências rastreáveis.
                  </small>
                </span>
                <b>→</b>
              </button>
              <button
                type="button"
                className="study-overview-card"
                onClick={() => openStudySection("simulados")}
              >
                <span className="study-overview-icon">◫</span>
                <span>
                  <strong>Fazer simulados</strong>
                  <small>Treine com tempo e veja seu resultado ao final.</small>
                </span>
                <b>→</b>
              </button>
              <button
                type="button"
                className="study-overview-card"
                onClick={() => openStudySection("provas")}
              >
                <span className="study-overview-icon">▧</span>
                <span>
                  <strong>Provas oficiais</strong>
                  <small>Localize provas e gabaritos das bancas.</small>
                </span>
                <b>→</b>
              </button>
              <button
                type="button"
                className="study-overview-card"
                onClick={() => openStudySection("videoaulas")}
              >
                <span className="study-overview-icon">▶</span>
                <span>
                  <strong>Videoaulas</strong>
                  <small>
                    Assista a aulas do YouTube dentro do Cerne Concursos.
                  </small>
                </span>
                <b>→</b>
              </button>
              <button
                type="button"
                className="study-overview-card"
                onClick={() => openStudySection("desempenho")}
              >
                <span className="study-overview-icon">▥</span>
                <span>
                  <strong>Meu desempenho</strong>
                  <small>Veja evolução, domínio e assuntos para revisar.</small>
                </span>
                <b>→</b>
              </button>
              <button
                type="button"
                className="study-overview-card"
                onClick={() => openStudySection("foco")}
              >
                <span className="study-overview-icon">◷</span>
                <span>
                  <strong>Cronômetro de foco</strong>
                  <small>Inicie uma sessão de concentração.</small>
                </span>
                <b>→</b>
              </button>
            </div>
          </section>
        )}
      </div>
    </section>
  );
}
