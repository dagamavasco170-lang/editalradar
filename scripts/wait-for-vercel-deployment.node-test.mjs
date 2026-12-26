import test from "node:test";
import assert from "node:assert/strict";
import { waitForDeploymentCommit } from "./wait-for-vercel-deployment.mjs";

const DEPLOYMENT_URL =
  "https://editalradar-preview-dagamavasco170.vercel.app/";
const EXPECTED_COMMIT = "b2437d87293678ec09e815aa4543d2327c3d611a";

function createHarness({
  responses = [{ status: 200, ok: true }],
  commits = [EXPECTED_COMMIT],
  domErrors = [],
  navigationErrors = [],
} = {}) {
  let nowMs = 0;
  let gotoCalls = 0;
  let waitCalls = 0;
  let closeCalls = 0;
  let currentCommit = null;

  const page = {
    async goto(url, options) {
      assert.equal(url, DEPLOYMENT_URL);
      assert.equal(options.waitUntil, "domcontentloaded");
      gotoCalls += 1;
      const navigationError = navigationErrors[gotoCalls - 1];
      if (navigationError) throw navigationError;

      const response = responses[Math.min(gotoCalls - 1, responses.length - 1)];
      return {
        status: () => response.status,
        ok: () => response.ok,
      };
    },
    async waitForFunction(predicate, expectedCommit, options) {
      waitCalls += 1;
      assert.match(predicate.toString(), /document\.documentElement/);
      assert.equal(expectedCommit, EXPECTED_COMMIT);
      assert.ok(options.timeout > 0);

      const domError = domErrors[waitCalls - 1];
      if (domError) throw domError;

      currentCommit =
        commits[Math.min(waitCalls - 1, commits.length - 1)] ?? null;
      if (currentCommit !== expectedCommit) {
        throw new Error("Timeout aguardando data-app-commit no DOM.");
      }
    },
    locator(selector) {
      assert.equal(selector, "html");
      return {
        async getAttribute(name) {
          assert.equal(name, "data-app-commit");
          return currentCommit;
        },
      };
    },
  };

  const browser = {
    async newPage() {
      return page;
    },
    async close() {
      closeCalls += 1;
    },
  };

  return {
    launchBrowser: async ({ headless }) => {
      assert.equal(headless, true);
      return browser;
    },
    now: () => nowMs,
    sleep: async (durationMs) => {
      nowMs += durationMs;
    },
    get stats() {
      return { gotoCalls, waitCalls, closeCalls, nowMs };
    },
  };
}

test("aceita o SHA quando o JavaScript define o atributo no DOM", async () => {
  const harness = createHarness();

  const result = await waitForDeploymentCommit({
    url: DEPLOYMENT_URL,
    expectedCommit: EXPECTED_COMMIT,
    launchBrowser: harness.launchBrowser,
    now: harness.now,
    sleep: harness.sleep,
  });

  assert.deepEqual(result, {
    attempts: 1,
    httpStatus: 200,
    commit: EXPECTED_COMMIT,
  });
  assert.deepEqual(harness.stats, {
    gotoCalls: 1,
    waitCalls: 1,
    closeCalls: 1,
    nowMs: 0,
  });
});

test("repete a navegação após resposta HTTP transitória", async () => {
  const harness = createHarness({
    responses: [
      { status: 503, ok: false },
      { status: 200, ok: true },
    ],
  });

  const result = await waitForDeploymentCommit({
    url: DEPLOYMENT_URL,
    expectedCommit: EXPECTED_COMMIT,
    launchBrowser: harness.launchBrowser,
    now: harness.now,
    sleep: harness.sleep,
  });

  assert.equal(result.attempts, 2);
  assert.equal(result.httpStatus, 200);
  assert.equal(harness.stats.gotoCalls, 2);
  assert.equal(harness.stats.closeCalls, 1);
});

test(
  "não aceita um SHA antigo e fecha o navegador ao esgotar tentativas",
  async () => {
    const harness = createHarness({
      commits: ["0".repeat(40)],
    });

    await assert.rejects(
      waitForDeploymentCommit({
        url: DEPLOYMENT_URL,
        expectedCommit: EXPECTED_COMMIT,
        maxAttempts: 2,
        pollIntervalMs: 0,
        launchBrowser: harness.launchBrowser,
        now: harness.now,
        sleep: harness.sleep,
      }),
      /SHA encontrado no DOM: 0000000000000000000000000000000000000000/,
    );
    assert.equal(harness.stats.gotoCalls, 2);
    assert.equal(harness.stats.closeCalls, 1);
  },
);

test(
  "falha de navegação é diagnosticada e o navegador é fechado",
  async () => {
    const harness = createHarness({
      navigationErrors: [new Error("net::ERR_CONNECTION_REFUSED")],
    });

    await assert.rejects(
      waitForDeploymentCommit({
        url: DEPLOYMENT_URL,
        expectedCommit: EXPECTED_COMMIT,
        maxAttempts: 1,
        launchBrowser: harness.launchBrowser,
        now: harness.now,
        sleep: harness.sleep,
      }),
      /ERR_CONNECTION_REFUSED/,
    );
    assert.equal(harness.stats.closeCalls, 1);
  },
);

test(
  "rejeita URL insegura ou fora do domínio Vercel antes de abrir Chromium",
  async () => {
    let launches = 0;
    const launchBrowser = async () => {
      launches += 1;
      throw new Error("Não deveria abrir o Chromium.");
    };

    await assert.rejects(
      waitForDeploymentCommit({
        url: "http://editalradar.vercel.app/",
        expectedCommit: EXPECTED_COMMIT,
        launchBrowser,
      }),
      /HTTPS .vercel.app/,
    );

    await assert.rejects(
      waitForDeploymentCommit({
        url: "https://example.com/",
        expectedCommit: EXPECTED_COMMIT,
        launchBrowser,
      }),
      /HTTPS .vercel.app/,
    );

    await assert.rejects(
      waitForDeploymentCommit({
        url: DEPLOYMENT_URL,
        expectedCommit: "not-a-git-sha",
        launchBrowser,
      }),
      /SHA Git de 40 caracteres/,
    );

    assert.equal(launches, 0);
  },
);

test("valida limites de tempo e número de tentativas", async () => {
  const harness = createHarness();

  await assert.rejects(
    waitForDeploymentCommit({
      url: DEPLOYMENT_URL,
      expectedCommit: EXPECTED_COMMIT,
      maxAttempts: 0,
      launchBrowser: harness.launchBrowser,
    }),
    /limites de tempo e tentativas/,
  );
  assert.equal(harness.stats.closeCalls, 0);
});
