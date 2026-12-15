package expo.modules.waycanpresence

import android.os.Process
import android.os.SystemClock
import android.util.Log

/**
 * One logcat tag for every native step of the wake, so `adb logcat -s WaycanWake:* ReactNativeJS:*`
 * shows the order. Each line carries wall time (to line up with JS) and uptime (survives clock changes).
 */
internal object SpikeLog {
  private const val TAG = "WaycanWake"

  fun i(message: String) {
    Log.i(TAG, "wall=${System.currentTimeMillis()} up=${SystemClock.elapsedRealtime()} pid=${Process.myPid()} $message")
  }

  fun e(message: String, error: Throwable? = null) {
    Log.e(TAG, "wall=${System.currentTimeMillis()} up=${SystemClock.elapsedRealtime()} pid=${Process.myPid()} $message", error)
  }
}
