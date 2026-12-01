"""Guest (anonymous) read-only mode.

A request with NO Authorization header is a GUEST on the public read
endpoints (dashboard, device/cluster reads, historical mosquito data) and
sees ONLY public-cluster data. Everywhere else — every mutation and every
authenticated-only read — an anonymous request must be rejected with 401.

A present-but-invalid token is always 401, never silently downgraded to
guest.
"""
from datetime import datetime, timedelta

import pytest
from fastapi import FastAPI

from app.core.database import get_db
from app.authentication.enums import UserRole
from app.device.models import MosquitoEvent, MosquitoIndividualReading, SensorDeviceReading


@pytest.fixture
def app(db_session):
    """Override conftest's app with the routers guest mode touches."""
    from app.authentication.routes import router as auth_router
    from app.dashboard.routes import router as dashboard_router
    from app.device.routes import router as device_router
    from app.mosquito.routes import router as mosquito_router
    from app.notification.push_routes import router as push_router
    from app.notification.routes import router as notification_router

    application = FastAPI()
    application.include_router(auth_router, prefix="/auth")
    application.include_router(device_router, prefix="/devices")
    application.include_router(mosquito_router, prefix="/mosquito")
    application.include_router(dashboard_router, prefix="/dashboard")
    application.include_router(notification_router, prefix="/notifications")
    application.include_router(push_router, prefix="/push")
    application.dependency_overrides[get_db] = lambda: db_session
    return application


@pytest.fixture
def make_event(db_session):
    def _make(device, *, species: str = "aegypti", genus: str = "Aedes",
              count: int = 1) -> MosquitoEvent:
        event = MosquitoEvent(
            device_id=device.id,
            timestamp=datetime.utcnow() - timedelta(hours=1),
            count=count,
        )
        db_session.add(event)
        db_session.flush()
        reading = MosquitoIndividualReading(
            batch_id=event.id,
            detection_timestamp=event.timestamp,
            species=species,
            genus=genus,
            age_group="adult",
            sex="female",
        )
        db_session.add(reading)
        db_session.commit()
        db_session.refresh(event)
        return event

    return _make


@pytest.fixture
def public_private_world(make_cluster, make_device, make_event):
    """One public cluster and one private cluster, a device + event in each."""
    public_cluster = make_cluster(public=True)
    private_cluster = make_cluster(public=False)
    public_device = make_device(public_cluster)
    private_device = make_device(private_cluster)
    public_event = make_event(public_device, species="aegypti", genus="Aedes")
    private_event = make_event(private_device, species="gambiae", genus="Anopheles")
    return {
        "public_cluster": public_cluster,
        "private_cluster": private_cluster,
        "public_device": public_device,
        "private_device": private_device,
        "public_event": public_event,
        "private_event": private_event,
    }


class TestGuestReadAccess:
    def test_devices_list_shows_only_public_cluster_devices(self, client,
                                                            public_private_world):
        world = public_private_world
        response = client.get("/devices")
        assert response.status_code == 200
        ids = {d["id"] for d in response.json()["items"]}
        assert ids == {world["public_device"].id}

    def test_device_detail_public_ok_private_404(self, client, public_private_world):
        world = public_private_world
        assert client.get(f"/devices/{world['public_device'].id}").status_code == 200
        # Private devices must 404 (not 403) so their existence isn't revealed.
        assert client.get(f"/devices/{world['private_device'].id}").status_code == 404

    def test_device_by_uuid_scoped_to_public(self, client, public_private_world):
        world = public_private_world
        ok = client.get(f"/devices/uuid/{world['public_device'].device_uuid}")
        assert ok.status_code == 200
        hidden = client.get(f"/devices/uuid/{world['private_device'].device_uuid}")
        assert hidden.status_code == 404

    def test_device_charts_scoped_to_public(self, client, public_private_world):
        world = public_private_world
        assert client.get(f"/devices/{world['public_device'].id}/charts").status_code == 200
        assert client.get(f"/devices/{world['private_device'].id}/charts").status_code == 404

    def test_clusters_list_shows_only_public(self, client, public_private_world):
        world = public_private_world
        response = client.get("/devices/clusters")
        assert response.status_code == 200
        ids = {c["id"] for c in response.json()["items"]}
        assert ids == {world["public_cluster"].id}

    def test_private_cluster_detail_is_404(self, client, public_private_world):
        world = public_private_world
        assert client.get(f"/devices/clusters/{world['public_cluster'].id}").status_code == 200
        assert client.get(f"/devices/clusters/{world['private_cluster'].id}").status_code == 404

    def test_historical_data_shows_only_public_events(self, client,
                                                      public_private_world):
        world = public_private_world
        response = client.get("/mosquito")
        assert response.status_code == 200
        ids = {e["id"] for e in response.json()["items"]}
        assert world["public_event"].id in ids
        assert world["private_event"].id not in ids

    def test_filter_options_hide_private_values(self, client, public_private_world):
        response = client.get("/mosquito/filter-options")
        assert response.status_code == 200
        options = response.json()
        assert "aegypti" in options["species"]
        # Species seen only by the private cluster's device must not leak.
        assert "gambiae" not in options["species"]

    def test_dashboard_counts_only_public_devices(self, client, public_private_world):
        response = client.get("/dashboard")
        assert response.status_code == 200
        totals = response.json()["totals"]
        assert totals["total_devices"] == 1
        assert totals["total_mosquito_count"] == 1

    def test_guest_with_no_public_clusters_sees_empty_world(self, client,
                                                            make_cluster,
                                                            make_device, make_event):
        device = make_device(make_cluster(public=False))
        make_event(device)
        assert client.get("/devices").json()["total"] == 0
        assert client.get("/mosquito").json()["total"] == 0
        assert client.get("/dashboard").json()["totals"]["total_devices"] == 0


WRITE_ATTEMPTS = [
    ("POST", "/devices", {"name": "x", "device_uuid": "x"}),
    ("PATCH", "/devices/1", {"name": "x"}),
    ("DELETE", "/devices/1", None),
    ("POST", "/devices/clusters", {"name": "x"}),
    ("PATCH", "/devices/clusters/1", {"name": "x"}),
    ("DELETE", "/devices/clusters/1", None),
    ("POST", "/devices/uuid/some-uuid/sensor-readings", {}),
    ("POST", "/devices/uuid/some-uuid/mosquito-events", {}),
    ("DELETE", "/devices/uuid/some-uuid/mosquito-events/1", None),
    ("POST", "/auth/register", {"email": "a@example.com", "password": "Password1",
                                "first_name": "Aa", "last_name": "Bb"}),
    ("PATCH", "/notifications/read-all", None),
    ("PATCH", "/notifications/1/read", None),
    ("DELETE", "/notifications/1", None),
    ("PUT", "/notifications/preferences", {"species_alerts": False}),
]

PROTECTED_READS = [
    "/auth/me",
    "/auth/users",
    "/notifications",
    "/notifications/unread-count",
    "/notifications/preferences",
]


class TestGuestCannotWriteOrReachProtected:
    @pytest.mark.parametrize("method,path,body", WRITE_ATTEMPTS,
                             ids=[f"{m} {p}" for m, p, _ in WRITE_ATTEMPTS])
    def test_anonymous_mutation_is_401(self, client, public_private_world,
                                       method, path, body):
        response = client.request(method, path, json=body)
        assert response.status_code == 401, (method, path, response.text)

    @pytest.mark.parametrize("path", PROTECTED_READS)
    def test_anonymous_protected_read_is_401(self, client, path):
        assert client.get(path).status_code == 401, path

    def test_mutations_leave_data_untouched(self, client, db_session,
                                            public_private_world):
        world = public_private_world
        device_id = world["public_device"].id
        client.request("DELETE", f"/devices/{device_id}")
        client.patch(f"/devices/{device_id}", json={"name": "hacked"})
        db_session.expire_all()
        from app.device.models import Device
        device = db_session.get(Device, device_id)
        assert device is not None
        assert device.name != "hacked"


class TestInvalidTokensAreNotGuests:
    """A caller who PRESENTS credentials must present valid ones — a bad
    token on a guest-readable endpoint is 401, not a silent downgrade."""

    @pytest.mark.parametrize("header", [
        "Bearer not-a-real-token",
        "Basic dXNlcjpwYXNz",
        "Bearer ",
        "garbage",
    ])
    def test_bad_authorization_header_is_401(self, client, public_private_world,
                                             header):
        for path in ["/devices", "/mosquito", "/dashboard"]:
            response = client.get(path, headers={"Authorization": header})
            assert response.status_code == 401, (path, header)


class TestAuthenticatedAccessUnchanged:
    def test_member_still_sees_own_cluster_plus_public(self, client, login_as,
                                                       make_user,
                                                       public_private_world):
        world = public_private_world
        member = make_user(role=UserRole.USER,
                           cluster_id=world["private_cluster"].id)
        login_as(member)
        ids = {d["id"] for d in client.get("/devices").json()["items"]}
        assert ids == {world["public_device"].id, world["private_device"].id}

    def test_super_admin_still_sees_everything(self, client, login_as, make_user,
                                               public_private_world):
        world = public_private_world
        login_as(make_user(role=UserRole.SUPER_ADMIN))
        ids = {d["id"] for d in client.get("/devices").json()["items"]}
        assert ids == {world["public_device"].id, world["private_device"].id}


class TestClusterFilterCannotEscapeScope:
    """The cluster_id filter on sensor-readings/mosquito-events (the new
    super-admin-only cluster picker on Sensor Data / Historical Data) must
    only ever narrow a scoped caller's own visibility, never let them reach
    another cluster's data just by asking for its id — same guarantee the
    dashboard and API keys already have."""

    def test_sensor_readings_cluster_filter_cannot_reach_other_cluster(
        self, client, login_as, make_user, make_cluster, make_device, db_session
    ):
        own_cluster, other_cluster = make_cluster(), make_cluster()
        own_device, other_device = make_device(own_cluster), make_device(other_cluster)
        db_session.add(SensorDeviceReading(device_id=own_device.id, timestamp=datetime.utcnow()))
        db_session.add(SensorDeviceReading(device_id=other_device.id, timestamp=datetime.utcnow()))
        db_session.commit()

        login_as(make_user(role=UserRole.ADMIN, cluster_id=own_cluster.id))

        res = client.get(f"/devices/sensor-readings?cluster_id={other_cluster.id}").json()
        assert res["items"] == [] and res["total"] == 0

        res = client.get(f"/devices/sensor-readings?cluster_id={own_cluster.id}").json()
        assert res["total"] == 1

    def test_mosquito_events_cluster_filter_cannot_reach_other_cluster(
        self, client, login_as, make_user, make_cluster, make_device, make_event
    ):
        own_cluster, other_cluster = make_cluster(), make_cluster()
        own_device, other_device = make_device(own_cluster), make_device(other_cluster)
        make_event(own_device, species="mine")
        make_event(other_device, species="not-mine")

        login_as(make_user(role=UserRole.ADMIN, cluster_id=own_cluster.id))

        res = client.get(f"/mosquito?cluster_id={other_cluster.id}").json()
        assert res["items"] == [] and res["total"] == 0

        res = client.get(f"/mosquito?cluster_id={own_cluster.id}").json()
        assert res["total"] == 1
        assert res["items"][0]["mosquito_reading"]["species"] == "mine"

    def test_super_admin_cluster_filter_narrows_to_requested_cluster(
        self, client, login_as, make_user, make_cluster, make_device, db_session
    ):
        c1, c2 = make_cluster(), make_cluster()
        d1, d2 = make_device(c1), make_device(c2)
        db_session.add(SensorDeviceReading(device_id=d1.id, timestamp=datetime.utcnow()))
        db_session.add(SensorDeviceReading(device_id=d2.id, timestamp=datetime.utcnow()))
        db_session.commit()

        login_as(make_user(role=UserRole.SUPER_ADMIN))

        res = client.get(f"/devices/sensor-readings?cluster_id={c1.id}").json()
        assert res["total"] == 1
        # No filter at all -> a super admin still sees the whole fleet ("All").
        res = client.get("/devices/sensor-readings").json()
        assert res["total"] == 2


class TestGuestNeverSeesDeviceUuid:
    """device_uuid is the de facto shared secret for MQTT ingestion.

    Anonymous publishes are accepted on
    `mosquito_dashboard/<device_uuid>/sensor_data`, so a uuid is enough to
    write readings attributed to a real trap. Staff legitimately see it (the
    dashboard shows it on ~10 pages), guests must not — see
    utils/guest_context.py.
    """

    @pytest.fixture
    def public_world(self, make_cluster, make_device, make_event, db_session):
        """A public cluster with a device, an event and a sensor reading."""
        # Name deliberately shares no characters with the uuid prefix: the
        # search assertions below must prove the uuid clause is gone, not that
        # some other column happened not to match.
        device = make_device(make_cluster(public=True), name="Trap North")
        make_event(device)
        db_session.add(SensorDeviceReading(device_id=device.id,
                                           timestamp=datetime.utcnow()))
        db_session.commit()
        return device

    GUEST_READABLE = ["/devices", "/mosquito", "/devices/sensor-readings"]

    @pytest.mark.parametrize("path", GUEST_READABLE)
    def test_guest_body_has_neither_the_field_nor_the_value(self, client,
                                                            public_world, path):
        response = client.get(path)
        assert response.status_code == 200
        body = response.text
        # Non-vacuous: the rows really are there, so the assertions below are
        # about redaction and not about an empty page.
        assert response.json()["total"] == 1, body
        assert response.json()["items"], body
        assert "device_uuid" not in body
        assert public_world.device_uuid not in body

    @pytest.mark.parametrize("path", GUEST_READABLE)
    def test_authenticated_user_still_sees_device_uuid(self, client, login_as,
                                                       make_user, public_world, path):
        login_as(make_user(role=UserRole.SUPER_ADMIN))
        response = client.get(path)
        assert response.status_code == 200
        assert response.json()["items"][0]["device_uuid"] == public_world.device_uuid

    @pytest.mark.parametrize("path", GUEST_READABLE)
    def test_guest_request_does_not_redact_the_next_authenticated_one(
        self, client, login_as, make_user, public_world, path
    ):
        """The guest flag is per-request: it must not bleed across requests."""
        assert "device_uuid" not in client.get(path).text
        login_as(make_user(role=UserRole.SUPER_ADMIN))
        assert client.get(path).json()["items"][0]["device_uuid"] == public_world.device_uuid

    def test_guest_search_by_uuid_is_not_an_enumeration_oracle(self, client,
                                                               public_world):
        uuid_value = public_world.device_uuid
        # Whole uuid, and the prefix walk that makes a substring search an
        # oracle: neither may confirm anything.
        for term in (uuid_value, uuid_value[:4]):
            for path in ("/devices", "/mosquito", "/devices/sensor-readings"):
                res = client.get(path, params={"search": term})
                assert res.status_code == 200
                assert res.json()["total"] == 0, (path, term, res.text)
        # The device is findable by its name, so total 0 above is the uuid
        # clause being dropped, not the search being broken for guests.
        assert client.get("/devices", params={"search": public_world.name}).json()["total"] == 1

    def test_staff_can_still_search_by_uuid(self, client, login_as, make_user,
                                            public_world):
        login_as(make_user(role=UserRole.SUPER_ADMIN))
        uuid_value = public_world.device_uuid
        assert client.get("/devices", params={"search": uuid_value}).json()["total"] == 1
        assert client.get("/mosquito", params={"search": uuid_value}).json()["total"] == 1
        assert client.get("/devices/sensor-readings",
                          params={"search": uuid_value}).json()["total"] == 1
