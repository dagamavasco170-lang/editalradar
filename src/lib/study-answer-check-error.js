const ERROR_MESSAGES = {
  "42501": "Sua sessão não está mais válida para corrigir esta questão. Entre novamente e tente.",
  "55000": "Esta questão já teve uma tentativa recente ou a tentativa foi utilizada. Aguarde cinco minutos antes de tentar novamente.",
  "P0001": "A tentativa de correção expirou. Atualize a questão e tente novamente.",
  "22023": "Não foi possível validar esta questão ou a alternativa selecionada. Atualize a lista de questões e tente novamente.",
};

export function getStudyAnswerCheckErrorMessage(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  if (ERROR_MESSAGES[code]) return ERROR_MESSAGES[code];

  const message = typeof error?.message === "string" ? error.message : "";
  if (/sessão autenticada obrigatória|jwt expired|refresh token/i.test(message)) {
    return ERROR_MESSAGES["42501"];
  }
  if (/tentativa.*(recente|consumida)|aguarde cinco minutos/i.test(message)) {
    return ERROR_MESSAGES["55000"];
  }
  if (/tentativa expirada/i.test(message)) return ERROR_MESSAGES.P0001;

  return "Não foi possível corrigir esta questão agora. Verifique sua conexão e tente novamente.";
}
