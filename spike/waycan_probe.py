"""Spike: a Bumble central that checks the fake WayCAN end to end on netsim, with no phone.
Connects, finds FEE0/FEE1, subscribes, writes ATI, prints the notified reply.

    python -I spike/waycan_probe.py android-netsim:instance=7,name=probe
"""

import asyncio
import sys
import time

from bumble.core import UUID
from bumble.device import Device, Peer
from bumble.hci import Address
from bumble.transport import open_transport


async def main(transport_name: str) -> None:
    async with await open_transport(transport_name) as (source, sink):
        device = Device.with_hci("probe", Address("E0:E1:E2:E3:E4:E5"), source, sink)
        await device.power_on()
        started = time.monotonic()
        connection = await device.connect(Address("F0:F1:F2:F3:F4:F5"), timeout=15)
        print(f"connected in {time.monotonic() - started:.2f}s", flush=True)
        peer = Peer(connection)
        await peer.discover_services([UUID("FEE0")])
        service = next(s for s in peer.services if s.uuid == UUID("FEE0"))
        await service.discover_characteristics()
        print(f"characteristics {[str(c.uuid) for c in service.characteristics]}", flush=True)
        characteristic = next(c for c in service.characteristics if c.uuid == UUID("FEE1"))
        reply = asyncio.get_running_loop().create_future()
        await peer.subscribe(characteristic, lambda value: reply.done() or reply.set_result(bytes(value)))
        await peer.write_value(characteristic, b"ATI\r", with_response=True)
        print(f"reply {await asyncio.wait_for(reply, 5)!r}", flush=True)
        await connection.disconnect()


asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "android-netsim"))
