import { test, expect } from "@playwright/test";

test.describe("Experiência móvel do EditalRadar", () => {
  test.use({
    viewport: { width: 360, height: 800 },
    isMobile: true,
    hasTouch: true
  });

  test("mantém o catálogo sem rolagem horizontal em celulares estreitos", async ({ page }) => {
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 800 });
      await page.goto("./");
      await expect(page.getByRole("heading", { name: /Encontre concursos/ })).toBeVisible();

      const dimensions = await page.evaluate(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth
      }));
      expect(
        dimensions.document,
        `a página não deve ultrapassar a largura de ${width}px`
      ).toBeLessThanOrEqual(dimensions.viewport + 1);

      await expect(page.locator(".cards").first()).toBeVisible();
    }
  });

  test("a navegação inferior continua acessível por toque na área de estudos", async ({ page }) => {
    await page.goto("./");
    const studyNavigation = page.getByRole("button", { name: /Área de estudos/ });
    await expect(studyNavigation).toBeVisible();

    const bounds = await studyNavigation.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds.height).toBeGreaterThanOrEqual(44);
    expect(bounds.width).toBeGreaterThanOrEqual(44);

    await studyNavigation.tap();
    await expect(page.getByRole("heading", { name: "O que você vai estudar agora?" })).toBeVisible();
    await page.getByRole("tablist", { name: "Seções da área de estudos" }).getByRole("tab", { name: "Questões" }).tap();
    await expect(page.getByRole("region", { name: "Banco de questões" })).toBeVisible();
  });

  test("as subtelas aceitam navegação por teclado e permanecem abaixo do cabeçalho fixo", async ({ page }) => {
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("./");
      await page.getByRole("button", { name: /Área de estudos/ }).tap();

      const tabs = page.getByRole("tablist", { name: "Seções da área de estudos" });
      const overviewTab = tabs.getByRole("tab", { name: "Visão geral" });
      await expect(overviewTab).toBeVisible();
      await overviewTab.focus();
      await page.keyboard.press("ArrowRight");

      const planTab = tabs.getByRole("tab", { name: "Plano de estudos" });
      await expect(planTab).toHaveAttribute("aria-selected", "true");
      await expect(planTab).toBeFocused();
      await expect(page.getByRole("tabpanel")).toHaveAttribute("aria-labelledby", "study-tab-plano");

      await tabs.getByRole("tab", { name: "Questões" }).tap();
      const navigationStyle = await page.evaluate(() => {
        const tabs = document.querySelector('[role="tablist"][aria-label="Seções da área de estudos"]');
        const topbar = document.querySelector(".topbar");
        return {
          tabPosition: tabs ? getComputedStyle(tabs).position : null,
          tabTop: tabs ? getComputedStyle(tabs).top : null,
          headerPosition: topbar ? getComputedStyle(topbar).position : null,
          headerTop: topbar ? getComputedStyle(topbar).top : null,
          viewport: document.documentElement.clientWidth,
          document: document.documentElement.scrollWidth
        };
      });

      expect(navigationStyle.tabPosition).toBe("sticky");
      expect(navigationStyle.tabTop).toBe("60px");
      expect(navigationStyle.headerPosition).toBe("sticky");
      expect(navigationStyle.headerTop).toBe("0px");
      expect(navigationStyle.document).toBeLessThanOrEqual(navigationStyle.viewport + 1);
    }
  });

  test("usa escala de fonte legível nas subtelas em celulares estreitos", async ({ page }) => {
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("./");
      await page.getByRole("button", { name: /Área de estudos/ }).tap();

      const nav = page.getByRole("tablist", { name: "Seções da área de estudos" });
      await expect(nav).toBeVisible();
      await expect(page.locator(".study-overview-heading h2")).toBeVisible();
      await expect(page.locator(".study-overview-card strong").first()).toBeVisible();
      const overviewMetrics = await page.evaluate(() => {
        const size = (selector) => {
          const node = document.querySelector(selector);
          return node ? Number.parseFloat(getComputedStyle(node).fontSize) : 0;
        };
        return {
          nav: size(".study-section-nav [role='tab']"),
          title: size(".study-overview-heading h2"),
          cardTitle: size(".study-overview-card strong"),
          cardText: size(".study-overview-card small")
        };
      });
      expect(overviewMetrics.nav).toBeGreaterThanOrEqual(13);
      expect(overviewMetrics.title).toBeGreaterThanOrEqual(19);
      expect(overviewMetrics.cardTitle).toBeGreaterThanOrEqual(15);
      expect(overviewMetrics.cardText).toBeGreaterThanOrEqual(13);

      await nav.getByRole("tab", { name: "Questões" }).tap();
      const bank = page.getByRole("region", { name: "Banco de questões" });
      await expect(bank.getByRole("heading", { name: "Banco de questões" })).toBeVisible();
      const questionMetrics = await bank.evaluate((element) => {
        const size = (selector) => {
          const node = element.querySelector(selector);
          return node ? Number.parseFloat(getComputedStyle(node).fontSize) : 0;
        };
        return {
          prompt: size(".question-card h3"),
          option: size(".question-options .option"),
          metadata: size(".question-meta span"),
          input: size(".question-toolbar input")
        };
      });
      expect(questionMetrics.prompt).toBeGreaterThanOrEqual(16);
      expect(questionMetrics.option).toBeGreaterThanOrEqual(14);
      expect(questionMetrics.metadata).toBeGreaterThanOrEqual(11);
      expect(questionMetrics.input).toBeGreaterThanOrEqual(14);
    }
  });

  test("os controles principais permanecem utilizáveis em orientação estreita", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 720 });
    await page.goto("./");
    const notificationButton = page.getByRole("button", { name: /Ver notificações/ });
    await expect(notificationButton).toBeVisible();

    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth
    }));
    expect(dimensions.document).toBeLessThanOrEqual(dimensions.viewport + 1);

    await notificationButton.tap();
    await expect(page.getByRole("region", { name: "Notificações do EditalRadar" })).toBeVisible();
  });

  test("mantém o catálogo disponível após a conexão cair, usando o cache do app", async ({ page, context }) => {
    await page.goto("./");
    await expect(page.getByRole("heading", { name: /Encontre concursos/ })).toBeVisible();

    const controlledByServiceWorker = await page.evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const registration = await navigator.serviceWorker.ready;
      if (!registration.active) return false;

      if (!navigator.serviceWorker.controller) {
        await new Promise((resolve) => {
          navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true });
        });
      }
      return Boolean(navigator.serviceWorker.controller);
    });
    expect(controlledByServiceWorker).toBe(true);

    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { name: /Encontre concursos/ })).toBeVisible();
  });


  test("melhora a legibilidade e mantém alvos de toque confortáveis em celulares estreitos", async ({ page }) => {
    for (const width of [320, 360, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("./");

      const metrics = await page.evaluate(() => {
        const fontSize = (selector) => {
          const element = document.querySelector(selector);
          return element ? Number.parseFloat(getComputedStyle(element).fontSize) : 0;
        };
        const bounds = (selector) => {
          const element = document.querySelector(selector);
          if (!element) return null;
          const rect = element.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        };
        return {
          viewport: document.documentElement.clientWidth,
          document: document.documentElement.scrollWidth,
          navLabelFont: fontSize(".sidebar-nav .nav-item .nav-label"),
          breadcrumbFont: fontSize(".topbar .breadcrumb"),
          authFont: fontSize(".top-actions .auth-trigger"),
          navTarget: bounds(".sidebar-nav .nav-item"),
          notificationTarget: bounds(".top-actions .notification-bell"),
          themeTarget: bounds(".top-actions .theme-toggle"),
          authTarget: bounds(".top-actions .auth-trigger")
        };
      });

      expect(metrics.navLabelFont, "rótulo da navegação deve ser legível").toBeGreaterThanOrEqual(10);
      expect(metrics.breadcrumbFont, "breadcrumb não deve ficar minúsculo").toBeGreaterThanOrEqual(9.5);
      expect(metrics.authFont, "ação de conta deve continuar legível").toBeGreaterThanOrEqual(9.5);
      for (const [name, target] of Object.entries({
        navigation: metrics.navTarget,
        notifications: metrics.notificationTarget,
        theme: metrics.themeTarget,
        account: metrics.authTarget
      })) {
        expect(target, `alvo de toque ausente: ${name}`).not.toBeNull();
        expect(target.height, `altura insuficiente: ${name}`).toBeGreaterThanOrEqual(44);
        expect(target.width, `largura insuficiente: ${name}`).toBeGreaterThanOrEqual(44);
      }
      expect(metrics.document, `não deve haver rolagem horizontal em ${width}px`)
        .toBeLessThanOrEqual(metrics.viewport + 1);
    }
  });


  test("distribui cinco opções principais e seis opções administrativas sem quebrar o layout em 320–760px", async ({ page }) => {
    for (const width of [320, 360, 390, 760]) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto("./");
      const nav = page.locator(".sidebar-nav");
      await expect(nav).toBeVisible();

      const regularColumns = await nav.evaluate((element) => {
        const template = getComputedStyle(element).gridTemplateColumns.trim();
        const repeated = template.match(/repeat\(\s*(\d+)\s*,/); return repeated ? Number(repeated[1]) : template.split(/\s+/).filter(Boolean).length;
      });
      expect(regularColumns, "usuários comuns devem manter cinco opções de navegação").toBe(5);

      await nav.evaluate((element) => {
        const item = document.createElement("button");
        item.type = "button";
        item.className = "nav-item";
        item.innerHTML = '<span aria-hidden="true">⚙</span><span class="nav-label">Administração</span>';
        element.append(item);
      });

      const metrics = await nav.evaluate((element) => {
        const items = [...element.querySelectorAll(":scope > .nav-item")];
        const rects = items.map((item) => {
          const rect = item.getBoundingClientRect();
          return { width: rect.width, height: rect.height };
        });
        return {
          columns: (() => {
            const template = getComputedStyle(element).gridTemplateColumns.trim();
        const repeated = template.match(/repeat\(\s*(\d+)\s*,/); return repeated ? Number(repeated[1]) : template.split(/\s+/).filter(Boolean).length;
          })(),
          rects,
          viewport: document.documentElement.clientWidth,
          document: document.documentElement.scrollWidth,
          position: getComputedStyle(element.closest(".sidebar")).position
        };
      });

      expect(metrics.columns, `seis colunas após incluir Administração em ${width}px`).toBe(6);
      expect(metrics.rects).toHaveLength(6);
      for (const [index, rect] of metrics.rects.entries()) {
        expect(rect.width, `largura do item ${index + 1} em ${width}px`).toBeGreaterThanOrEqual(44);
        expect(rect.height, `altura do item ${index + 1} em ${width}px`).toBeGreaterThanOrEqual(44);
      }
      expect(metrics.document, `sem rolagem horizontal em ${width}px`)
        .toBeLessThanOrEqual(metrics.viewport + 1);
      expect(metrics.position, "a barra deve permanecer fixa no rodapé").toBe("fixed");
    }
  });

});
