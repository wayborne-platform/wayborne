package expo.modules.waycanpresence

import android.companion.AssociationInfo
import android.companion.CompanionDeviceManager
import android.companion.CompanionDeviceService
import android.companion.DevicePresenceEvent
import android.os.Build
import androidx.annotation.RequiresApi

/**
 * Bound by the system when an observed association's presence changes, starting the process if it
 * is not running. API 36 delivers onDevicePresenceEvent; API 33 to 35 deliver
 * onDeviceAppeared/onDeviceDisappeared(AssociationInfo), which 36 deprecates. On "appeared" it
 * starts DriveService under the companion exemption from the background foreground-service ban.
 * It never ends a drive on "disappeared": an adapter that took our connection stops advertising.
 */
@RequiresApi(33)
class WakeCompanionService : CompanionDeviceService() {
  override fun onCreate() {
    super.onCreate()
    SpikeLog.i("companion service created sdk=${Build.VERSION.SDK_INT}")
  }

  @RequiresApi(36)
  override fun onDevicePresenceEvent(event: DevicePresenceEvent) {
    SpikeLog.i("presence event=${event.event} association=${event.associationId}")
    when (event.event) {
      DevicePresenceEvent.EVENT_BLE_APPEARED,
      DevicePresenceEvent.EVENT_BT_CONNECTED -> appeared(event.associationId, "event-${event.event}")
      else -> Unit
    }
  }

  @Deprecated("API 36 uses onDevicePresenceEvent")
  override fun onDeviceAppeared(associationInfo: AssociationInfo) {
    SpikeLog.i("onDeviceAppeared association=${associationInfo.id}")
    if (Build.VERSION.SDK_INT < 36) appeared(associationInfo.id, "appeared-legacy")
  }

  @Deprecated("API 36 uses onDevicePresenceEvent")
  override fun onDeviceDisappeared(associationInfo: AssociationInfo) {
    SpikeLog.i("onDeviceDisappeared association=${associationInfo.id}")
  }

  override fun onDestroy() {
    SpikeLog.i("companion service destroyed (unbound)")
    super.onDestroy()
  }

  private fun appeared(associationId: Int, reason: String) {
    val manager = getSystemService(CompanionDeviceManager::class.java)
    val address = manager.myAssociations.firstOrNull { it.id == associationId }
      ?.deviceMacAddress?.toString()?.uppercase()
    SpikeLog.i("appeared association=$associationId address=$address reason=$reason")
    DriveService.start(this, address, reason)
  }
}
