from fastapi import HTTPException
from sqlalchemy.orm import Session
from datetime import datetime
from types import SimpleNamespace
from typing import List, Optional

from app.authentication.models import User
from app.core.pagination import Page, paginate
from app.device.models import MosquitoEvent, SensorDeviceReading, SensorReadingCorrection
from app.device.repository.device_repository import DeviceRepository
from app.device.sightings import clear_sighting
from app.notification.events import NotificationEvent, emit
from app.device.schema import (
    DeviceCreate, DeviceResponse, DeviceUpdate,
    SensorDataPayload, SensorDataResponse, SensorReadingWithDeviceResponse,
    MosquitoEventPayload, MosquitoIndividualResponse, MosquitoEventResponse,
    SensorReadingCorrectionRequest, SensorReadingCorrectionResponse,
)


class DeviceService:
    def __init__(self, session: Session):
        self.session = session
        self.device_repository = DeviceRepository(session)

    @staticmethod
    def _assert_scope(device, allowed_cluster_ids: Optional[set]) -> None:
        """404 when a cluster-scoped caller reaches a device outside their scope.

        None allowed set = unrestricted (super admin). We raise 404 rather than
        403 so the existence of another cluster's device is never revealed.
        """
        if allowed_cluster_ids is None:
            return
        if device is None or device.cluster_id not in allowed_cluster_ids:
            raise HTTPException(status_code=404, detail="Device not found")

    def _fill_excluder_names(self, pairs, managed_cluster_ids: Optional[set]) -> None:
        """pairs: (response item, ORM row, device cluster_id). Sets
        excluded_by_name only where the viewer manages the cluster (None =
        all) — guests/public viewers never learn who excluded a row. One
        users query per page, not per row."""
        shown = [(item, row) for item, row, cluster in pairs
                 if row.excluded_by_user_id is not None
                 and (managed_cluster_ids is None or cluster in managed_cluster_ids)]
        if not shown:
            return
        names = {
            uid: f"{first or ''} {last or ''}".strip() or None
            for uid, first, last in self.session.query(User.id, User.first_name, User.last_name)
            .filter(User.id.in_({row.excluded_by_user_id for _, row in shown}))
        }
        for item, row in shown:
            item.excluded_by_name = names.get(row.excluded_by_user_id)

    def _fill_original_values(self, pairs) -> None:
        """pairs: (response item, ORM reading). Sets original_values for fields
        whose current value differs from the value as received (the first
        correction row's original_value). One query per page."""
        by_id = {row.id: (item, row) for item, row in pairs}
        if not by_id:
            return
        first: dict[tuple[int, str], Optional[float]] = {}
        for c in (self.session.query(SensorReadingCorrection)
                  .filter(SensorReadingCorrection.reading_id.in_(by_id))
                  .order_by(SensorReadingCorrection.id)):
            first.setdefault((c.reading_id, c.field), c.original_value)
        for (rid, field), original in first.items():
            item, row = by_id[rid]
            if getattr(row, field) != original:
                item.original_values[field] = original

    def _managed_reading(self, device_uuid: str, reading_id: int, allowed_cluster_ids: Optional[set],
                         lock: bool = False):
        """The device's live (non-test) reading, in the caller's managed scope;
        404 otherwise — same rule as exclusion."""
        device = self.device_repository.get_by_uuid(device_uuid)
        if not device:
            raise HTTPException(status_code=404, detail="Device not found")
        self._assert_scope(device, allowed_cluster_ids)
        q = self.session.query(SensorDeviceReading).filter(
            SensorDeviceReading.id == reading_id, SensorDeviceReading.device_id == device.id,
            SensorDeviceReading.is_test.is_(False))
        row = (q.with_for_update() if lock else q).first()
        if row is None:
            raise HTTPException(status_code=404, detail="Sensor reading not found")
        return device, row

    def correct_sensor_reading(self, device_uuid: str, reading_id: int, body: SensorReadingCorrectionRequest,
                               user, allowed_cluster_ids: Optional[set] = None):
        """Apply changes/reverts to one reading, one append-only correction row
        per changed field. Returns (response, {field: [before, after]}).
        409 when nothing would change (nothing is written or audited)."""
        device, row = self._managed_reading(device_uuid, reading_id, allowed_cluster_ids, lock=True)
        targets = dict(body.changes)
        if body.revert:
            originals: dict[str, Optional[float]] = {}
            for field, original in (self.session.query(SensorReadingCorrection.field, SensorReadingCorrection.original_value)
                                    .filter(SensorReadingCorrection.reading_id == row.id,
                                            SensorReadingCorrection.field.in_(body.revert))
                                    .order_by(SensorReadingCorrection.id)):
                originals.setdefault(field, original)
            never = [f for f in body.revert if f not in originals]
            if never:
                self.session.rollback()  # release the row lock
                raise HTTPException(status_code=422,
                                    detail=f"Never corrected, so nothing to revert: {', '.join(never)}")
            targets.update({f: originals[f] for f in body.revert})
        changed = {}
        now = datetime.utcnow()
        for field, value in targets.items():
            before = getattr(row, field)
            if field == "battery_pct" and value is not None:
                value = int(value)
            if before == value:
                continue
            setattr(row, field, value)
            self.session.add(SensorReadingCorrection(
                reading_id=row.id, field=field, original_value=before, corrected_value=value,
                reason=body.reason, corrected_by_user_id=user.id, corrected_by_email=user.email,
                corrected_at=now))
            changed[field] = [before, value]
        if not changed:
            self.session.rollback()
            raise HTTPException(status_code=409, detail="Nothing to change: the values are already as given")
        row.changed_at = now  # the public API's updated_since picks this up
        self.session.commit()
        self.session.refresh(row)
        item = SensorDataResponse.model_validate(row)
        self._fill_excluder_names([(item, row, device.cluster_id)], None)
        self._fill_original_values([(item, row)])
        return item, changed

    def get_sensor_reading_corrections(self, device_uuid: str, reading_id: int,
                                       allowed_cluster_ids: Optional[set] = None) -> List[SensorReadingCorrectionResponse]:
        _, row = self._managed_reading(device_uuid, reading_id, allowed_cluster_ids)
        rows = (self.session.query(SensorReadingCorrection, User.first_name, User.last_name)
                .outerjoin(User, User.id == SensorReadingCorrection.corrected_by_user_id)
                .filter(SensorReadingCorrection.reading_id == row.id)
                .order_by(SensorReadingCorrection.id).all())
        out = []
        for c, first, last in rows:
            item = SensorReadingCorrectionResponse.model_validate(c)
            # Name like excluded_by_name; the stored email if the user is gone.
            item.corrected_by_name = f"{first or ''} {last or ''}".strip() or c.corrected_by_email
            out.append(item)
        return out

    def create_device(self, device_data: DeviceCreate) -> DeviceResponse:
        if (
            device_data.device_uuid
            and self.device_repository.device_exists_by_uuid(device_data.device_uuid)
        ):
            raise HTTPException(status_code=400, detail="Device already exists")
        device = self.device_repository.create_device(device_data)
        response = DeviceResponse.model_validate(device)
        # Registering the device resolves any unregistered-sighting prompt
        # for its UUID (API_CHANGES.md §14: cleared automatically, never left stale).
        clear_sighting(self.session, device.device_uuid)
        if device.cluster is not None:
            emit(self.session, NotificationEvent.CLUSTER_DEVICE_ADDED,
                 cluster=device.cluster, device=device)
        return response

    def update_device(self, device_id: int, device_data: DeviceUpdate) -> DeviceResponse:
        existing = self.device_repository.get_by_id(device_id)
        old_cluster_id = existing.cluster_id if existing else None
        try:
            device = self.device_repository.update_device(device_id, device_data)
        except ValueError:
            raise HTTPException(status_code=404, detail="Device not found")
        response = DeviceResponse.model_validate(device)
        if device.cluster_id != old_cluster_id:
            emit(self.session, NotificationEvent.DEVICE_REASSIGNED,
                 device=device, previous_cluster_id=old_cluster_id)
        return response

    def get_devices(self, page: int = 1, page_size: int = 20,
                    name=None, region=None, search=None, max_mosquito_count=None,
                    min_mosquito_count=None, created_after=None, created_before=None,
                    longitude=None, latitude=None, cluster_id=None, device_uuid=None,
                    trap_status=None, allowed_cluster_ids: Optional[set] = None) -> Page[DeviceResponse]:
        if any(v is not None for v in [name, region, search, device_uuid, max_mosquito_count, min_mosquito_count,
                                        created_after, created_before, longitude, latitude, cluster_id, trap_status]):
            devices = self.device_repository.filter_devices(
                name=name, region=region, search=search, max_mosquito_count=max_mosquito_count,
                min_mosquito_count=min_mosquito_count, created_after=created_after, created_before=created_before,
                longitude=longitude, latitude=latitude, cluster_id=cluster_id, device_uuid=device_uuid,
                trap_status=trap_status,
            )
        else:
            devices = self.device_repository.get_all()
        # Cluster scope: a restricted caller only ever sees devices in their
        # allowed clusters, regardless of the filters they passed.
        if allowed_cluster_ids is not None:
            devices = [d for d in devices if d.cluster_id in allowed_cluster_ids]
        sliced, total, total_pages = paginate(devices, page, page_size)
        return Page[DeviceResponse](
            items=[DeviceResponse.model_validate(d) for d in sliced],
            total=total, page=page, page_size=page_size, total_pages=total_pages,
        )

    def get_device_by_id(self, device_id: int, allowed_cluster_ids: Optional[set] = None) -> DeviceResponse:
        device = self.device_repository.get_by_id(device_id)
        if not device:
            raise HTTPException(status_code=404, detail="Device not found")
        self._assert_scope(device, allowed_cluster_ids)
        return DeviceResponse.model_validate(device)

    def delete_device(self, device_id: int) -> None:
        # Snapshot cluster + device identity BEFORE deletion: the ORM objects
        # are unusable after the delete commits. The device snapshot uses
        # id=None because notifications.device_id is a hard FK to devices.id —
        # the deleted row's id would make the notification insert fail.
        device = self.device_repository.get_by_id(device_id)
        cluster_snapshot = device_snapshot = None
        if device is not None and device.cluster is not None:
            cluster_snapshot = SimpleNamespace(id=device.cluster.id, name=device.cluster.name)
            device_snapshot = SimpleNamespace(id=None, name=device.name,
                                              device_uuid=device.device_uuid)
        try:
            self.device_repository.delete_device(device_id)
        except ValueError:
            raise HTTPException(status_code=404, detail="Device not found")
        if cluster_snapshot is not None:
            emit(self.session, NotificationEvent.CLUSTER_DEVICE_REMOVED,
                 cluster=cluster_snapshot, device=device_snapshot)

    def get_device_by_uuid(self, device_uuid: str, allowed_cluster_ids: Optional[set] = None) -> DeviceResponse:
        device = self.device_repository.get_by_uuid(device_uuid)
        if not device:
            raise HTTPException(status_code=404, detail="Device not found")
        self._assert_scope(device, allowed_cluster_ids)
        return DeviceResponse.model_validate(device)

    def update_total_mosquito_count(self, device_id: int, count: int) -> None:
        try:
            self.device_repository.update_total_mosquito_count(device_id, count)
        except ValueError:
            raise HTTPException(status_code=404, detail="Device not found")

    def refresh_last_activity(self, device_id: int) -> None:
        try:
            self.device_repository.refresh_last_activity(device_id)
        except ValueError:
            raise HTTPException(status_code=404, detail="Device not found")


    def ingest_sensor_reading(self, device_uuid: str, payload: SensorDataPayload,
                              allowed_cluster_ids: Optional[set] = None) -> SensorDataResponse:
        device = self.device_repository.get_by_uuid(device_uuid)
        if not device:
            raise HTTPException(status_code=404, detail="Device not found")
        self._assert_scope(device, allowed_cluster_ids)
        reading = self.device_repository.create_sensor_reading(device, payload)
        return SensorDataResponse.model_validate(reading)

    def get_sensor_readings(self, device_uuid: str, page: int = 1, page_size: int = 20,
                            allowed_cluster_ids: Optional[set] = None,
                            managed_cluster_ids: Optional[set] = frozenset()) -> Page[SensorDataResponse]:
        device = self.device_repository.get_by_uuid(device_uuid)
        if not device:
            raise HTTPException(status_code=404, detail="Device not found")
        self._assert_scope(device, allowed_cluster_ids)
        readings = self.device_repository.get_sensor_readings(device.id)
        sliced, total, total_pages = paginate(readings, page, page_size)
        items = [SensorDataResponse.model_validate(r) for r in sliced]
        self._fill_excluder_names([(i, r, device.cluster_id) for i, r in zip(items, sliced)], managed_cluster_ids)
        self._fill_original_values(list(zip(items, sliced)))
        return Page[SensorDataResponse](
            items=items,
            total=total, page=page, page_size=page_size, total_pages=total_pages,
        )

    def get_all_sensor_readings(
        self,
        page: int = 1,
        page_size: int = 20,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
        search: str | None = None,
        region: List[str] | None = None,
        device_uuids: List[str] | None = None,
        cluster_id: List[int] | None = None,
        allowed_cluster_ids: Optional[set] = None,
        managed_cluster_ids: Optional[set] = frozenset(),
    ) -> Page[SensorReadingWithDeviceResponse]:
        rows, total = self.device_repository.get_sensor_readings_page(
            page=page, page_size=page_size,
            start_date=start_date, end_date=end_date, search=search,
            region=region, device_uuids=device_uuids, cluster_id=cluster_id,
            allowed_cluster_ids=allowed_cluster_ids,
        )
        total_pages = (total + page_size - 1) // page_size if page_size else 0
        items = []
        for r in rows:
            item = SensorReadingWithDeviceResponse.model_validate(r)
            if r.device:
                item.device_uuid = r.device.device_uuid
                item.device_name = r.device.name
                item.region = r.device.region
                item.cluster_id = r.device.cluster_id
            items.append(item)
        self._fill_excluder_names([(i, r, i.cluster_id) for i, r in zip(items, rows)], managed_cluster_ids)
        self._fill_original_values(list(zip(items, rows)))
        return Page[SensorReadingWithDeviceResponse](
            items=items, total=total, page=page, page_size=page_size, total_pages=total_pages,
        )


    def ingest_mosquito_event(self, device_uuid: str, payload: MosquitoEventPayload,
                              allowed_cluster_ids: Optional[set] = None) -> MosquitoIndividualResponse:
        device = self.device_repository.get_by_uuid(device_uuid)
        if not device:
            raise HTTPException(status_code=404, detail="Device not found")
        self._assert_scope(device, allowed_cluster_ids)
        event = self.device_repository.create_mosquito_event(device, payload)
        if not event.mosquito_reading:
            raise HTTPException(status_code=500, detail="Mosquito reading was not created")
        return MosquitoIndividualResponse.model_validate(event.mosquito_reading)

    def get_mosquito_events(
        self,
        device_uuid: str,
        page: int = 1,
        page_size: int = 20,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
        search: str | None = None,
        allowed_cluster_ids: Optional[set] = None,
        managed_cluster_ids: Optional[set] = frozenset(),
    ) -> Page[MosquitoEventResponse]:
        device = self.device_repository.get_by_uuid(device_uuid)
        if not device:
            raise HTTPException(status_code=404, detail="Device not found")
        self._assert_scope(device, allowed_cluster_ids)
        events = self.device_repository.get_mosquito_events(
            device.id,
            start_date=start_date,
            end_date=end_date,
            search=search,
        )
        return self._event_page(events, page, page_size, managed_cluster_ids)

    def _event_page(self, events, page, page_size, managed_cluster_ids) -> Page[MosquitoEventResponse]:
        sliced, total, total_pages = paginate(events, page, page_size)
        items = [MosquitoEventResponse.model_validate(event) for event in sliced]
        self._fill_excluder_names([(i, e, i.cluster_id) for i, e in zip(items, sliced)], managed_cluster_ids)
        return Page[MosquitoEventResponse](
            items=items, total=total, page=page, page_size=page_size, total_pages=total_pages,
        )

    def get_mosquito_filter_options(self, allowed_cluster_ids: Optional[set] = None) -> dict:
        return self.device_repository.get_mosquito_filter_options(allowed_cluster_ids=allowed_cluster_ids)

    def get_all_mosquito_events(
        self,
        page: int = 1,
        page_size: int = 20,
        start_date: datetime | None = None,
        end_date: datetime | None = None,
        search: str | None = None,
        region: str | List[str] | None = None,
        device_uuids: List[str] | None = None,
        genus: str | List[str] | None = None,
        species: str | List[str] | None = None,
        sex: str | List[str] | None = None,
        min_confidence: float | None = None,
        cluster_id: List[int] | None = None,
        allowed_cluster_ids: Optional[set] = None,
        managed_cluster_ids: Optional[set] = frozenset(),
    ) -> Page[MosquitoEventResponse]:
        events = self.device_repository.get_all_mosquito_events(
            start_date=start_date,
            end_date=end_date,
            search=search,
            region=region,
            device_uuids=device_uuids,
            genus=genus,
            species=species,
            sex=sex,
            min_confidence=min_confidence,
            cluster_id=cluster_id,
            allowed_cluster_ids=allowed_cluster_ids,
        )
        return self._event_page(events, page, page_size, managed_cluster_ids)

    def delete_mosquito_event(self, device_uuid: str, event_id: int,
                              allowed_cluster_ids: Optional[set] = None) -> None:
        device = self.device_repository.get_by_uuid(device_uuid)
        if not device:
            raise HTTPException(status_code=404, detail="Device not found")
        self._assert_scope(device, allowed_cluster_ids)
        self.device_repository.delete_mosquito_event(device_id=device.id, event_id=event_id)


    def set_exclusion(self, model, device_uuid: str, row_id: int, user_id: int,
                      reason: Optional[str], allowed_cluster_ids: Optional[set] = None):
        """Exclude (reason) / include (None) a reading or event. The caller
        manages the device (allowed_cluster_ids is their managed scope), so
        the response carries the excluder's name."""
        device = self.device_repository.get_by_uuid(device_uuid)
        if not device:
            raise HTTPException(status_code=404, detail="Device not found")
        self._assert_scope(device, allowed_cluster_ids)
        row = self.device_repository.set_exclusion(model, device.id, row_id, user_id, reason)
        schema = MosquitoEventResponse if model is MosquitoEvent else SensorDataResponse
        item = schema.model_validate(row)
        self._fill_excluder_names([(item, row, device.cluster_id)], None)
        if model is SensorDeviceReading:
            self._fill_original_values([(item, row)])
        return item

    def get_all_mosquito_readings(self) -> List[MosquitoIndividualResponse]:
        readings = self.device_repository.get_all_mosquito_readings()
        return [MosquitoIndividualResponse.model_validate(r) for r in readings]
