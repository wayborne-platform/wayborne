"""Spike: a fake WayCAN on the Android emulator's virtual Bluetooth (netsim), through Bumble.

It advertises the name "WayCAN" and the 16-bit service FEE0, and serves FEE1 (write + notify),
the one characteristic src/features/adapter/bleCentral.ts uses. Any write gets an ELM327-style
reply ending in ">" as a notification.

Presence is a file: while CONTROL_FILE exists it advertises, otherwise it stops. So
`touch /tmp/spike-bumble/present` puts it on air and `rm` takes it off.

    python -I spike/waycan_peripheral.py android-netsim:instance=7,name=waycan
"""

import asyncio
import logging
import os
import sys
import time

from bumble.core import AdvertisingData, UUID
from bumble.device import Device
from bumble.gatt import Characteristic, CharacteristicValue, Service
from bumble.hci import Address
from bumble.transport import open_transport

CONTROL_FILE = os.environ.get("WAYCAN_CONTROL", "/tmp/spike-bumble/present")
NAME = "WayCAN"


def stamp(text: str) -> None:
    print(f"[peripheral] wall={int(time.time() * 1000)} {text}", flush=True)


async def main(transport_name: str) -> None:
    async with await open_transport(transport_name) as (source, sink):
        device = Device.with_hci(NAME, Address("F0:F1:F2:F3:F4:F5"), source, sink)
        characteristic: Characteristic

        def on_write(connection, value: bytes) -> None:
            stamp(f"write {value!r}")
            reply = b"ELM327 v1.5\r\r>" if value.strip().upper() == b"ATI" else b"OK\r\r>"
            asyncio.get_running_loop().create_task(device.notify_subscribers(characteristic, reply))

        characteristic = Characteristic(
            UUID("FEE1"),
            Characteristic.Properties.WRITE
            | Characteristic.Properties.WRITE_WITHOUT_RESPONSE
            | Characteristic.Properties.NOTIFY,
            Characteristic.WRITEABLE,
            CharacteristicValue(write=on_write),
        )
        device.add_service(Service(UUID("FEE0"), [characteristic]))
        device.on("connection", lambda connection: stamp(f"connected {connection.peer_address}"))
        device.on("disconnection", lambda reason: stamp(f"disconnected reason={reason}"))
        await device.power_on()
        stamp(f"powered on as {device.public_address} / {device.random_address}")

        advertising = bytes(
            AdvertisingData(
                [
                    (AdvertisingData.FLAGS, bytes([0x06])),
                    (AdvertisingData.COMPLETE_LOCAL_NAME, NAME.encode()),
                    (AdvertisingData.COMPLETE_LIST_OF_16_BIT_SERVICE_CLASS_UUIDS, bytes(UUID("FEE0"))),
                ]
            )
        )
        on_air = False
        while True:
            want = os.path.exists(CONTROL_FILE)
            if want and not on_air:
                await device.start_advertising(advertising_data=advertising, auto_restart=True)
                stamp("advertising ON")
                on_air = True
            elif not want and on_air:
                await device.stop_advertising()
                for connection in list(device.connections.values()):
                    await connection.disconnect()
                stamp("advertising OFF")
                on_air = False
            await asyncio.sleep(0.2)


if __name__ == "__main__":
    logging.basicConfig(level=os.environ.get("BUMBLE_LOGLEVEL", "WARNING").upper())
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "android-netsim"))
