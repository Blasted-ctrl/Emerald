package expo.modules.emeraldstylus

import android.app.Activity
import android.view.MotionEvent
import android.view.Window
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reports when the stylus side button is held (or the eraser end of a pen is
 * used) so the handwriting surface can switch to the eraser.
 *
 * Samsung devices deliver S Pen touches made while the side button is held
 * with their own action codes (211 down, 212 up, 213 move, 214 cancel), which
 * React Native does not recognise and silently drops. This module watches the
 * window's touch stream, rewrites those actions to the standard ones so the
 * touch reaches the app, and tells JavaScript whenever the button state
 * changes. Hover events are watched too, so pressing the button while the pen
 * hovers is known before the pen touches the screen.
 */
class EmeraldStylusModule : Module() {
  @Volatile private var pressed = false

  override fun definition() = ModuleDefinition {
    Name("EmeraldStylus")

    Events("onButtonChange")

    AsyncFunction("enable") {
      appContext.currentActivity?.let { install(it) }
      Unit
    }.runOnQueue(Queues.MAIN)

    Function("isPressed") { pressed }

    OnActivityEntersForeground {
      appContext.currentActivity?.let { activity -> activity.runOnUiThread { install(activity) } }
    }
  }

  private fun install(activity: Activity) {
    val window = activity.window ?: return
    val current = window.callback ?: return
    if (current is StylusWindowCallback) return
    window.callback = StylusWindowCallback(current, ::onStylusEvent)
  }

  private fun onStylusEvent(held: Boolean) {
    if (held == pressed) return
    pressed = held
    sendEvent("onButtonChange", mapOf("pressed" to held))
  }
}

private const val SAMSUNG_PEN_DOWN = 211
private const val SAMSUNG_PEN_UP = 212
private const val SAMSUNG_PEN_MOVE = 213
private const val SAMSUNG_PEN_CANCEL = 214
private const val STYLUS_BUTTONS = MotionEvent.BUTTON_STYLUS_PRIMARY or MotionEvent.BUTTON_STYLUS_SECONDARY

private fun isPen(event: MotionEvent): Boolean {
  if (event.pointerCount == 0) return false
  val tool = event.getToolType(0)
  return tool == MotionEvent.TOOL_TYPE_STYLUS || tool == MotionEvent.TOOL_TYPE_ERASER
}

private class StylusWindowCallback(
  private val base: Window.Callback,
  private val report: (Boolean) -> Unit,
) : Window.Callback by base {

  override fun dispatchTouchEvent(event: MotionEvent): Boolean {
    val masked = event.actionMasked
    val samsung = masked in SAMSUNG_PEN_DOWN..SAMSUNG_PEN_CANCEL
    if (samsung || isPen(event)) {
      val held = samsung ||
        (event.buttonState and STYLUS_BUTTONS) != 0 ||
        event.getToolType(0) == MotionEvent.TOOL_TYPE_ERASER
      report(held)
    }
    if (!samsung) return base.dispatchTouchEvent(event)

    val standard = when (masked) {
      SAMSUNG_PEN_DOWN -> MotionEvent.ACTION_DOWN
      SAMSUNG_PEN_UP -> MotionEvent.ACTION_UP
      SAMSUNG_PEN_MOVE -> MotionEvent.ACTION_MOVE
      else -> MotionEvent.ACTION_CANCEL
    }
    val copy = MotionEvent.obtain(event)
    copy.action = (event.action and MotionEvent.ACTION_MASK.inv()) or standard
    return try {
      base.dispatchTouchEvent(copy)
    } finally {
      copy.recycle()
    }
  }

  override fun dispatchGenericMotionEvent(event: MotionEvent): Boolean {
    val masked = event.actionMasked
    if (isPen(event) && (masked == MotionEvent.ACTION_HOVER_ENTER || masked == MotionEvent.ACTION_HOVER_MOVE)) {
      report((event.buttonState and STYLUS_BUTTONS) != 0 || event.getToolType(0) == MotionEvent.TOOL_TYPE_ERASER)
    }
    return base.dispatchGenericMotionEvent(event)
  }
}
