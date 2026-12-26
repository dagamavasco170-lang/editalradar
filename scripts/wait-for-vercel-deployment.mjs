import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const DEFAULT_TIMEOUT_MS = 5 * 60 * 1000;
const DEFAULT_NAVIGATION_TIMEOUT_MS = 5_000;
const DEFAULT_DOM_TIMEOUT_MS = 5_000;
const DEFAULT_POLL_INTERVAL_MS = 5_000;
const DEFAULT_MAX_ATTEMPTS = 30;
const GIT_SHA_PATTERN = /^[a-f0-9]{40}$/i;

function parseDeploymentUrl(value) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(
      "PLAYWRIGHT_BASE_URL é obrigatório para validar o deployment staged.",
    );
  }

  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("PLAYWRIGHT_BASE_URL precisa ser uma URL válida.");
  }

  if (
    url.protocol !== "https:" ||
    !url.hostname.endsWith(".vercel.app") ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== "/" && url.pathname !== "")
  ) {
    throw new Error(
      "O deployment staged precisa usar uma URL HTTPS .vercel.app na raiz, sem credenciais, query ou fragmento.",
    );
  }

  return url;
}

function validateOptions({
  expectedCommit,
  timeoutMs,
  navigationTimeoutMs,
  domTimeoutMs,
  pollIntervalMs,
  maxAttempts,
}) {
  if (
    typeof expectedCommit !== "string" ||
    !GIT_SHA_PATTERN.test(expectedCommit)
  ) {
    throw new Error(
      "EXPECTED_APP_COMMIT precisa conter um SHA Git de 40 caracteres hexadecimais.",
    );
  }

  if (
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0 ||
    !Number.isFinite(navigationTimeoutMs) ||
    navigationTimeoutMs <= 0 ||
    !Number.isFinite(domTimeoutMs) ||
    domTimeoutMs <= 0 ||
    !Number.isFinite(pollIntervalMs) ||
    pollIntervalMs < 0 ||
    !Number.isInteger(maxAttempts) ||
    maxAttempts < 1
  ) {
    throw new Error(
      "Os limites de tempo e tentativas da validação staged são inválidos.",
    );
  }
}

export async function waitForDeploymentCommit({
  url = process.env.PLAYWRIGHT_BASE_URL,
  expectedCommit = process.env.EXPECTED_APP_COMMIT,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  navigationTimeoutMs = DEFAULT_NAVIGATION_TIMEOUT_MS,
  domTimeoutMs = DEFAULT_DOM_TIMEOUT_MS,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  maxAttempts = DEFAULT_MAX_ATTEMPTS,
  launchBrowser = (options) => chromium.launch(options),
  now = () => Date.now(),
  sleep = (durationMs) =>
    new Promise((resolvePromise) => setTimeout(resolvePromise, durationMs)),
} = {}) {
  const deploymentUrl = parseDeploymentUrl(url);
  validateOptions({
    expectedCommit,
    timeoutMs,
    navigationTimeoutMs,
    domTimeoutMs,
    pollIntervalMs,
    maxAttempts,
  });

  const browser = await launchBrowser({ headless: true });
  let attempts = 0;
  let lastHttpStatus = null;
  let lastCommit = null;
  let lastError = null;

  try {
    const page = await browser.newPage();
    const deadline = now() + timeoutMs;

    while (attempts < maxAttempts && now() < deadline) {
      attempts += 1;
      const navigationBudget = Math.max(1, deadline - now());

      try {
        const response = await page.goto(deploymentUrl.href, {
          waitUntil: "domcontentloaded",
          timeout: Math.min(navigationTimeoutMs, navigationBudget),
        });

        lastHttpStatus =
          response && typeof response.status === "function"
            ? response.status()
            : null;

        if (!response || typeof response.ok !== "function" || !response.ok()) {
          lastCommit = null;
          lastError = "A URL staged ainda não retornou uma resposta HTTP de sucesso.";
        } else {
          const domBudget = deadline - now();
          if (domBudget <= 0) break;

          await page.waitForFunction(
            (commit) =>
              document.documentElement?.dataset?.appCommit === commit,
            expectedCommit,
            { timeout: Math.min(domTimeoutMs, domBudget) },
          );

          lastCommit = await page
            .locator("html")
            .getAttribute("data-app-commit");

          if (lastCommit === expectedCommit) {
            return {
              attempts,
              httpStatus: lastHttpStatus,
              commit: lastCommit,
            };
          }

          lastError =
            "O DOM carregou, mas não informou o SHA esperado do aplicativo.";
        }
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
        try {
          lastCommit = await page
            .locator("html")
            .getAttribute("data-app-commit");
        } catch {
          lastCommit = null;
        }
      }

      const remainingMs = deadline - now();
      if (attempts < maxAttempts && remainingMs > 0) {
        await sleep(Math.min(pollIntervalMs, remainingMs));
      }
    }

    throw new Error(
      [
        `O deployment staged não serviu o SHA esperado em até ${timeoutMs} ms.`,
        `Tentativas: ${attempts}.`,
        `Último HTTP: ${lastHttpStatus ?? "sem resposta"}.`,
        `SHA encontrado no DOM: ${lastCommit ?? "ausente"}.`,
        lastError ? `Último erro: ${lastError}.` : "",
      ]
        .filter(Boolean)
        .join(" "),
    );
  } finally {
    await browser.close();
  }
}

const isDirectExecution =
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url;

if (isDirectExecution) {
  try {
    const result = await waitForDeploymentCommit();
    console.log(
      `PASS · deployment staged serve o commit esperado após ${result.attempts} tentativa(s); HTTP ${result.httpStatus}.`,
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`::error::${message}`);
    process.exitCode = 1;
  }
}
