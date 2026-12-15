package expo.modules.waycanpresence

import android.bluetooth.le.ScanFilter
import android.companion.AssociationInfo
import android.companion.AssociationRequest
import android.companion.BluetoothLeDeviceFilter
import android.companion.CompanionDeviceManager
import android.companion.ObservingDevicePresenceRequest
import android.content.Context
import android.content.IntentSender
import android.content.pm.PackageManager
import android.os.Build
import android.os.ParcelUuid
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/** The WayCAN's GATT service, the same one bleCentral.ts scans for. */
private const val WAYCAN_SERVICE = "0000FEE0-0000-1000-8000-00805F9B34FB"

/**
 * JS calls for the spike: associate a WayCAN through the system companion chooser, list
 * associations, start and stop presence observation, and start the drive service by hand.
 * Everything needs API 33 (the Executor form of associate and AssociationInfo.deviceMacAddress).
 */
class WaycanPresenceModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private fun manager() = context.getSystemService(CompanionDeviceManager::class.java)

  private fun describe(info: AssociationInfo) = mapOf(
    "id" to info.id,
    "address" to info.deviceMacAddress?.toString()?.uppercase(),
    "name" to info.displayName?.toString(),
  )

  override fun definition() = ModuleDefinition {
    Name("WaycanPresence")

    Function("supported") {
      Build.VERSION.SDK_INT >= 33 &&
        context.packageManager.hasSystemFeature(PackageManager.FEATURE_COMPANION_DEVICE_SETUP)
    }

    Function("associations") { manager().myAssociations.map(::describe) }

    // Shows the system chooser filtered to devices advertising FEE0. Resolves with the new association.
    AsyncFunction("associate") { promise: Promise ->
      val activity = appContext.currentActivity
      if (activity == null) {
        promise.reject("E_NO_ACTIVITY", "Associate needs the app on screen.", null)
        return@AsyncFunction
      }
      val filter = BluetoothLeDeviceFilter.Builder()
        .setScanFilter(ScanFilter.Builder().setServiceUuid(ParcelUuid.fromString(WAYCAN_SERVICE)).build())
        .build()
      val request = AssociationRequest.Builder().addDeviceFilter(filter).setSingleDevice(false).build()
      var settled = false
      SpikeLog.i("associate requested")
      manager().associate(request, activity.mainExecutor, object : CompanionDeviceManager.Callback() {
        override fun onAssociationPending(intentSender: IntentSender) {
          SpikeLog.i("association pending, showing chooser")
          activity.startIntentSenderForResult(intentSender, 7341, null, 0, 0, 0)
        }

        override fun onAssociationCreated(associationInfo: AssociationInfo) {
          SpikeLog.i("association created ${describe(associationInfo)}")
          if (settled) return
          settled = true
          promise.resolve(describe(associationInfo))
        }

        override fun onFailure(error: CharSequence?) {
          SpikeLog.e("association failed: $error")
          if (settled) return
          settled = true
          promise.reject("E_ASSOCIATE", error?.toString() ?: "Association failed.", null)
        }
      })
    }.runOnQueue(Queues.MAIN)

    // API 36 observes by association id; 33 to 35 by address (deprecated in 36).
    Function("observe") { associationId: Int ->
      if (Build.VERSION.SDK_INT >= 36) {
        manager().startObservingDevicePresence(
          ObservingDevicePresenceRequest.Builder().setAssociationId(associationId).build(),
        )
      } else {
        val address = manager().myAssociations.first { it.id == associationId }.deviceMacAddress.toString()
        @Suppress("DEPRECATION")
        manager().startObservingDevicePresence(address)
      }
      SpikeLog.i("observing association=$associationId")
    }

    Function("stopObserving") { associationId: Int ->
      if (Build.VERSION.SDK_INT >= 36) {
        manager().stopObservingDevicePresence(
          ObservingDevicePresenceRequest.Builder().setAssociationId(associationId).build(),
        )
      } else {
        val address = manager().myAssociations.first { it.id == associationId }.deviceMacAddress.toString()
        @Suppress("DEPRECATION")
        manager().stopObservingDevicePresence(address)
      }
      SpikeLog.i("stopped observing association=$associationId")
    }

    Function("disassociate") { associationId: Int -> manager().disassociate(associationId) }

    // Runs the same service the wake runs, from the open app, to test the JS half alone.
    Function("startDriveService") { address: String? -> DriveService.start(context, address, "manual") }
  }
}
