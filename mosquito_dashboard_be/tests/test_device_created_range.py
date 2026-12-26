"""filter_devices: created_after (inclusive) / created_before (exclusive)."""
from datetime import datetime

from app.device.repository.device_repository import DeviceRepository


def test_created_range(db_session, make_cluster, make_device):
    c = make_cluster()
    old, mid, new = make_device(c), make_device(c), make_device(c)
    old.created_at = datetime(2026, 1, 1)
    mid.created_at = datetime(2026, 6, 1)
    new.created_at = datetime(2026, 12, 1)
    db_session.commit()

    repo = DeviceRepository(db_session)
    ids = lambda **kw: {d.id for d in repo.filter_devices(**kw)} & {old.id, mid.id, new.id}  # noqa: E731
    assert ids(created_before=datetime(2026, 6, 1)) == {old.id}
    assert ids(created_after=datetime(2026, 6, 1)) == {mid.id, new.id}
    assert ids(created_after=datetime(2026, 2, 1), created_before=datetime(2026, 12, 1)) == {mid.id}
