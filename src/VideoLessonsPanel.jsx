import React, { useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabaseClient.js";
import {
  loadPublishedVideoLessons,
  loadRemoteVideoLessonProgress,
  saveRemoteVideoLessonProgress,
  searchYouTubeVideoLessons,
} from "./lib/video-lessons-remote.js";
import {
  buildYouTubeEmbedUrl,
  loadVideoLessonProgress,
  saveVideoLessonProgress,
  videoLessons,
} from "./lib/video-lessons.js";

export default function VideoLessonsPanel({ userId }) {
  const [subject, setSubject] = useState("Todas");
  const [search, setSearch] = useState("");
  const [progress, setProgress] = useState(() =>
    loadVideoLessonProgress(userId),
  );
  const [activeVideoId, setActiveVideoId] = useState(null);
  const [lessons, setLessons] = useState(videoLessons);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");

  useEffect(() => {
    const next = loadVideoLessonProgress(userId);
    setProgress(next);
    setActiveVideoId(null);
    setLessons(videoLessons);

    if (!supabase || !userId) return undefined;

    let cancelled = false;
    Promise.all([
      loadPublishedVideoLessons(supabase),
      loadRemoteVideoLessonProgress(supabase, userId),
    ])
      .then(([catalog, remoteProgress]) => {
        if (cancelled) return;

        const availableLessons = catalog.data?.length
          ? catalog.data
          : videoLessons;
        setLessons(availableLessons);

        if (remoteProgress.data) {
          const byVideoId = new Map(
            availableLessons.map((lesson) => [lesson.videoId, lesson.id]),
          );
          const remoteVideoIds = new Set(
            remoteProgress.data.map((item) => item.videoId),
          );
          const watched = remoteProgress.data
            .filter((item) => item.watched)
            .map(
              (item) =>
                byVideoId.get(item.videoId) || "youtube-" + item.videoId,
            );
          const lastOpened = remoteProgress.data.find(
            (item) => item.lastOpenedAt,
          );

          setProgress((current) => ({
            ...current,
            watched: [
              ...new Set([
                ...current.watched.filter((id) => {
                  const lesson = availableLessons.find(
                    (item) => item.id === id,
                  );
                  return !lesson || !remoteVideoIds.has(lesson.videoId);
                }),
                ...watched,
              ]),
            ],
            lastVideoId: lastOpened
              ? byVideoId.get(lastOpened.videoId) ||
                "youtube-" + lastOpened.videoId
              : current.lastVideoId,
          }));
        }
      })
      .catch(() => {
        // The local catalog and progress remain available when the network is offline.
      });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    saveVideoLessonProgress(userId, {
      ...progress,
      lastVideoId: activeVideoId || progress.lastVideoId,
    });
  }, [userId, progress.watched, activeVideoId]);

  const subjects = useMemo(
    () => ["Todas", ...new Set(lessons.map((video) => video.subject))],
    [lessons],
  );
  const filteredVideos = useMemo(() => {
    const term = search.trim().toLocaleLowerCase("pt-BR");
    return lessons.filter((video) => {
      const matchesSubject = subject === "Todas" || video.subject === subject;
      const haystack = [video.title, video.topic, video.subject, video.channel]
        .join(" ")
        .toLocaleLowerCase("pt-BR");
      return matchesSubject && (!term || haystack.includes(term));
    });
  }, [lessons, subject, search]);
  const activeVideo =
    lessons.find((video) => video.id === activeVideoId) || null;
  const lastVideo =
    lessons.find((video) => video.id === progress.lastVideoId) || null;
  const watchedCount = lessons.filter((lesson) =>
    progress.watched.includes(lesson.id),
  ).length;

  const selectVideo = (video) => {
    setActiveVideoId(video.id);
    if (supabase && userId) {
      saveRemoteVideoLessonProgress(supabase, userId, video.videoId, {
        opened: true,
      }).catch(() => {});
    }
  };

  const searchYouTube = async () => {
    if (!supabase || !userId || search.trim().length < 2) {
      setSearchError(
        "Entre na sua conta e informe ao menos dois caracteres para pesquisar no YouTube.",
      );
      return;
    }

    setSearching(true);
    setSearchError("");
    try {
      const result = await searchYouTubeVideoLessons(supabase, {
        query: search.trim(),
        subject: subject === "Todas" ? "" : subject,
      });
      if (result.error) {
        setSearchError(
          "Não foi possível pesquisar agora. Verifique a configuração da pesquisa no servidor e tente novamente.",
        );
        return;
      }

      setLessons((current) => [
        ...current,
        ...result.data.filter(
          (item) =>
            !current.some((lesson) => lesson.videoId === item.videoId),
        ),
      ]);
    } catch {
      setSearchError(
        "A pesquisa está temporariamente indisponível. Tente novamente mais tarde.",
      );
    } finally {
      setSearching(false);
    }
  };

  const markWatched = (videoId) => {
    const lesson = lessons.find((item) => item.id === videoId);
    const watched = !progress.watched.includes(videoId);
    setProgress((current) => ({
      ...current,
      watched: watched
        ? [...current.watched, videoId]
        : current.watched.filter((id) => id !== videoId),
    }));

    if (lesson && supabase && userId) {
      saveRemoteVideoLessonProgress(supabase, userId, lesson.videoId, {
        watched,
      }).catch(() => {});
    }
  };

  return (
    <section
      className="panel video-lessons-panel"
      aria-label="Videoaulas por assunto"
    >
      <div className="video-lessons-heading">
        <div>
          <div className="eyebrow">APRENDA SEM SAIR DO EDITALRADAR</div>
          <h2>Videoaulas para o seu concurso</h2>
          <p>
            Escolha a disciplina, assista pelo player incorporado e volte direto
            para as questões do assunto.
          </p>
        </div>
        <span className="soft-pill">
          {watchedCount} de {lessons.length} aulas no catálogo concluídas
        </span>
      </div>

      {activeVideo ? (
        <div className="video-lesson-player-card">
          <div className="video-lesson-player">
            <iframe
              key={activeVideo.videoId}
              src={buildYouTubeEmbedUrl(
                activeVideo.videoId,
                typeof window !== "undefined"
                  ? window.location.origin
                  : undefined,
              )}
              title={"Videoaula: " + activeVideo.title}
              loading="lazy"
              referrerPolicy="strict-origin-when-cross-origin"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
            />
          </div>
          <div className="video-lesson-player-meta">
            <div>
              <span className="video-lesson-subject">
                {activeVideo.subject} · {activeVideo.topic}
              </span>
              <h3>{activeVideo.title}</h3>
              <p>
                Canal: {activeVideo.channel}. O vídeo é reproduzido pelo player
                oficial do YouTube, sem abrir outro aplicativo.
              </p>
            </div>
            <div className="video-lesson-player-actions">
              <button
                type="button"
                className="detail-btn"
                onClick={() => markWatched(activeVideo.id)}
              >
                {progress.watched.includes(activeVideo.id)
                  ? "Desmarcar conclusão"
                  : "Marcar como concluída"}
              </button>
              <a href={activeVideo.sourceUrl} target="_blank" rel="noreferrer">
                Abrir no YouTube se a incorporação estiver bloqueada
              </a>
            </div>
          </div>
        </div>
      ) : (
        <div className="video-lessons-empty">
          <strong>Escolha uma aula para começar</strong>
          <span>O vídeo será carregado aqui dentro da área de estudos.</span>
          {lastVideo && (
            <button
              type="button"
              className="video-lesson-select"
              onClick={() => selectVideo(lastVideo)}
            >
              Continuar última aula: {lastVideo.title}
            </button>
          )}
        </div>
      )}

      <div className="video-lessons-filters">
        <label>
          <span>Disciplina</span>
          <select
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
          >
            {subjects.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label className="video-lessons-search">
          <span>Buscar assunto ou aula</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Ex.: crase, proposições, princípios..."
          />
        </label>
        <div className="video-lessons-search-actions">
          <button
            type="button"
            className="detail-btn"
            onClick={searchYouTube}
            disabled={searching || search.trim().length < 2}
          >
            {searching ? "Pesquisando..." : "Buscar novas aulas no YouTube"}
          </button>
          {searchError && <small role="status">{searchError}</small>}
        </div>
      </div>

      <div className="video-lessons-grid">
        {filteredVideos.map((video) => {
          const watched = progress.watched.includes(video.id);
          const active = activeVideoId === video.id;

          return (
            <article
              className={"video-lesson-card" + (active ? " active" : "")}
              key={video.id}
            >
              <button
                type="button"
                className="video-lesson-thumbnail"
                onClick={() => selectVideo(video)}
                aria-label={"Assistir " + video.title}
              >
                <img
                  src={
                    video.thumbnailUrl ||
                    "https://i.ytimg.com/vi/" + video.videoId + "/hqdefault.jpg"
                  }
                  alt=""
                  loading="lazy"
                />
                <span className="video-lesson-play" aria-hidden="true">
                  ▶
                </span>
                {watched && (
                  <span className="video-lesson-watched">Concluída</span>
                )}
              </button>
              <div className="video-lesson-card-copy">
                <span>
                  {video.subject} · {video.topic}
                </span>
                <h3>{video.title}</h3>
                <small>{video.channel}</small>
                <button
                  type="button"
                  className="video-lesson-select"
                  onClick={() => selectVideo(video)}
                >
                  {active
                    ? "Aula selecionada"
                    : "Assistir dentro do EditalRadar"}
                </button>
              </div>
            </article>
          );
        })}
        {!filteredVideos.length && (
          <p className="video-lessons-no-results">
            Nenhuma aula encontrada para esse filtro. Experimente outra
            disciplina ou termo.
          </p>
        )}
      </div>
      <p className="video-lessons-note">
        As aulas são conteúdos públicos de seus respectivos canais. Alguns
        criadores podem desativar a incorporação; nesses casos, o próprio
        YouTube pode impedir a reprodução dentro do EditalRadar.
      </p>
    </section>
  );
}
