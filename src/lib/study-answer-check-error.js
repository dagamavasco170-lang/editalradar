export function getStudyAnswerCheckErrorMessage(error) {
  const code = typeof error?.code === "string" ? error.code : "";
  const message = typeof error?.message === "string" ? error.message : "";

  if (
    /sessão autenticada obrigatória|jwt expired|refresh token/i.test(message)
  ) {
    return "Sua sessão não está mais válida para corrigir esta questão. Entre novamente e tente.";
  }

  if (/tentativa inexistente ou vinculada/i.test(message)) {
    return "A tentativa de correção não é mais válida. Atualize a questão e tente novamente.";
  }

  switch (code) {
    case "42501":
      return "A tentativa de correção não é mais válida. Atualize a questão e tente novamente.";
    case "55000":
      return "Esta questão já teve uma tentativa recente ou a tentativa foi utilizada. Aguarde cinco minutos antes de tentar novamente.";
    case "P0001":
      return "A tentativa de correção expirou. Atualize a questão e tente novamente.";
    case "22023":
      return "Não foi possível validar esta questão ou a alternativa selecionada. Atualize a lista de questões e tente novamente.";
    default:
      break;
  }

  if (/tentativa.*(recente|consumida)|aguarde cinco minutos/i.test(message)) {
    return "Esta questão já teve uma tentativa recente ou a tentativa foi utilizada. Aguarde cinco minutos antes de tentar novamente.";
  }

  if (/tentativa expirada/i.test(message)) {
    return "A tentativa de correção expirou. Atualize a questão e tente novamente.";
  }

  return "Não foi possível corrigir esta questão agora. Verifique sua conexão e tente novamente.";
}
