# Role-Based Access + Cluster Scoping

Built and enforced (2026-07-29). The spec below is how the API behaves; the
backend enforces it regardless of what the UI hides. One item is still open.

## Roles

`USER`, `ADMIN` (of one cluster), `SUPER_ADMIN`. A user belongs to exactly one
cluster (`users.cluster_id`, nullable). Super admins belong to no cluster.

## Visibility rule (applies to every read surface)

- **SUPER_ADMIN** → every device, every cluster.
- **ADMIN / USER** → devices in (their own cluster) ∪ (all public clusters).
- **cluster_id = NULL** → public clusters only.

## Permission matrix

| Action | SUPER_ADMIN | ADMIN (own cluster) | USER |
|---|---|---|---|
| Dashboard / map / historical / device list | all clusters | own + public | own + public |
| Download CSV / PDF | ✅ | ✅ | ✅ |
| Create user | any role, any cluster | USER only, **auto-assigned to admin's own cluster** | ❌ |
| List / manage users | all | own cluster only | ❌ |
| Create device | ✅ | ❌ | ❌ |
| Edit device | any | own cluster | ❌ |
| Delete device | ✅ | ❌ | ❌ |
| Create cluster + assign its admin | ✅ | ❌ | ❌ |
| Edit / delete cluster | ✅ | ❌ | ❌ |
| Approve researcher requests | ✅ | ❌ | ❌ |


## Open: drop the `cluster_admins` table

Access control uses `users.cluster_id` + role. The old `cluster_admins`
many-to-many table is deprecated and unused for auth, and notifications
deliberately ignore it (`app/notification/service.py`, `app/jobs/summaries.py`).
It is still defined in `app/device/models.py` / `app/authentication/models.py`,
exposed in `app/device/schema.py`, and read in
`device_cluster_repository.py` and `researcher_request_repository.py`.
Remove those uses, then drop the table in an Alembic migration.
