package dev.adar.transport

import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import okio.Buffer
import okio.ByteString.Companion.decodeBase64
import okio.ByteString.Companion.toByteString
import org.junit.Assert.*
import org.junit.Test
import java.io.ByteArrayInputStream
import java.io.EOFException
import java.security.cert.CertificateException
import java.security.cert.CertificateFactory
import java.security.cert.CertificateNotYetValidException
import java.security.cert.X509Certificate
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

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

  // A throwaway certificate, valid from January to June 2024. Its key is gone.
  private val expired = CertificateFactory.getInstance("X.509").generateCertificate(ByteArrayInputStream((
    "MIIBpDCCAUqgAwIBAgIUJWz8rx3mwg8vj4CMFgq99bL4kLUwCgYIKoZIzj0EAwIwFjEUMBIGA1UEAwwLQWRhciBNb2JpbGUwHhcN" +
    "MjQwMTAxMDAwMDAwWhcNMjQwNjAxMDAwMDAwWjAWMRQwEgYDVQQDDAtBZGFyIE1vYmlsZTBZMBMGByqGSM49AgEGCCqGSM49AwEH" +
    "A0IABNabf4YpxlY4ATRFo64zmiW9cAyR2Etd9B3iz7cGU/+asGHn1vAcCpSC1w1mdvDO8eRafxctqpkt9TVAIEzNYTWjdjB0MB0G" +
    "A1UdDgQWBBQg5SH6hGIOAA+YaNx3Yjl9juvdOzAfBgNVHSMEGDAWgBQg5SH6hGIOAA+YaNx3Yjl9juvdOzAPBgNVHREECDAGhwRk" +
    "QAAFMBMGA1UdJQQMMAoGCCsGAQUFBwMBMAwGA1UdEwEB/wQCMAAwCgYIKoZIzj0EAwIDSAAwRQIhAK0tGeFN7SAiBGkMWzNBNG+Y" +
    "tEF1BeJGCn61/s58lUk4AiAyyKt4DGpvEChSugQDqvhF/tqwvZqS32NY1DU9TEIW9A=="
    ).decodeBase64()!!.toByteArray())) as X509Certificate

  @Test fun anExpiredCertificateIsNotAnotherMac() {
    val own = expired.encoded.toByteString().sha256().hex()
    fun refused(pin: String) = refusal(SSLHandshakeException("Handshake failed").initCause(assertThrows(CertificateException::class.java) {
      LeafTrust(pin).checkServerTrusted(arrayOf(expired), "ECDHE_ECDSA")
    }))
    assertEquals("CERTIFICATE", refused(own))
    assertEquals("CERTIFICATE", refused(own.take(24)))
    // A stranger's certificate stays a stranger's, also when it has expired.
    assertEquals("PIN", refused(pin))
    assertEquals("CERTIFICATE", refusal(SSLHandshakeException("").initCause(CertificateNotYetValidException())))
    assertEquals("PIN", refusal(SSLPeerUnverifiedException("Another address")))
    assertEquals("OFFLINE", refusal(SSLHandshakeException("Connection closed")))
    assertEquals("OFFLINE", refusal(EOFException()))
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
