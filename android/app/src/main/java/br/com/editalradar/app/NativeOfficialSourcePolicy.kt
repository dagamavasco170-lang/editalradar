package br.com.editalradar.app

import java.net.URI
import java.util.Locale

internal object NativeOfficialSourcePolicy {
    private val officialSuffixes =
        setOf(".gov.br", ".jus.br", ".leg.br", ".mp.br", ".mil.br", ".def.br")

    private val approvedProviders =
        setOf(
            "cebraspe.org.br",
            "igeduc.selecao.net.br",
            "igeduc.org.br",
            "ibfc.org.br",
            "quadrix.org.br",
            "fundacaolasalle.org.br",
            "fgv.br",
            "concursosfcc.com.br",
            "fcc.org.br",
            "vunesp.com.br",
            "institutoaocp.org.br",
            "cesgranrio.org.br",
            "inbraedem.selecao.net.br",
            "anexos-r2.selecao.net.br",
            "ifg.edu.br",
            "idecan.org.br",
            "iades.com.br",
            "fepese.org.br",
            "fundatec.org.br",
            "consulplan.net",
            "institutolegalle.org.br",
            "legalleconcursos.com.br",
        )

    fun trustedHttpsUrl(rawUrl: String?): String? {
        val value = rawUrl?.trim()?.takeIf { it.isNotEmpty() && it.length <= 500 } ?: return null
        val uri = runCatching { URI(value) }.getOrNull() ?: return null
        if (!uri.scheme.equals("https", ignoreCase = true)) return null
        if (uri.host.isNullOrBlank() || uri.rawUserInfo != null) return null
        if (uri.port != -1 && uri.port != 443) return null

        val host = uri.host.lowercase(Locale.ROOT).trimEnd('.')
        if (host.isBlank() || host.contains("..")) return null
        val officialHost = officialSuffixes.any { suffix -> host.endsWith(suffix) }
        val approvedHost =
            approvedProviders.any { domain ->
                host == domain || host.endsWith(".$domain")
            }
        return value.takeIf { officialHost || approvedHost }
    }
}
