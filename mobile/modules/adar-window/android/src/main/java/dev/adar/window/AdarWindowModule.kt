package dev.adar.window

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.os.Build
import android.view.KeyEvent
import android.view.WindowManager
import android.webkit.WebView
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.window.layout.FoldingFeature
import androidx.window.layout.WindowInfoTracker
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import java.util.WeakHashMap

class AdarWindowModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("AdarWindow")
    View(AdarWindowView::class) {
      Events("onDivision", "onShortcut", "onRail", "onObscured")
      Prop("sheet") { view: AdarWindowView, sheet: Boolean -> view.sheet = sheet }
      Prop("shortcuts") { view: AdarWindowView, enabled: Boolean -> view.shortcuts = enabled }
      Prop("terminalInput") { view: AdarWindowView, active: Boolean -> view.terminalInput = active }
      AsyncFunction("showTerminalKeyboard") { view: AdarWindowView -> view.showTerminalKeyboard() }
    }
  }
}

// Expo creates the view via its public (Context, AppContext) constructor.
class AdarWindowView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onDivision by EventDispatcher()
  private val onShortcut by EventDispatcher()
  private val onObscured by EventDispatcher()
  private var observer: Job? = null
  var sheet = false
  var shortcuts = false
  var terminalInput = false

  // Back can hide the IME without blurring the textarea. Focusing it
  // again in JavaScript then does nothing. Only show the IME for a
  // focused terminal, never restore its focus or transfer it to a sheet.
  fun showTerminalKeyboard() {
    val target = findFocus() as? WebView ?: return
    val window = appContext.currentActivity?.window ?: return
    if (sheet || covered || !isShown || !hasWindowFocus() || !terminalInput || window.currentFocus !== target) return
    WindowCompat.getInsetsController(window, target).show(WindowInsetsCompat.Type.ime())
  }

  // Overview can keep an activity running and draw its live surface even
  // when screenshots for recents are disabled. Mask it at draw time, without
  // waiting for JS, unmounting a WebView or clearing an unfinished edit.
  // RN Modal is a separate Android window. Moving focus to our own sheet
  // should preserve the content behind it and the active terminal lease.
  private companion object {
    val windows = WeakHashMap<AdarWindowView, Boolean>()
  }
  private var covered = false
  private val releaseControl = Runnable {
    if (covered && isAttachedToWindow && !sheet) onObscured(mapOf("hidden" to true))
  }

  private fun updateCover() {
    val group = windows.keys.filter { it.appContext === appContext }
    val hidden = group.none { windows[it] == true }
    for (view in group) {
      if (view.covered == hidden) continue
      view.covered = hidden
      view.importantForAccessibility = if (hidden) IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS else IMPORTANT_FOR_ACCESSIBILITY_AUTO
      view.invalidate()
      view.removeCallbacks(view.releaseControl)
      // The main window loses focus just before a sheet takes it.
      if (hidden && !view.sheet) view.postDelayed(view.releaseControl, 100)
    }
  }

  override fun dispatchDraw(canvas: Canvas) {
    if (covered) canvas.drawColor(Color.rgb(12, 12, 12))
    else super.dispatchDraw(canvas)
  }

  override fun onWindowFocusChanged(hasWindowFocus: Boolean) {
    super.onWindowFocusChanged(hasWindowFocus)
    if (!isAttachedToWindow) return
    windows[this] = hasWindowFocus
    updateCover()
  }

  private fun command(e: KeyEvent): String? {
    if (!shortcuts || e.isMetaPressed || e.isFunctionPressed || e.isSymPressed) return null
    if (e.hasNoModifiers() && e.keyCode == KeyEvent.KEYCODE_F6) return "next"
    // Right Alt is AltGr on layouts such as Spanish. Keep @, # and | as text.
    if (e.metaState and KeyEvent.META_ALT_RIGHT_ON != 0) return null
    if (e.hasModifiers(KeyEvent.META_ALT_ON)) return when (e.keyCode) {
      KeyEvent.KEYCODE_1 -> "terminal"
      KeyEvent.KEYCODE_2 -> "graph"
      KeyEvent.KEYCODE_3 -> "files"
      KeyEvent.KEYCODE_4 -> "agents"
      else -> null
    }
    // Never consume a shell's control characters, even when a shortcut matches.
    if (terminalInput) return null
    if (e.hasModifiers(KeyEvent.META_CTRL_ON or KeyEvent.META_SHIFT_ON)) return when (e.keyCode) {
      KeyEvent.KEYCODE_J -> "waiting"
      KeyEvent.KEYCODE_D -> "split"
      else -> null
    }
    if (!e.hasModifiers(KeyEvent.META_CTRL_ON)) return null
    return when (e.keyCode) {
      KeyEvent.KEYCODE_P -> "palette"
      KeyEvent.KEYCODE_F -> "find"
      KeyEvent.KEYCODE_PERIOD -> "focus"
      else -> null
    }
  }

  private fun shortcut(event: KeyEvent): Boolean {
    val action = command(event) ?: return false
    if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
      onShortcut(mapOf("command" to action))
    }
    return true
  }

  override fun dispatchKeyEvent(event: KeyEvent) = shortcut(event) || super.dispatchKeyEvent(event)
  private val fallback = ViewCompat.OnUnhandledKeyEventListenerCompat { _, event -> shortcut(event) }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    windows[this] = hasWindowFocus()
    updateCover()
    if (sheet) return
    ViewCompat.addOnUnhandledKeyEventListener(this, fallback)
    val activity = appContext.currentActivity ?: return
    // Hide the task preview without detecting screenshots or reading photos.
    // Older Android versions only provide a flag for the whole window.
    if (Build.VERSION.SDK_INT >= 33) activity.setRecentsScreenshotEnabled(false)
    else activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    observer = CoroutineScope(Dispatchers.Main.immediate).launch {
      WindowInfoTracker.getOrCreate(activity).windowLayoutInfo(activity).collect { layout ->
        val fold = layout.displayFeatures.filterIsInstance<FoldingFeature>().firstOrNull {
          it.isSeparating || it.state == FoldingFeature.State.HALF_OPENED ||
            it.occlusionType == FoldingFeature.OcclusionType.FULL
        }
        if (fold == null) {
          onDivision(mapOf("axis" to "none"))
        } else {
          val origin = IntArray(2)
          getLocationInWindow(origin)
          val density = resources.displayMetrics.density
          val rect = fold.bounds
          onDivision(mapOf(
            "axis" to if (fold.orientation == FoldingFeature.Orientation.VERTICAL) "vertical" else "horizontal",
            "x" to (rect.left - origin[0]) / density, "y" to (rect.top - origin[1]) / density,
            "width" to rect.width() / density, "height" to rect.height() / density
          ))
        }
      }
    }
  }

  override fun onDetachedFromWindow() {
    removeCallbacks(releaseControl)
    windows.remove(this)
    updateCover()
    observer?.cancel()
    observer = null
    ViewCompat.removeOnUnhandledKeyEventListener(this, fallback)
    super.onDetachedFromWindow()
  }
}
