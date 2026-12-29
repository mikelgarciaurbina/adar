package dev.adar.transport

import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import okhttp3.*
import okio.ByteString
import okio.ByteString.Companion.decodeBase64
import okio.ByteString.Companion.toByteString
import java.io.IOException
import java.net.Proxy
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import javax.net.ssl.*

// Use only the exact, paired leaf as a trust anchor. Keep OkHttp's IP SAN
// verifier and TLS defaults intact. Never install a process-wide trust manager.
private class LeafTrust(private val pin: String) : X509TrustManager {
  override fun getAcceptedIssuers(): Array<X509Certificate> = emptyArray()

  override fun checkClientTrusted(chain: Array<out X509Certificate>?, authType: String?) {
    throw CertificateException("Client certificates aren't supported")
  }

  override fun checkServerTrusted(chain: Array<out X509Certificate>?, authType: String?) {
    val leaf = chain?.firstOrNull() ?: throw CertificateException("Missing certificate")
    leaf.checkValidity()
    if (!leaf.encoded.toByteString().sha256().hex().startsWith(pin)) throw CertificateException("Unexpected certificate")
  }
}

private fun pinnedClient(pin: String): OkHttpClient {
  val trust = LeafTrust(pin)
  val tls = SSLContext.getInstance("TLS")
  tls.init(null, arrayOf<TrustManager>(trust), null)
  return OkHttpClient.Builder()
    .sslSocketFactory(tls.socketFactory, trust)
    .dispatcher(Dispatcher().apply { maxRequestsPerHost = 12 })
    .proxy(Proxy.NO_PROXY)
    .connectionSpecs(listOf(ConnectionSpec.MODERN_TLS))
    .protocols(listOf(Protocol.HTTP_1_1))
    // Discard idle sockets before the Mac closes them. A reused POST after
    // reading a code or a diff must not depend on replaying a failed write.
    .connectionPool(ConnectionPool(6, 3, TimeUnit.SECONDS))
    .retryOnConnectionFailure(false)
    .followRedirects(false)
    .followSslRedirects(false)
    .connectTimeout(10, TimeUnit.SECONDS)
    .readTimeout(95, TimeUnit.SECONDS)
    .writeTimeout(20, TimeUnit.SECONDS)
    .build()
}

private fun pinError(error: Throwable) =
  error is SSLPeerUnverifiedException || (error is SSLHandshakeException &&
    generateSequence<Throwable>(error) { it.cause }.any { it is CertificateException })

class AdarTransportModule : Module() {
  private var last: Pair<String, String>? = null
  private var client: OkHttpClient? = null
  private val calls = ConcurrentHashMap<String, Call>()
  private val sockets = ConcurrentHashMap<String, WebSocket>()

  private fun stop() {
    sockets.values.forEach { it.cancel() }
    sockets.clear()
    calls.values.forEach { it.cancel() }
    calls.clear()
    client?.connectionPool?.evictAll()
    client = null
    last = null
  }

  private fun post(c: OkHttpClient, id: String, request: Request, promise: Promise) {
    val call = c.newCall(request)
    calls[id] = call
    call.enqueue(object : Callback {
      override fun onFailure(call: Call, e: IOException) {
        calls.remove(id, call)
        promise.reject(if (pinError(e)) "PIN" else "OFFLINE", "Unable to complete request", null)
      }

      override fun onResponse(call: Call, response: Response) {
        try {
          response.use {
            promise.resolve(mapOf("status" to it.code, "body" to readReply(it)))
          }
        } catch (e: WireFailure) {
          promise.reject(e.code, "Unexpected response from the Mac", null)
        } catch (_: IOException) {
          promise.reject("OFFLINE", "Unable to complete request", null)
        } finally {
          calls.remove(id, call)
        }
      }
    })
  }

  private fun closed(id: String, ws: WebSocket, code: Int) {
    if (!sockets.remove(id, ws)) return
    ws.cancel()
    sendEvent("onSocket", mapOf("id" to id, "code" to code))
  }

  private fun open(c: OkHttpClient, id: String, request: Request) {
    // Register the instance before its first callback can race with cancellation.
    synchronized(sockets) {
      sockets[id] = c.newWebSocket(request, object : WebSocketListener() {
        private fun current(ws: WebSocket) = synchronized(sockets) { sockets[id] === ws }

        override fun onMessage(webSocket: WebSocket, text: String) {
          if (!current(webSocket)) return
          if (text.length > frameLimit || text.toByteArray().size > frameLimit) return closed(id, webSocket, 1009)
          sendEvent("onSocket", mapOf("id" to id, "value" to text))
        }

        override fun onMessage(webSocket: WebSocket, bytes: ByteString) {
          if (!current(webSocket)) return
          if (bytes.size > frameLimit) return closed(id, webSocket, 1009)
          sendEvent("onSocket", mapOf("id" to id, "value" to bytes.base64(), "binary" to true))
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
          if (current(webSocket)) closed(id, webSocket, code)
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
          response?.close()
          if (current(webSocket)) closed(id, webSocket, if (pinError(t)) 4012 else 1006)
        }
      })
    }
  }

  override fun definition() = ModuleDefinition {
    Name("AdarTransport")
    Events("onSocket")
    AsyncFunction("start") { id: String, ip: String, pin: String, route: String, token: String, body: String, promise: Promise ->
      if (!validDestination(ip, pin, route, token) || body.toByteArray().size > 6 * 1024 * 1024 ||
        calls.containsKey(id) || sockets.containsKey(id)) {
        promise.reject("INVALID", "Invalid destination or body", null)
        return@AsyncFunction
      }
      val target = ip to pin
      if (target != last) {
        // A probe, a claim and withdrawal may overlap and use different pins.
        // Cache only the latest pool, leaving active calls to their own ids.
        client?.connectionPool?.evictAll()
        client = pinnedClient(pin)
        last = target
      }
      val c = client!!
      val request = Request.Builder().url("https://$ip:43871/v1/$route")
      if (token.isNotEmpty()) request.header("Authorization", "Bearer $token")
      if (route == "events") {
        open(c, id, request.build())
        promise.resolve()
      } else {
        request.header("Accept-Encoding", "identity")
        post(c, id, request.post(JsonPost(route, body)).build(), promise)
      }
    }
    AsyncFunction("cancel") { id: String ->
      calls.remove(id)?.cancel()
      sockets.remove(id)?.cancel()
      Unit
    }
    AsyncFunction("send") { id: String, value: String, binary: Boolean ->
      val ws = sockets[id] ?: throw IOException("Socket closed")
      val size = if (binary) value.length else value.toByteArray().size
      if (size >= 100_000 || ws.queueSize() + size > frameLimit) {
        closed(id, ws, 1009)
        return@AsyncFunction
      }
      val sent = if (binary) value.decodeBase64()?.let { ws.send(it) } == true else ws.send(value)
      if (!sent) closed(id, ws, 1006)
    }
    OnDestroy { stop() }
  }
}
