package dev.adar.transport

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody
import okhttp3.Response
import okio.BufferedSink
import java.io.EOFException
import java.io.IOException
import java.nio.charset.CharacterCodingException
import java.security.cert.CertificateException
import java.security.cert.CertificateExpiredException
import java.security.cert.CertificateNotYetValidException
import javax.net.ssl.SSLHandshakeException
import javax.net.ssl.SSLPeerUnverifiedException

private const val responseLimit = 16L * 1024 * 1024
internal const val frameLimit = 2L * 1024 * 1024
private val digest = Regex("[0-9a-f]{64}")
private val prefix = Regex("[0-9a-f]{24}")
private val routes = setOf("ping", "claim", "link", "snapshot", "read", "act", "result", "cancel", "checked", "events")
private val json = "application/json".toMediaType()

internal fun validDestination(ip: String, pin: String, route: String, token: String): Boolean {
  val parts = ip.split('.')
  if (parts.size != 4 || parts[0] != "100" || parts[1].toIntOrNull() !in 64..127 ||
    parts.any { it.toIntOrNull() !in 0..255 || it.toInt().toString() != it }) return false
  if (route !in routes || !(digest.matches(pin) || (route == "ping" && prefix.matches(pin)))) return false
  return if (route == "ping" || route == "claim") token.isEmpty() else digest.matches(token)
}

// The paired certificate can also be out of date, or this device's clock wrong.
internal fun refusal(error: Throwable): String {
  if (error is SSLPeerUnverifiedException) return "PIN"
  if (error !is SSLHandshakeException) return "OFFLINE"
  val causes = generateSequence<Throwable>(error) { it.cause }
  return when {
    causes.any { it is CertificateExpiredException || it is CertificateNotYetValidException } -> "CERTIFICATE"
    causes.any { it is CertificateException } -> "PIN"
    else -> "OFFLINE"
  }
}

// A library retry must never turn a failed write into a second POST.
// Explicit recovery goes through the command's original operation id.
internal class JsonPost(route: String, body: String) : RequestBody() {
  private val bytes = (if (route == "ping") "{}" else body).toByteArray()
  override fun contentType() = json
  override fun contentLength() = bytes.size.toLong()
  override fun isOneShot() = true
  override fun writeTo(sink: BufferedSink) { sink.write(bytes) }
}

internal class WireFailure(val code: String = "VERSION") : IOException(code)

// Read one length-delimited UTF-8 reply, with the same constraints as iOS.
// A partial body still means loss of connection, not a confirmed result.
internal fun readReply(response: Response): String {
  val headers = response.headers
  val type = headers.values("Content-Type").singleOrNull()?.substringBefore(';')?.trim()
  val length = headers.values("Content-Length").singleOrNull()
  if ((response.code != 200 && response.code !in 400..599) ||
    !type.equals("application/json", ignoreCase = true) ||
    headers["Content-Encoding"] != null || headers["Transfer-Encoding"] != null ||
    length.isNullOrEmpty() || length.any { it !in '0'..'9' }) throw WireFailure()

  val size = length.toLongOrNull() ?: throw WireFailure()
  if (size <= 0) throw WireFailure()
  if (size > responseLimit) throw WireFailure("TOO_LARGE")
  val source = response.body?.source() ?: throw EOFException()
  if (!source.request(size)) throw EOFException()
  if (source.request(size + 1)) throw WireFailure()
  return try {
    source.readByteArray(size).decodeToString(throwOnInvalidSequence = true)
  } catch (_: CharacterCodingException) {
    throw WireFailure()
  }
}
