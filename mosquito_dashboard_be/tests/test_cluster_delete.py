"""DELETE /devices/clusters/{id}: super admin only, refuses while devices remain,
keeps notifications (cluster link cleared) and unassigns members/admins."""

import pytest

from app.authentication.enums import UserRole
from app.core.database import get_db
from app.audit.models import AuditAction, AuditLog
from app.authentication.models import ResearcherRequest
from app.device.models import DeviceCluster, cluster_admins_table as cluster_admins
from app.notification.models import Notification


@pytest.fixture
def app(db_session):
    from fastapi import FastAPI
    from app.device.routes import router as device_router

    application = FastAPI()
    application.include_router(device_router, prefix="/devices")
    application.dependency_overrides[get_db] = lambda: db_session
    return application


def test_refuses_while_devices_remain(client, login_as, make_user, make_cluster, make_device, db_session):
    cluster = make_cluster()
    make_device(cluster)
    login_as(make_user(role=UserRole.SUPER_ADMIN))
    res = client.delete(f"/devices/clusters/{cluster.id}")
    assert res.status_code == 409 and "1 device" in res.json()["detail"]
    assert db_session.get(DeviceCluster, cluster.id) is not None


def test_deletes_empty_cluster_keeping_people_and_notifications(client, login_as, make_user, make_cluster,
                                                                 make_notification, db_session):
    cluster = make_cluster(name="Doomed")
    member = make_user(cluster_id=cluster.id)
    admin = make_user(role=UserRole.ADMIN, cluster_id=cluster.id)
    cluster.cluster_admins.append(admin)
    request = ResearcherRequest(user_id=make_user().id, cluster_id=cluster.id)
    db_session.add(request)
    db_session.commit()
    note = make_notification(member, cluster_id=cluster.id)
    login_as(make_user(role=UserRole.SUPER_ADMIN))
    assert client.delete(f"/devices/clusters/{cluster.id}").status_code == 204
    db_session.expire_all()
    assert db_session.get(DeviceCluster, cluster.id) is None
    assert member.cluster_id is None and admin.cluster_id is None
    assert db_session.execute(cluster_admins.select()).all() == []
    assert db_session.get(ResearcherRequest, request.id).cluster_id is None
    assert db_session.get(Notification, note.id).cluster_id is None
    log = db_session.query(AuditLog).filter_by(action=AuditAction.CLUSTER_DELETED).one()
    assert log.detail == {"name": "Doomed"}


@pytest.mark.parametrize("role", [UserRole.ADMIN, UserRole.USER])
def test_only_super_admin(client, login_as, make_user, make_cluster, db_session, role):
    cluster = make_cluster()
    login_as(make_user(role=role, cluster_id=cluster.id))
    assert client.delete(f"/devices/clusters/{cluster.id}").status_code == 403
    assert db_session.get(DeviceCluster, cluster.id) is not None
