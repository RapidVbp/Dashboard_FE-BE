"""/feedback — submit (validation, guests), triage scoping, status rules,
the public change log (no identity / raw message), user deletion keeps the
log entry, audit rows and notifications."""
from contextlib import contextmanager
from datetime import datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.api_access import auth as api_auth
from app.audit.models import AuditAction, AuditLog
from app.authentication.enums import UserRole
from app.authentication.models import User
from app.authentication.schema import UserResponse
from app.core.database import get_db
from app.device.models import DeviceCluster
from app.feedback.models import Feedback
from app.notification.enums import NotificationType
from app.notification.models import Notification
from utils.protected_route import get_current_user, get_current_user_or_guest


@pytest.fixture
def app(db_session):
    from app.feedback.routes import router

    application = FastAPI()
    application.include_router(router, prefix="/feedback")
    application.dependency_overrides[get_db] = lambda: db_session
    return application


@pytest.fixture
def client(app):
    return TestClient(app, raise_server_exceptions=False)


@pytest.fixture(autouse=True)
def _reset_rate_limit():
    api_auth._windows.clear()
    yield
    api_auth._windows.clear()


@pytest.fixture
def as_user(app):
    def _as(user):
        response_user = UserResponse.model_validate(user)
        app.dependency_overrides[get_current_user] = lambda: response_user
        app.dependency_overrides[get_current_user_or_guest] = lambda: response_user
    return _as


@pytest.fixture
def world(make_cluster, make_user):
    c1, c2 = make_cluster(), make_cluster()
    return {
        "c1": c1,
        "user": make_user(cluster_id=c1.id, first_name="Ama", last_name="Owusu"),
        "other": make_user(cluster_id=c2.id),
        "admin": make_user(role=UserRole.ADMIN, cluster_id=c1.id),
        "admin2": make_user(role=UserRole.ADMIN, cluster_id=c2.id),
        "super": make_user(role=UserRole.SUPER_ADMIN),
    }


@contextmanager
def _fk_enforced(session):
    """SQLite ignores FKs unless asked; Postgres always enforces them."""
    sqlite = session.get_bind().dialect.name == "sqlite"
    if sqlite:
        session.execute(text("PRAGMA foreign_keys=ON"))
    try:
        yield
    finally:
        if sqlite:
            session.execute(text("PRAGMA foreign_keys=OFF"))


def _send(client, as_user, user, **body):
    as_user(user)
    payload = {"type": "PROBLEM", "message": "The map does not load on my phone.", "page": "/map"}
    payload.update(body)
    return client.post("/feedback", json=payload)


# ── Submit ───────────────────────────────────────────────────────────────────

def test_submit_stores_sender_cluster_and_page(client, as_user, world, db_session):
    r = _send(client, as_user, world["user"], message="  The map does not load.  ")
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["status"] == "NEW" and body["message"] == "The map does not load."
    row = db_session.get(Feedback, body["id"])
    assert row.sender_user_id == world["user"].id
    assert row.cluster_id == world["c1"].id
    assert row.page == "/map"


@pytest.mark.parametrize("override", [
    {"message": "hey"},                 # too short
    {"message": "      "},             # whitespace only after trim
    {"message": "x" * 2001},            # too long
    {"type": "PRAISE"},                 # unknown type
    {"page": "/" + "p" * 300},          # page too long
    {"page": "call me on 024 555 0101"},  # not a path
    {"page": "/map <script>"},          # characters outside a route
])
def test_submit_validation(client, as_user, world, override):
    assert _send(client, as_user, world["user"], **override).status_code == 422


def test_blank_page_is_dropped(client, as_user, world):
    assert _send(client, as_user, world["user"], page="   ").json()["page"] is None


def test_guest_and_anonymous_rejected(client, app):
    payload = {"type": "OTHER", "message": "hello there"}
    assert client.post("/feedback", json=payload).status_code == 401  # no token
    guest = UserResponse.model_validate({
        "id": 0, "email": "guest@example.com", "first_name": "Guest", "last_name": "Guest",
        "role": UserRole.GUEST, "is_active": True, "approval_status": "APPROVED",
        "created_at": datetime.utcnow(), "updated_at": datetime.utcnow(),
    })
    app.dependency_overrides[get_current_user] = lambda: guest
    assert client.post("/feedback", json=payload).status_code == 403


def test_submit_rate_limited(client, as_user, world):
    codes = [_send(client, as_user, world["user"]).status_code for _ in range(6)]
    assert codes[:5] == [201] * 5 and codes[5] == 429


def test_submit_notifies_super_and_own_cluster_admins(client, as_user, world, db_session):
    _send(client, as_user, world["user"])
    recipients = {n.user_id for n in db_session.query(Notification)
                  .filter(Notification.notification_type == NotificationType.FEEDBACK_SUBMITTED)}
    assert recipients == {world["super"].id, world["admin"].id}
    note = db_session.query(Notification).first()
    assert "map does not load" not in note.body  # raw message stays out of push/email


# ── Lists and scoping ────────────────────────────────────────────────────────

def test_list_scoping(client, as_user, world):
    _send(client, as_user, world["user"])
    _send(client, as_user, world["other"])
    _send(client, as_user, world["super"])  # no cluster → super admin only

    as_user(world["super"])
    assert client.get("/feedback").json()["total"] == 3
    as_user(world["admin"])
    items = client.get("/feedback").json()["items"]
    assert [i["sender_user_id"] for i in items] == [world["user"].id]
    assert items[0]["sender_name"] == "Ama Owusu"
    as_user(world["user"])
    assert client.get("/feedback").status_code == 403
    mine = client.get("/feedback/mine").json()
    assert len(mine) == 1 and "sender_email" not in mine[0]


def test_list_filters(client, as_user, world):
    _send(client, as_user, world["user"], type="PROBLEM")
    fid = _send(client, as_user, world["user"], type="QUESTION").json()["id"]
    as_user(world["super"])
    client.patch(f"/feedback/{fid}", json={"status": "ACKNOWLEDGED"})
    assert client.get("/feedback?type=QUESTION").json()["total"] == 1
    assert client.get("/feedback?status=NEW").json()["total"] == 1
    assert client.get("/feedback?status=BOGUS").status_code == 422


# ── Status changes ───────────────────────────────────────────────────────────

def test_changed_requires_note(client, as_user, world):
    fid = _send(client, as_user, world["user"]).json()["id"]
    as_user(world["admin"])
    assert client.patch(f"/feedback/{fid}", json={"status": "CHANGED"}).status_code == 422
    assert client.patch(f"/feedback/{fid}", json={"status": "CHANGED", "change_note": "  ok "}).status_code == 422
    assert client.patch(f"/feedback/{fid}", json={"status": "NEW"}).status_code == 422
    r = client.patch(f"/feedback/{fid}", json={"status": "CHANGED", "change_note": "Map loads on phones now.",
                                               "change_version": "v2.3"})
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "CHANGED" and r.json()["changed_at"]


def test_out_of_scope_update_is_404(client, as_user, world):
    fid = _send(client, as_user, world["user"]).json()["id"]
    as_user(world["admin2"])
    assert client.patch(f"/feedback/{fid}", json={"status": "ACKNOWLEDGED"}).status_code == 404
    as_user(world["user"])
    assert client.patch(f"/feedback/{fid}", json={"status": "ACKNOWLEDGED"}).status_code == 403


def test_status_change_audited_and_sender_notified(client, as_user, world, db_session):
    fid = _send(client, as_user, world["user"]).json()["id"]
    as_user(world["admin"])
    client.patch(f"/feedback/{fid}", json={"status": "ACKNOWLEDGED"})
    client.patch(f"/feedback/{fid}", json={"status": "WONT_CHANGE"})
    rows = db_session.query(AuditLog).filter(AuditLog.action == AuditAction.FEEDBACK_STATUS_CHANGED).all()
    assert [r.detail for r in rows] == [{"before": "NEW", "after": "ACKNOWLEDGED"},
                                        {"before": "ACKNOWLEDGED", "after": "WONT_CHANGE"}]
    assert rows[0].actor_user_id == world["admin"].id and rows[0].target_id == str(fid)
    sent = db_session.query(Notification).filter(
        Notification.notification_type == NotificationType.FEEDBACK_UPDATED).all()
    assert [n.user_id for n in sent] == [world["user"].id]  # not for ACKNOWLEDGED


# ── Change log ───────────────────────────────────────────────────────────────

def test_changelog_public_fields_only_changed(client, as_user, world):
    a = _send(client, as_user, world["user"], type="SUGGESTION").json()["id"]
    b = _send(client, as_user, world["other"]).json()["id"]
    _send(client, as_user, world["user"])
    as_user(world["super"])
    client.patch(f"/feedback/{a}", json={"status": "CHANGED", "change_note": "Added a CSV export."})
    client.patch(f"/feedback/{b}", json={"status": "CHANGED", "change_note": "Fixed map on phones."})

    as_user(world["other"])
    data = client.get("/feedback/changelog").json()
    assert data["total"] == 2
    assert [i["change_note"] for i in data["items"]] == ["Fixed map on phones.", "Added a CSV export."]
    assert set(data["items"][0]) == {"type", "change_note", "change_version", "changed_at"}

    # Reopened → leaves the log.
    as_user(world["super"])
    client.patch(f"/feedback/{b}", json={"status": "ACKNOWLEDGED"})
    as_user(world["other"])
    assert client.get("/feedback/changelog").json()["total"] == 1


def test_deleting_sender_keeps_changelog_entry(client, as_user, world, db_session):
    fid = _send(client, as_user, world["user"]).json()["id"]
    row = db_session.get(Feedback, fid)
    row.status, row.change_note, row.changed_at = "CHANGED", "Fixed it.", datetime.utcnow()
    db_session.commit()

    with _fk_enforced(db_session):
        db_session.query(Notification).delete()
        db_session.query(User).filter(User.id == world["user"].id).delete()
        db_session.commit()

    db_session.expire_all()
    kept = db_session.get(Feedback, fid)
    assert kept is not None and kept.sender_user_id is None
    as_user(world["super"])
    assert client.get("/feedback/changelog").json()["total"] == 1
    item = client.get("/feedback").json()["items"][0]
    assert item["sender_name"] is None and item["cluster_id"] == world["c1"].id


def test_page_accepts_routes_with_query(client, as_user, world):
    r = _send(client, as_user, world["user"], page="/devices/42/edit?tab=a&x=1")
    assert r.status_code == 201 and r.json()["page"] == "/devices/42/edit?tab=a&x=1"


def test_notification_body_has_no_page_or_message(client, as_user, world, db_session):
    _send(client, as_user, world["user"], page="/map")
    for n in db_session.query(Notification):
        assert "/map" not in n.title + n.body and "does not load" not in n.body
        assert n.payload == {"feedback_id": n.payload["feedback_id"]}


def test_admin_not_notified_of_own_feedback(client, as_user, world, db_session):
    _send(client, as_user, world["admin"])
    recipients = {n.user_id for n in db_session.query(Notification)}
    assert recipients == {world["super"].id}


def test_rate_limit_is_per_user(client, as_user, world):
    for _ in range(5):
        _send(client, as_user, world["user"])
    assert _send(client, as_user, world["user"]).status_code == 429
    assert _send(client, as_user, world["other"]).status_code == 201


def test_patch_missing_is_404(client, as_user, world):
    as_user(world["super"])
    assert client.patch("/feedback/9999", json={"status": "ACKNOWLEDGED"}).status_code == 404


def test_clusterless_admin_sees_nothing(client, as_user, world, make_user):
    fid = _send(client, as_user, world["user"]).json()["id"]
    _send(client, as_user, world["super"])  # cluster-less feedback
    as_user(make_user(role=UserRole.ADMIN))
    assert client.get("/feedback").json()["total"] == 0
    assert client.patch(f"/feedback/{fid}", json={"status": "ACKNOWLEDGED"}).status_code == 404


def test_cluster_delete_leaves_feedback_to_super_admin(client, as_user, world, db_session, make_cluster, make_user):
    gone = make_cluster()
    sender = make_user(cluster_id=gone.id)
    fid = _send(client, as_user, sender).json()["id"]
    sender.cluster_id = None
    db_session.commit()
    with _fk_enforced(db_session):
        db_session.query(DeviceCluster).filter(DeviceCluster.id == gone.id).delete()
        db_session.commit()
    db_session.expire_all()
    assert db_session.get(Feedback, fid).cluster_id is None
    as_user(world["super"])
    assert [i["id"] for i in client.get("/feedback").json()["items"]] == [fid]
    for admin in (world["admin"], world["admin2"]):
        as_user(admin)
        assert client.get("/feedback").json()["total"] == 0


def test_leaving_changed_clears_public_note(client, as_user, world):
    fid = _send(client, as_user, world["user"]).json()["id"]
    as_user(world["super"])
    client.patch(f"/feedback/{fid}", json={"status": "CHANGED", "change_note": "Fixed it.", "change_version": "v1"})
    r = client.patch(f"/feedback/{fid}", json={"status": "ACKNOWLEDGED"}).json()
    assert (r["change_note"], r["change_version"], r["changed_at"]) == (None, None, None)
    as_user(world["user"])
    assert client.get("/feedback/mine").json()[0]["change_note"] is None


def test_editing_changed_note(client, as_user, world, db_session):
    a = _send(client, as_user, world["user"]).json()["id"]
    b = _send(client, as_user, world["user"]).json()["id"]
    as_user(world["super"])
    first = client.patch(f"/feedback/{a}", json={"status": "CHANGED", "change_note": "Fixed it."}).json()
    client.patch(f"/feedback/{b}", json={"status": "CHANGED", "change_note": "Other fix."})
    edited = client.patch(f"/feedback/{a}", json={"status": "CHANGED", "change_note": "Fixed it properly."}).json()
    assert edited["change_note"] == "Fixed it properly."
    assert edited["changed_at"] == first["changed_at"]  # keeps its place
    assert [i["change_note"] for i in client.get("/feedback/changelog").json()["items"]] == [
        "Other fix.", "Fixed it properly."]
    same = client.patch(f"/feedback/{a}", json={"status": "CHANGED", "change_note": "Fixed it properly."})
    assert same.status_code == 200

    audits = [r.detail for r in db_session.query(AuditLog).filter(
        AuditLog.action == AuditAction.FEEDBACK_STATUS_CHANGED, AuditLog.target_id == str(a))]
    assert audits == [{"before": "NEW", "after": "CHANGED"},
                      {"before": "CHANGED", "after": "CHANGED", "note_changed": True}]
    updates = db_session.query(Notification).filter(
        Notification.notification_type == NotificationType.FEEDBACK_UPDATED,
        Notification.payload["feedback_id"].as_integer() == a).count()
    assert updates == 1  # not re-notified for the edit


def test_admin_can_mute_feedback_notifications(client, as_user, world, db_session):
    from app.notification.models import NotificationPreference
    db_session.add(NotificationPreference(user_id=world["super"].id, admin_alerts=False))
    db_session.commit()
    _send(client, as_user, world["user"])
    assert {n.user_id for n in db_session.query(Notification)} == {world["admin"].id}
