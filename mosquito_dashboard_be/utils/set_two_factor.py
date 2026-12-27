"""Turn email two-factor sign-in on or off for the whole app, from the server.

The escape hatch for when the code emails can't be delivered (mail provider
down, bad key): with 2FA on by default nobody, super admins included, could
sign in to flip the switch on the Settings page.

    uv run python -m utils.set_two_factor off   # nobody is asked for a code
    uv run python -m utils.set_two_factor on    # per-user settings apply again

Per-user choices are kept either way. The running app picks the change up
within 30 s (its settings cache).
"""
import argparse
import getpass

from app.audit.models import AuditAction
from app.audit.recorder import audit
from app.core.app_settings import TWO_FACTOR_LOGIN_ENABLED, set_app_setting
from app.core.database import SessionLocal


def set_two_factor(session, enabled: bool) -> None:
    set_app_setting(session, TWO_FACTOR_LOGIN_ENABLED, enabled, updated_by=None)
    audit(session, AuditAction.TWO_FACTOR_GLOBAL_TOGGLED,
          actor_email=f"cli:{getpass.getuser()}", detail={"enabled": enabled})


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("state", choices=["on", "off"])
    enabled = parser.parse_args().state == "on"
    with SessionLocal() as session:
        set_two_factor(session, enabled)
    print(f"Two-factor sign-in is now {'on' if enabled else 'off'} for the whole app.")


if __name__ == "__main__":
    main()
