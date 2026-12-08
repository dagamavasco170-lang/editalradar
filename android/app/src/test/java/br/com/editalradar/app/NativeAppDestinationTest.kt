package br.com.editalradar.app

import org.junit.Assert.assertEquals
import org.junit.Test

class NativeAppDestinationTest {
    @Test
    fun mapsEveryPublicAppRouteToItsNativeNavigationDestination() {
        assertEquals(NativeAppDestination.HOME, NativeAppDestination.fromPage("inicio"))
        assertEquals(NativeAppDestination.CONTESTS, NativeAppDestination.fromPage("concursos"))
        assertEquals(NativeAppDestination.CONTESTS, NativeAppDestination.fromPage("detalhes"))
        assertEquals(NativeAppDestination.STUDY, NativeAppDestination.fromPage("estudos"))
        assertEquals(NativeAppDestination.FAVORITES, NativeAppDestination.fromPage("favoritos"))
        assertEquals(NativeAppDestination.COMPARE, NativeAppDestination.fromPage("comparar"))
        assertEquals(null, NativeAppDestination.fromPage("avisos"))
        assertEquals(null, NativeAppDestination.fromPage("admin"))
        assertEquals(null, NativeAppDestination.fromPage("unknown"))
    }

    @Test
    fun nativeNavigationRoutesAreUnique() {
        val routes = NativeAppDestination.entries.map { it.route }
        assertEquals(routes.size, routes.toSet().size)
    }
}
