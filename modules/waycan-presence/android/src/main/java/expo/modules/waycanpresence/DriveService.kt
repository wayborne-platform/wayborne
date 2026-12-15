package expo.modules.waycanpresence

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.Bundle
import com.facebook.react.HeadlessJsTaskService
import com.facebook.react.bridge.Arguments
import com.facebook.react.jstasks.HeadlessJsTaskConfig

/**
 * Our foreground service of type connectedDevice. It shows the drive notification, then runs the
 * "WaycanWake" headless JS task with no timeout. React Native's base class stops the service when
 * every task it started has finished, so the JS task decides how long the process stays up.
 */
class DriveService : HeadlessJsTaskService() {
  override fun onCreate() {
    super.onCreate()
    SpikeLog.i("drive service created")
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    SpikeLog.i("drive service start reason=${intent?.getStringExtra("reason")} startId=$startId")
    try {
      val notification = buildNotification()
      if (Build.VERSION.SDK_INT >= 29)
        startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
      else startForeground(NOTIFICATION_ID, notification)
      SpikeLog.i("startForeground ok")
    } catch (error: Exception) {
      // ForegroundServiceStartNotAllowedException (no exemption) or SecurityException (no Bluetooth permission).
      SpikeLog.e("startForeground refused: ${error.javaClass.simpleName}: ${error.message}", error)
      stopSelf()
      return START_NOT_STICKY
    }
    return super.onStartCommand(intent, flags, startId)
  }

  override fun getTaskConfig(intent: Intent?): HeadlessJsTaskConfig {
    val extras = intent?.extras ?: Bundle()
    SpikeLog.i("headless task config")
    // timeout 0: no limit. Allowed in foreground, so an open app also gets the task.
    return HeadlessJsTaskConfig(TASK, Arguments.fromBundle(extras), 0, true)
  }

  override fun onHeadlessJsTaskStart(taskId: Int) {
    SpikeLog.i("headless task started id=$taskId")
    super.onHeadlessJsTaskStart(taskId)
  }

  override fun onHeadlessJsTaskFinish(taskId: Int) {
    SpikeLog.i("headless task finished id=$taskId")
    super.onHeadlessJsTaskFinish(taskId)
  }

  override fun onDestroy() {
    SpikeLog.i("drive service destroyed")
    super.onDestroy()
  }

  private fun buildNotification(): Notification {
    val manager = getSystemService(NotificationManager::class.java)
    if (Build.VERSION.SDK_INT >= 26)
      manager.createNotificationChannel(
        NotificationChannel(CHANNEL, "Drive recording", NotificationManager.IMPORTANCE_LOW),
      )
    val builder =
      if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL)
      else @Suppress("DEPRECATION") Notification.Builder(this)
    return builder
      .setContentTitle("Wayborne")
      .setContentText("Your WayCAN is nearby. Getting ready to record.")
      .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
      .setOngoing(true)
      .build()
  }

  companion object {
    private const val TASK = "WaycanWake"
    private const val CHANNEL = "drive"
    private const val NOTIFICATION_ID = 4107

    /** Starts the service. `callbackAtMs` lets JS measure callback-to-JS delay. */
    fun start(context: Context, address: String?, reason: String) {
      val intent = Intent(context, DriveService::class.java)
        .putExtra("address", address)
        .putExtra("reason", reason)
        .putExtra("callbackAtMs", System.currentTimeMillis().toDouble())
      try {
        if (Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
        SpikeLog.i("startForegroundService ok")
      } catch (error: Exception) {
        SpikeLog.e("startForegroundService refused: ${error.javaClass.simpleName}: ${error.message}", error)
      }
    }
  }
}
