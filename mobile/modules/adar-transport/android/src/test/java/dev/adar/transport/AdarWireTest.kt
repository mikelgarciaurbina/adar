package dev.adar.transport

import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import org.junit.Assert.*
import org.junit.Test
import java.io.EOFException

class AdarWireTest {
  private val ip = "100.64.0.5"
  private val pin = "1".repeat(64)
  private val token = "f".repeat(64)

  @Test fun onlyAnonymousProbeCanUseAnAbbreviatedFingerprint() {
    val short = pin.take(24)
    assertTrue(validDestination(ip, short, "ping", ""))
    assertTrue(validDestination(ip, pin, "claim", ""))
    assertFalse(validDestination(ip, short, "claim", ""))
    for (route in listOf("ping", "claim")) {
      assertFalse(validDestination(ip, pin, route, token))
    }
    for (route in listOf("link", "events", "act", "read", "result", "checked", "snapshot", "cancel")) {
      assertTrue(validDestination(ip, pin, route, token))
      assertFalse(validDestination(ip, pin, route, ""))
      assertFalse(validDestination(ip, short, route, token))
      assertFalse(validDestination(ip, pin, route, token + "\r\n"))
    }
  }

  @Test fun onlyCanonicalIPAndPath() {
    for (address in listOf("100.64.0.0", "100.127.255.255")) {
      assertTrue(validDestination(address, pin, "events", token))
    }
    for (address in listOf("127.0.0.1", "localhost", "100.63.255.255", "100.128.0.0", "100.64.00.1",
      "100.64.0.256", "100.64.1.1:43871", "100.64.1.1/path", "100.112.0.1\n")) {
      assertFalse(validDestination(address, pin, "read", token))
    }
    assertFalse(validDestination(ip, pin, "read?query", token))
    assertFalse(validDestination(ip, pin, "read\r\n", token))
  }

  @Test fun postCannotBeReplayedAndProbeNeverCarriesInput() {
    for (route in listOf("ping", "claim", "act", "read")) {
      val payload = "{\"message\":\"Contraseña 🌱\"}"
      val body = JsonPost(route, payload)
      val out = Buffer()
      body.writeTo(out)
      assertTrue(body.isOneShot())
      assertEquals(body.contentLength(), out.size)
      assertEquals(if (route == "ping") "{}" else payload, out.readUtf8())
    }
  }

  private fun reply(
    data: ByteArray = "{}".toByteArray(), code: Int = 200, length: String? = data.size.toString(),
    type: String? = "application/json; charset=utf-8", extra: Pair<String, String>? = null
  ) = Response.Builder().apply {
    request(Request.Builder().url("https://100.64.0.5:43871/v1/read").build())
    protocol(Protocol.HTTP_1_1)
    code(code)
    message("test")
    if (type != null) header("Content-Type", type)
    if (length != null) header("Content-Length", length)
    if (extra != null) addHeader(extra.first, extra.second)
    body(data.toResponseBody())
  }.build().use { readReply(it) }

  @Test fun validJSONReplyAndErrorsUseTheSameUTF8Framing() {
    val message = "{\"message\":\"Contraseña 🌱\"}"
    assertEquals(message, reply(message.toByteArray()))
    assertEquals(message, reply(message.toByteArray(), code = 403))
    assertEquals("{}", reply(type = "Application/JSON"))
  }

  @Test fun distinguishesIncompleteDataSizeAndInvalidFormat() {
    assertThrows(EOFException::class.java) { reply(length = "3") }
    val tooLarge = assertThrows(WireFailure::class.java) { reply(length = "16777217") }
    assertEquals("TOO_LARGE", tooLarge.code)
    for (invalid in listOf<String?>(null, "-1", "+2", "0", "1")) {
      val failure = assertThrows(WireFailure::class.java) { reply(length = invalid) }
      assertEquals("VERSION", failure.code)
    }
    assertThrows(WireFailure::class.java) { reply(data = byteArrayOf(34, -1, 34)) }
    assertThrows(WireFailure::class.java) { reply(type = null) }
    assertThrows(WireFailure::class.java) { reply(type = "text/html") }
    assertThrows(WireFailure::class.java) { reply(code = 301) }
    assertThrows(WireFailure::class.java) { reply(extra = "Content-Length" to "2") }
    assertThrows(WireFailure::class.java) { reply(extra = "Content-Type" to "application/json") }
    assertThrows(WireFailure::class.java) { reply(extra = "Content-Encoding" to "gzip") }
    assertThrows(WireFailure::class.java) { reply(extra = "Transfer-Encoding" to "chunked") }
  }
}
