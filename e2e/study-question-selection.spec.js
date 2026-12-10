import { expect, test } from "@playwright/test";

test("mantém a questão original após responder na coleção de não respondidas", async ({ page }) => {
  await page.goto("./");
  await page.getByRole("button", { name: /Área de estudos/ }).click();
  await page
    .getByRole("tablist", { name: "Seções da área de estudos" })
    .getByRole("tab", { name: "Questões" })
    .click();

  const bank = page.getByRole("region", { name: "Banco de questões" });
  await bank.getByPlaceholder("Tema, assunto ou enunciado...").fill("crase");
  await bank.getByRole("button", { name: /Não respondidas/ }).click();

  const originalQuestion = bank.getByRole("heading", {
    name: /dirigiu-se a comissão/,
  });
  await expect(originalQuestion).toBeVisible();

  await bank.getByRole("button", { name: "Certo", exact: true }).click();
  await bank.getByRole("button", { name: "Conferir resposta" }).click();

  await expect(bank.getByText(/Resposta incorreta/)).toBeVisible();
  await expect(originalQuestion).toBeVisible();
  await expect(
    bank.getByRole("button", { name: "Próxima questão" }),
  ).toBeDisabled();
});
